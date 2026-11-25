import type { Marker } from "./markers.ts";
import type { SpectralFlux } from "./spectral.ts";

export interface BeatTrackOptions {
  minBpm?: number;
  maxBpm?: number;
  /** Prior centre for tempo (BPM). */
  preferredBpm?: number;
  /** Tempo analysis window and hop, seconds. */
  window?: number;
  windowHop?: number;
  /** DP tightness: higher keeps beats closer to the local period. */
  tightness?: number;
  /** Cost of small tempo changes between analysis windows (times squared log ratio). */
  tempoChangePenalty?: number;
  /** Flat cost of a tempo jump of 3% or more between analysis windows. */
  tempoJumpCost?: number;
  /** Onset times (seconds) used to align the phase of steady segments. */
  onsets?: readonly number[];
  /** Steady segments shift to the median offset of onsets within this radius (seconds). 0 disables. */
  phaseRadius?: number;
  /** Recording length in seconds; beats are kept inside [0, duration). Defaults to the frame count times the hop. */
  duration?: number;
  /** Minimum periodicity (global comb ACF over lag-0 ACF) for any beats to be reported. */
  minSalience?: number;
  /** Low-band ACF at half the global lag over ACF at the global lag above which the double tempo is used. */
  doubleTempoRatio?: number;
  /**
   * Minimum low-band periodicity at the global lag (ACF over lag-0 ACF of the standardized
   * low band) before the double-tempo ratio is trusted. A quiet, unrhythmic low band falls below it.
   */
  doubleTempoMinLowSalience?: number;
}

export interface TempoSegment {
  /** First beat time in the segment, seconds. */
  start: number;
  /** Last beat time in the segment, seconds. */
  end: number;
  bpm: number;
  /** True when the beats are evenly spaced on a fitted constant tempo. */
  steady: boolean;
}

export interface TempoCurve {
  /** Window centre times in seconds. */
  times: number[];
  /** Estimated BPM per window. */
  bpm: number[];
  /** Stretches of constant tempo, in time order. */
  segments: TempoSegment[];
}

/** Default minimum normalised comb salience; white noise falls below it. */
const MIN_SALIENCE = 0.15;

export interface BeatTrackResult {
  beats: Marker[];
  tempo: TempoCurve;
}

/**
 * Beat tracking with piecewise-constant tempo. A global tempo comes from the
 * autocorrelation of the onset envelope over the whole track; windowed tempo
 * around it is smoothed by Viterbi decoding and split into segments of
 * constant tempo. Beats are placed by dynamic programming (Ellis 2007) against
 * the segment period, then each steady segment is replaced by an evenly
 * spaced grid fitted to those beats and aligned to the onsets.
 */
export function trackBeats(sf: SpectralFlux, options: BeatTrackOptions = {}): BeatTrackResult {
  const fr = sf.frameRate;
  const toSec = (f: number) => (f * sf.hop) / sf.sampleRate;
  const minBpm = options.minBpm ?? 70;
  const maxBpm = options.maxBpm ?? 190;
  const preferred = options.preferredBpm ?? 120;
  const winFrames = Math.max(1, Math.round((options.window ?? 8) * fr));
  const hopFrames = Math.max(1, Math.round((options.windowHop ?? 1) * fr));
  const tightness = options.tightness ?? 400;
  const changePenalty = options.tempoChangePenalty ?? 3000;
  const jumpCost = options.tempoJumpCost ?? 6;

  const n = sf.flux.length;
  const none: BeatTrackResult = { beats: [], tempo: { times: [], bpm: [], segments: [] } };
  // Silence: no flux means no onsets to track.
  let maxFlux = 0;
  for (const v of sf.flux) if (v > maxFlux) maxFlux = v;
  if (n === 0 || maxFlux <= 1e-9) return none;
  const env = standardize(sf.flux);
  const duration = options.duration ?? toSec(n);
  const minSalience = options.minSalience ?? MIN_SALIENCE;
  const lagMin = Math.max(1, (60 / maxBpm) * fr);
  const lagMax = Math.max(lagMin, (60 / minBpm) * fr);
  const prior = (lag: number) => Math.exp(-0.5 * (Math.log2((60 * fr) / lag / preferred) / 0.9) ** 2);

  // Smoothed envelope for tempo only: sparse impulses alias fractional lags.
  const sm = smooth(env);

  // 1. Global tempo from a comb over the whole-track autocorrelation.
  const globalAcf = autocorrelation(sm, 0, n, Math.ceil(4 * lagMax));
  let globalLag = lagMin;
  let globalScore = -Infinity;
  for (let lag = lagMin; lag <= lagMax; lag += 0.25) {
    const v = comb(globalAcf, lag) * prior(lag);
    if (v > globalScore) {
      globalScore = v;
      globalLag = lag;
    }
  }
  // Noise: without a clear periodicity there is no beat to report.
  let smMean = 0;
  for (const v of sm) smMean += v;
  smMean /= n;
  let acf0 = 0;
  for (const v of sm) acf0 += (v - smMean) ** 2;
  acf0 /= n;
  if (!(acf0 > 0) || comb(globalAcf, globalLag) / acf0 < minSalience) return none;
  // Double tempo: when the kick lands on every beat, the low band repeats at half
  // the global lag about as strongly as at the global lag. Heuristic tuned on
  // synthetic tracks with a kick on every beat; skipped without low-band periodicity.
  // The low band is not smoothed: smoothing raised the 90 BPM-with-hats ratio from
  // 0.64 to 0.77 and made it double, while 180 BPM only measures 0.81 unsmoothed.
  const half = globalLag / 2;
  if (half >= lagMin && half <= lagMax) {
    const low = standardize(sf.bands[0]);
    const lowAcf = autocorrelation(low, 0, n, Math.ceil(globalLag) + 1);
    let low0 = 0;
    for (const v of low) low0 += v * v;
    low0 /= n;
    const atLag = acfAt(lowAcf, globalLag);
    const lowSalience = low0 > 0 ? atLag / low0 : 0;
    if (
      lowSalience >= (options.doubleTempoMinLowSalience ?? 0.2) &&
      acfAt(lowAcf, half) / atLag >= (options.doubleTempoRatio ?? 0.75)
    )
      globalLag = half;
  }

  // 2. Windowed salience over candidate lags around the global tempo.
  const cands: number[] = [];
  for (let lag = Math.max(lagMin, globalLag / 1.5); lag <= Math.min(lagMax, globalLag * 1.5); lag *= 1.005) cands.push(lag);
  if (cands.length === 0) cands.push(globalLag);
  const C = cands.length;
  const centres: number[] = [];
  const salience: Float64Array[] = [];
  for (let s = 0; ; s += hopFrames) {
    const e = Math.min(n, s + winFrames);
    const st = Math.max(0, e - winFrames);
    const acf = autocorrelation(sm, st, e, Math.ceil(4 * cands[C - 1]!));
    const v = Float64Array.from(cands, (lag) => Math.max(0, comb(acf, lag)) * prior(lag));
    let max = 0;
    for (const x of v) if (x > max) max = x;
    if (max === 0) max = 1;
    for (let j = 0; j < C; j++) v[j] = v[j]! / max;
    salience.push(v);
    centres.push((st + e) / 2);
    if (e >= n) break;
  }

  // 3. Viterbi over windows: small changes cost by size, jumps cost a flat amount.
  const W = salience.length;
  const path = new Int32Array(W);
  {
    let score = Float64Array.from(salience[0]!, (v) => Math.log(v + 1e-3));
    const back: Int32Array[] = [];
    for (let w = 1; w < W; w++) {
      const next = new Float64Array(C);
      const bk = new Int32Array(C);
      for (let j = 0; j < C; j++) {
        let best = -Infinity;
        let arg = 0;
        for (let i = 0; i < C; i++) {
          const r = Math.log(cands[i]! / cands[j]!);
          const v = score[i]! - (Math.abs(r) < 0.03 ? changePenalty * r * r : jumpCost);
          if (v > best) {
            best = v;
            arg = i;
          }
        }
        next[j] = best + Math.log(salience[w]![j]! + 1e-3);
        bk[j] = arg;
      }
      back.push(bk);
      score = next;
    }
    let arg = 0;
    for (let j = 1; j < C; j++) if (score[j]! > score[arg]!) arg = j;
    path[W - 1] = arg;
    for (let w = W - 1; w > 0; w--) {
      arg = back[w - 1]![arg]!;
      path[w - 1] = arg;
    }
  }
  const windowLags = Array.from(path, (j) => cands[j]!);

  // 4. Segments of constant tempo, short ones merged into a neighbour.
  type WindowSegment = { from: number; to: number; P: number };
  const wsegs: WindowSegment[] = [];
  let s0 = 0;
  for (let w = 1; w <= W; w++) {
    if (w === W || Math.abs(Math.log(windowLags[w]! / windowLags[s0]!)) > 0.025) {
      wsegs.push({ from: s0, to: w, P: median(windowLags.slice(s0, w)) });
      s0 = w;
    }
  }
  for (let i = 0; i < wsegs.length; i++) {
    if (wsegs.length > 1 && wsegs[i]!.to - wsegs[i]!.from < 4) {
      const j = i === 0 ? 1 : i - 1;
      const a = Math.min(i, j);
      wsegs[a] = { from: wsegs[a]!.from, to: wsegs[a + 1]!.to, P: wsegs[j]!.P };
      wsegs.splice(a + 1, 1);
      i = -1;
    }
  }
  const segs = wsegs.map((s, i) => ({
    ...s,
    f0: i === 0 ? 0 : Math.round((centres[s.from - 1]! + centres[s.from]!) / 2),
    f1: i === wsegs.length - 1 ? n : Math.round((centres[s.to - 1]! + centres[s.to]!) / 2),
  }));
  const period = new Float64Array(n);
  for (const s of segs) for (let f = s.f0; f < s.f1; f++) period[f] = s.P;
  // Near a boundary either neighbouring period is allowed, so the DP picks the switch beat.
  const alt = new Float64Array(n);
  const zone = Math.round(2 * fr);
  for (let i = 1; i < segs.length; i++) {
    const b = segs[i]!.f0;
    for (let f = Math.max(0, b - zone); f < Math.min(n, b + zone); f++) alt[f] = f < b ? segs[i]!.P : segs[i - 1]!.P;
  }

  // 5. Dynamic-programming beat placement.
  const score = new Float64Array(n);
  const backlink = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    const P = period[t]!;
    const Q = alt[t]! || P;
    const from = Math.max(0, Math.round(t - 2 * Math.max(P, Q)));
    const to = Math.round(t - Math.min(P, Q) / 2);
    let best = -Infinity;
    let arg = -1;
    for (let p = from; p <= to; p++) {
      const r1 = Math.log((t - p) / P);
      const r2 = Math.log((t - p) / Q);
      const v = score[p]! - tightness * Math.min(r1 * r1, r2 * r2);
      if (v > best) {
        best = v;
        arg = p;
      }
    }
    score[t] = env[t]! + (arg >= 0 ? Math.max(0, best) : 0);
    backlink[t] = arg >= 0 && best > 0 ? arg : -1;
  }
  // Start from the best-scoring local peak in the final period.
  let end = n - 1;
  for (let t = Math.max(0, n - 1 - Math.round(period[n - 1]!)); t < n; t++) if (score[t]! > score[end]!) end = t;
  const frames: number[] = [];
  for (let t = end; t >= 0; t = backlink[t]!) {
    frames.push(t);
    if (backlink[t] === -1) break;
  }
  frames.reverse();

  // Trim weak beats at the edges (silence lead-in / tail).
  const edgeStrengths = frames.map((f) => localMax(env, f, 3));
  let meanStrength = 0;
  for (const v of edgeStrengths) meanStrength += v;
  meanStrength /= edgeStrengths.length || 1;
  let first = 0;
  let last = frames.length - 1;
  while (first < last && edgeStrengths[first]! < 0.3 * meanStrength) first++;
  while (last > first && edgeStrengths[last]! < 0.3 * meanStrength) last--;
  const dp = frames.slice(first, last + 1).map(toSec);

  // 6. Assign DP beats to segments; near a boundary, by which period fits the interval.
  const segOf = dp.map((t, i) => {
    let k = segs.findIndex((s) => t >= toSec(s.f0) && t < toSec(s.f1));
    if (k < 0) k = segs.length - 1;
    if (i > 0) {
      const ibi = t - dp[i - 1]!;
      for (const j of [k - 1, k + 1]) {
        if (j < 0 || j >= segs.length) continue;
        const boundary = toSec(j < k ? segs[k]!.f0 : segs[j]!.f0);
        if (Math.abs(t - boundary) >= 2) continue;
        if (Math.abs(Math.log(ibi / toSec(segs[j]!.P))) < Math.abs(Math.log(ibi / toSec(segs[k]!.P)))) k = j;
      }
    }
    return k;
  });
  for (let i = 1; i < segOf.length; i++) if (segOf[i]! < segOf[i - 1]!) segOf[i] = segOf[i - 1]!;

  // 7. Fit a constant tempo per segment; steady segments become an evenly spaced grid.
  const onsets = [...(options.onsets ?? [])].sort((a, b) => a - b);
  const phaseRadius = options.phaseRadius ?? 0.03;
  const out: { time: number; seg: number }[] = [];
  const segSteady: boolean[] = [];
  const segBpm: number[] = [];
  for (let si = 0; si < segs.length; si++) {
    const P = toSec(segs[si]!.P);
    const bt = dp.filter((_, i) => segOf[i] === si);
    const fit = bt.length >= 4 ? fitGrid(bt, P) : null;
    if (!fit || fit.rms > 0.025) {
      for (const time of bt) out.push({ time, seg: si });
      segSteady.push(false);
      const ibis = bt.slice(1).map((t, i) => t - bt[i]!);
      segBpm.push(60 / (ibis.length ? median(ibis) : P));
      continue;
    }
    const grid: number[] = [];
    for (let k = 0; k <= fit.lastIndex; k++) grid.push(fit.intercept + fit.slope * k);
    // Phase: median offset to the nearest onset within the radius, if there are enough of them.
    const offsets: number[] = [];
    let j = 0;
    for (const g of phaseRadius > 0 ? grid : []) {
      while (j < onsets.length && onsets[j]! < g) j++;
      let best = Infinity;
      for (const o of [onsets[j - 1], onsets[j]]) if (o !== undefined && Math.abs(o - g) < Math.abs(best)) best = o - g;
      if (Math.abs(best) <= phaseRadius) offsets.push(best);
    }
    // Short segments need fewer matches: half their beats, at least 3, at most 8.
    const minMatches = Math.min(8, Math.max(3, Math.ceil(0.5 * grid.length)));
    const shift = offsets.length >= minMatches ? median(offsets) : 0;
    for (const g of grid) out.push({ time: g + shift, seg: si });
    segSteady.push(true);
    segBpm.push(60 / fit.slope);
  }

  // 8. Drop beats outside the recording or too close to the previous one.
  const minGap = 0.25 * (60 / maxBpm);
  const kept: { time: number; seg: number }[] = [];
  for (const b of out) {
    // Round before the bounds check so rounding cannot push a beat onto duration.
    const time = Math.round(b.time * 1e6) / 1e6;
    if (time < 0 || time >= duration) continue;
    if (!kept.length || time > kept[kept.length - 1]!.time + minGap) kept.push({ time, seg: b.seg });
  }

  const strengths = kept.map((b) => localMax(env, Math.min(n - 1, Math.max(0, Math.round(b.time * fr))), 3));
  let maxStrength = 1e-9;
  for (const v of strengths) if (v > maxStrength) maxStrength = v;
  const beats: Marker[] = kept.map((b, i) => ({
    id: `b-${String(i + 1).padStart(4, "0")}`,
    kind: "beat",
    time: b.time,
    strength: Math.round(Math.min(1, Math.max(0, strengths[i]! / maxStrength)) * 1e6) / 1e6,
    origin: "detected",
  }));

  // 9. Segment summaries; steady segments flatten their part of the tempo curve.
  const bpm = windowLags.map((lag) => (60 * fr) / lag);
  const segments: TempoSegment[] = [];
  for (let si = 0; si < segs.length; si++) {
    const times = beats.filter((_, i) => kept[i]!.seg === si).map((b) => b.time);
    if (!times.length) continue;
    segments.push({ start: times[0]!, end: times[times.length - 1]!, bpm: segBpm[si]!, steady: segSteady[si]! });
    if (segSteady[si]) for (let w = segs[si]!.from; w < segs[si]!.to; w++) bpm[w] = segBpm[si]!;
  }

  return {
    beats,
    tempo: { times: centres.map(toSec), bpm, segments },
  };
}

/**
 * Least-squares fit of time = intercept + slope * index, where indices count
 * periods from the first beat. Outliers beyond 0.2 periods are dropped over
 * three iterations; rms is over the remaining inliers.
 */
function fitGrid(bt: readonly number[], P: number) {
  const idx = [0];
  for (let i = 1; i < bt.length; i++) idx.push(idx[i - 1]! + Math.max(1, Math.round((bt[i]! - bt[i - 1]!) / P)));
  let inlier = bt.map(() => true);
  let slope = P;
  let intercept = bt[0]!;
  let rms = 0;
  for (let it = 0; it < 3; it++) {
    let count = 0;
    let mx = 0;
    let my = 0;
    bt.forEach((t, i) => {
      if (inlier[i]) {
        count++;
        mx += idx[i]!;
        my += t;
      }
    });
    if (count < 2) return null;
    mx /= count;
    my /= count;
    let sxy = 0;
    let sxx = 0;
    bt.forEach((t, i) => {
      if (inlier[i]) {
        sxy += (idx[i]! - mx) * (t - my);
        sxx += (idx[i]! - mx) ** 2;
      }
    });
    if (sxx === 0) return null;
    slope = sxy / sxx;
    intercept = my - slope * mx;
    const res = bt.map((t, i) => t - (intercept + slope * idx[i]!));
    inlier = res.map((r) => Math.abs(r) < 0.2 * P);
    let q = 0;
    let c = 0;
    res.forEach((r, i) => {
      if (inlier[i]) {
        q += r * r;
        c++;
      }
    });
    rms = c ? Math.sqrt(q / c) : Infinity;
  }
  return { slope, intercept, rms, lastIndex: idx[idx.length - 1]! };
}

/** Mean-normalised autocorrelation of env[from, to) for lags 1..maxLag + 1. */
function autocorrelation(env: Float64Array, from: number, to: number, maxLag: number): Float64Array {
  const acf = new Float64Array(maxLag + 2);
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = from; i + lag < to; i++) s += env[i]! * env[i + lag]!;
    acf[lag] = s / Math.max(1, to - from - lag);
  }
  return acf;
}

/** Autocorrelation at a fractional lag, by linear interpolation. */
function acfAt(acf: Float64Array, lag: number): number {
  const i = Math.floor(lag);
  const u = lag - i;
  return i + 1 < acf.length ? acf[i]! * (1 - u) + acf[i + 1]! * u : 0;
}

/** Comb over the first four multiples of a lag, favouring the beat level over subdivisions. */
function comb(acf: Float64Array, lag: number): number {
  let s = 0;
  for (let k = 1; k <= 4; k++) s += acfAt(acf, k * lag) / k;
  return s;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
}

/** Five-tap smoothing used for the tempo envelopes. */
function smooth(x: Float64Array): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  const kernel = [0.25, 0.5, 1, 0.5, 0.25];
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j >= 0 && j < n) acc += x[j]! * kernel[k + 2]!;
    }
    out[i] = acc / 2.5;
  }
  return out;
}

function standardize(x: Float64Array): Float64Array {
  let mean = 0;
  for (const v of x) mean += v;
  mean /= x.length || 1;
  let varr = 0;
  for (const v of x) varr += (v - mean) ** 2;
  const sd = Math.sqrt(varr / (x.length || 1)) || 1;
  return Float64Array.from(x, (v) => (v - mean) / sd);
}

function localMax(x: Float64Array, i: number, w: number): number {
  let m = -Infinity;
  for (let j = Math.max(0, i - w); j <= Math.min(x.length - 1, i + w); j++) m = Math.max(m, x[j]!);
  return m;
}
