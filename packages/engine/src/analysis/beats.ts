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
  /**
   * Minimum periodicity (global comb ACF over lag-0 ACF) for any beats to be reported.
   * A track also passes when the median over analysis windows reaches twice this.
   */
  minSalience?: number;
  /** Low-band ACF at half the global lag over ACF at the global lag above which the double tempo is used. */
  doubleTempoRatio?: number;
  /**
   * Minimum low-band periodicity at the global lag (ACF over lag-0 ACF of the standardized
   * low band) before the double-tempo ratio is trusted. A quiet, unrhythmic low band falls below it.
   */
  doubleTempoMinLowSalience?: number;
  /**
   * Expected tempo (BPM). The global tempo is searched only within 6% of it and the
   * double-tempo rule is skipped; [minBpm, maxBpm] widens to include that range.
   */
  tempoHint?: number;
  /** Each steady-segment beat moves to the nearest onset within this radius (seconds). 0 disables. */
  steadySnapRadius?: number;
}

export interface TempoSegment {
  /** First beat time in the segment, seconds. */
  start: number;
  /** Last beat time in the segment, seconds. */
  end: number;
  bpm: number;
  /**
   * Tempo at the last beat, present only when the tempo changes linearly across the
   * segment (beat time quadratic in beat index); `bpm` is then the tempo at the first beat.
   */
  bpmEnd?: number;
  /** True when the beats lie on a fitted grid of constant or linearly changing tempo. */
  steady: boolean;
}

export interface TempoCandidate {
  bpm: number;
  /** Comb salience relative to the chosen global tempo, in (0, 1]. */
  score: number;
}

export interface TempoCurve {
  /** Window centre times in seconds. */
  times: number[];
  /** Estimated BPM per window. */
  bpm: number[];
  /** Stretches of constant tempo, in time order. */
  segments: TempoSegment[];
  /**
   * Distinct global tempo candidates, best first, at most 5. The first is the chosen global
   * tempo with score 1; the half and double of it are included when inside the tempo range.
   */
  candidates: TempoCandidate[];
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
 * the segment period. Each segment's beats are fitted with a constant or linearly
 * changing tempo, split where one fit cannot explain them, and steady parts are
 * replaced by the fitted grid aligned to the onsets.
 */
export function trackBeats(sf: SpectralFlux, options: BeatTrackOptions = {}): BeatTrackResult {
  const hint = options.tempoHint !== undefined && options.tempoHint > 0 ? options.tempoHint : undefined;
  if (hint !== undefined) {
    // A hint at a simple ratio of the unhinted tempo keeps the unhinted beats and scales them,
    // so the hinted beats share their phase and tempo changes.
    const plain = trackPieces(sf, { ...options, tempoHint: undefined }, false);
    const factor = plain?.finish ? relatedFactor(hint, plain.candidates[0]!.bpm) : undefined;
    if (plain?.finish && factor !== undefined) {
      const candidates = trackPieces(sf, options, true)?.candidates ?? [];
      const maxBpm = Math.max(options.maxBpm ?? 190, hint * (1 + HINT_RANGE));
      return plain.finish(scalePieces(plain.pieces, factor, plain.strengthAt, plain.duration, plain.minGap), factor, 0.25 * (60 / maxBpm), candidates);
    }
  }
  const tracked = trackPieces(sf, options, false);
  return tracked?.finish ? tracked.finish(tracked.pieces, 1, tracked.minGap, tracked.candidates) : noBeats();
}

/** Result of trackPieces; only candidates when they were all that was asked for. */
interface Tracking {
  candidates: TempoCandidate[];
  pieces: Piece[];
  strengthAt: (t: number) => number;
  /** Default minimum spacing of reported beats, seconds. */
  minGap: number;
  /** Recording length in seconds; reported beats lie inside [0, duration). */
  duration: number;
  /**
   * Steps 8 and 9 on the given pieces: beats and the tempo curve, with the window tempo
   * multiplied by `scale`. Absent when only the candidates were asked for.
   */
  finish?: (pieces: readonly Piece[], scale: number, minGap: number, candidates: TempoCandidate[]) => BeatTrackResult;
}

function noBeats(): BeatTrackResult {
  return { beats: [], tempo: { times: [], bpm: [], segments: [], candidates: [] } };
}

/** Steps 1 to 7 of trackBeats; null when there are no beats to report. Stops after the candidates when asked. */
function trackPieces(sf: SpectralFlux, options: BeatTrackOptions, candidatesOnly: boolean): Tracking | null {
  const fr = sf.frameRate;
  const toSec = (f: number) => (f * sf.hop) / sf.sampleRate;
  const hint = options.tempoHint !== undefined && options.tempoHint > 0 ? options.tempoHint : undefined;
  const minBpm = Math.min(options.minBpm ?? 70, hint !== undefined ? hint * (1 - HINT_RANGE) : Infinity);
  const maxBpm = Math.max(options.maxBpm ?? 190, hint !== undefined ? hint * (1 + HINT_RANGE) : 0);
  // A hint also centres the tempo prior, so windowed tempo is not pulled back towards 120 BPM.
  const preferred = hint ?? options.preferredBpm ?? 120;
  const winFrames = Math.max(1, Math.round((options.window ?? 8) * fr));
  const hopFrames = Math.max(1, Math.round((options.windowHop ?? 1) * fr));
  const tightness = options.tightness ?? 400;
  const changePenalty = options.tempoChangePenalty ?? 3000;
  const jumpCost = options.tempoJumpCost ?? 6;

  const n = sf.flux.length;
  // Silence: no flux means no onsets to track.
  let maxFlux = 0;
  for (const v of sf.flux) if (v > maxFlux) maxFlux = v;
  if (n === 0 || maxFlux <= 1e-9) return null;
  const env = standardize(sf.flux);
  const duration = options.duration ?? toSec(n);
  const minSalience = options.minSalience ?? MIN_SALIENCE;
  const lagMin = Math.max(1, (60 / maxBpm) * fr);
  const lagMax = Math.max(lagMin, (60 / minBpm) * fr);
  const prior = (lag: number) => Math.exp(-0.5 * (Math.log2((60 * fr) / lag / preferred) / 0.9) ** 2);

  // Smoothed envelope for tempo only: sparse impulses alias fractional lags.
  const sm = smooth(env);

  // 1. Global tempo from a comb over the whole-track autocorrelation.
  // With a hint, only lags within 6% of the hinted tempo are searched.
  const globalAcf = autocorrelation(sm, 0, n, Math.ceil(4 * lagMax));
  const globalScoreAt = (lag: number) => comb(globalAcf, lag) * prior(lag);
  const searchMin = hint !== undefined ? Math.max(lagMin, (60 * fr) / (hint * (1 + HINT_RANGE))) : lagMin;
  const searchMax = hint !== undefined ? Math.min(lagMax, (60 * fr) / (hint * (1 - HINT_RANGE))) : lagMax;
  let globalLag = searchMin;
  let globalScore = -Infinity;
  for (let lag = searchMin; lag <= searchMax; lag += 0.25) {
    const v = globalScoreAt(lag);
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
  if (!(acf0 > 0)) return null;
  // A tempo that changes across the track smears the whole-track ACF (a 100 to 130 BPM
  // accelerando measures 0.10, white noise 0.05 to 0.09), so a clear periodicity in most
  // analysis windows also passes. Noise windows measure about 0.11 there, a steady beat 0.6 or more.
  if (
    comb(globalAcf, globalLag) / acf0 < minSalience &&
    windowedSalience(sm, winFrames, hopFrames, lagMin, lagMax) < 2 * minSalience
  )
    return null;
  // Double tempo: when the kick lands on every beat, the low band repeats at half
  // the global lag about as strongly as at the global lag. Heuristic tuned on
  // synthetic tracks with a kick on every beat; skipped without low-band periodicity.
  // The low band is not smoothed: smoothing raised the 90 BPM-with-hats ratio from
  // 0.64 to 0.77 and made it double, while 180 BPM only measures 0.81 unsmoothed.
  const half = globalLag / 2;
  if (hint === undefined && half >= lagMin && half <= lagMax) {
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
  const candidates = tempoCandidates(globalScoreAt, globalLag, lagMin, lagMax, fr);
  const strengthAt = (t: number) => localMax(env, Math.min(n - 1, Math.max(0, Math.round(t * fr))), 3);
  const minGap = 0.25 * (60 / maxBpm);
  if (candidatesOnly) return { candidates, pieces: [], strengthAt, minGap, duration };

  // 2. Windowed salience over candidate lags around the global tempo.
  const cands: number[] = [];
  for (let lag = Math.max(lagMin, globalLag / 1.5); lag <= Math.min(lagMax, globalLag * 1.5); lag *= 1.005) cands.push(lag);
  if (cands.length === 0) cands.push(globalLag);
  const C = cands.length;
  const centres: number[] = [];
  const salience: Float64Array[] = [];
  const spans: [number, number][] = [];
  for (let s = 0; ; s += hopFrames) {
    const e = Math.min(n, s + winFrames);
    spans.push([Math.max(0, e - winFrames), e]);
    if (e >= n) break;
  }
  const acfs = windowedAutocorrelation(sm, spans, Math.ceil(4 * cands[C - 1]!));
  for (let w = 0; w < spans.length; w++) {
    const [st, e] = spans[w]!;
    const acf = acfs[w]!;
    const v = Float64Array.from(cands, (lag) => Math.max(0, comb(acf, lag)) * prior(lag));
    let max = 0;
    for (const x of v) if (x > max) max = x;
    if (max === 0) max = 1;
    for (let j = 0; j < C; j++) v[j] = v[j]! / max;
    salience.push(v);
    centres.push((st + e) / 2);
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

  // 7. Fit each segment's beats. A segment whose beats fit no single grid is split
  // where two fits explain it best; steady parts become a grid of constant or
  // linearly changing tempo, aligned to the onsets.
  const onsets = [...(options.onsets ?? [])].sort((a, b) => a - b);
  const phaseRadius = options.phaseRadius ?? 0.03;
  const pieces: Piece[] = [];
  for (let si = 0; si < segs.length; si++) {
    const P = toSec(segs[si]!.P);
    let bt = dp.filter((_, i) => segOf[i] === si);
    let idx = beatIndices(bt, P);
    let parts: Part[] = bt.length >= 4 ? splitFit(bt, idx, 0, bt.length, P) : [{ from: 0, to: bt.length, fit: null }];
    if (parts.length > 1) {
      // A tempo change too short for the window stage leaves DP beats between the onsets.
      // Re-place each run of weak beats between strong ones, then fit again.
      const repaired = refillWeakRuns(bt, (t) => strengthAt(t) < 0.3 * meanStrength, P / 1.5, P * 1.5, strengthAt);
      if (repaired) {
        bt = repaired;
        idx = beatIndices(bt, P);
        parts = splitFit(bt, idx, 0, bt.length, P);
      }
      // A part that still fits poorly holds beats on the wrong period or phase. Re-place
      // beats across it, between strong beats outside it, by DP over the envelope where each
      // interval is near the segment period or a candidate period: the part's median IBI or
      // fillGap's spacing. Keep the candidate with the most onset support if the fit improves.
      const tried = new Set<number>();
      for (let bad = findPoorPart(parts, tried, bt); bad; bad = findPoorPart(parts, tried, bt)) {
        tried.add(bt[bad.from]!);
        const isStrong = (t: number) => strengthAt(t) >= 0.3 * meanStrength;
        let a = Math.max(0, bad.from - 3);
        while (a > 0 && !isStrong(bt[a]!)) a--;
        let b = Math.min(bt.length - 1, bad.to + 2);
        while (b < bt.length - 1 && !isStrong(bt[b]!)) b++;
        if (b - a < 2) continue;
        const times = bt.slice(bad.from, bad.to);
        const ibis = times.slice(1).map((t, i) => t - times[i]!);
        const fill = fillGap(times[0]!, times[times.length - 1]!, P / 1.5, P * 1.5, strengthAt);
        const periods = [ibis.length ? median(ibis) : P];
        if (fill) periods.push(fill[0]! - times[0]!);
        const support = (ts: readonly number[]) => ts.reduce((s, t) => s + strengthAt(t), 0) / Math.max(1, ts.length);
        let best: { bt: number[]; support: number } | null = null;
        for (const p of periods) {
          if (!(p >= P / 1.5 && p <= P * 1.5)) continue;
          const inner = placeBeats(env, bt[a]! * fr, bt[b]! * fr, [segs[si]!.P, p * fr], tightness).map(toSec);
          if (!inner.length) continue;
          const s = support(inner);
          if (!best || s > best.support) best = { bt: [...bt.slice(0, a + 1), ...inner, ...bt.slice(b)], support: s };
        }
        if (!best || best.support < support(bt.slice(a + 1, b))) continue;
        const nextIdx = beatIndices(best.bt, P);
        const nextParts = splitFit(best.bt, nextIdx, 0, best.bt.length, P);
        if (squaredResidual(nextParts) >= squaredResidual(parts)) continue;
        bt = best.bt;
        idx = nextIdx;
        parts = nextParts;
      }
    }
    // A fit can be tight and still miss a short tempo change: the beats of the change are
    // outliers to it, or lie on its grid away from any onset. Re-place each such run, when
    // the grid there lacks onsets too, by the candidate best supported by onsets, if that
    // candidate is at another tempo, and keep it as its own part.
    const hasOnset = (t: number) => nearestDistance(onsets, t) <= ONSET_RADIUS;
    const breaks = new Set<number>();
    const triedRuns = new Set<number>();
    for (let run = findUnsupportedRun(parts, bt, idx, hasOnset, triedRuns); run; run = findUnsupportedRun(parts, bt, idx, hasOnset, triedRuns)) {
      triedRuns.add(bt[run.from]!);
      const a = run.from - 1;
      const b = run.to;
      if (a < 0 || b >= bt.length) continue;
      const fill = fillGap(bt[a]!, bt[b]!, P / 1.5, P * 1.5, strengthAt);
      const candidates = [bt.slice(run.from, run.to)];
      if (fill) {
        candidates.push(fill);
        candidates.push(placeBeats(env, bt[a]! * fr, bt[b]! * fr, [segs[si]!.P, (fill[0]! - bt[a]!) * fr], tightness).map(toSec));
      }
      let best: { times: number[]; supported: number } | null = null;
      for (const times of candidates) {
        if (times.length < MIN_SHORT_RUN - 1) continue;
        // The change must itself be a steady tempo: the run with its anchors fits one grid.
        const span = [bt[a]!, ...times, bt[b]!];
        const spacing = median(span.slice(1).map((t, i) => t - span[i]!));
        const fit = chooseFit(span, beatIndices(span, spacing), 0, span.length, spacing);
        if (!fit || fit.rms > MAX_RUN_RMS || Math.abs(Math.log(spacing / run.period)) < 0.05) continue;
        const supported = times.filter(hasOnset).length / times.length;
        if (!best || supported > best.supported) best = { times, supported };
      }
      if (!best || best.supported < 0.75) continue;
      bt = [...bt.slice(0, run.from), ...best.times, ...bt.slice(run.to)];
      // The beats on either side of the run start and end the change, so the new part holds them.
      breaks.add(bt[a]!);
      const after = bt[a + best.times.length + 2];
      if (after !== undefined) breaks.add(after);
      idx = beatIndices(bt, P);
      parts = splitAtBreaks(bt, idx, breaks, P);
    }
    for (const part of parts) {
      const fit = part.fit;
      if (!fit || fit.rms > 0.025) {
        const times = bt.slice(part.from, part.to);
        const ibis = times.slice(1).map((t, i) => t - times[i]!);
        pieces.push({ seg: si, times, bpm: 60 / (ibis.length ? median(ibis) : P), steady: false });
        continue;
      }
      const first = idx[part.from]!;
      const last = idx[part.to - 1]!;
      const grid: number[] = [];
      for (let k = first; k <= last; k++) grid.push(evalFit(fit, k));
      const shift = phaseShift(grid, onsets, phaseRadius);
      const times = snapToOnsets(
        grid.map((g) => g + shift),
        onsets,
        options.steadySnapRadius ?? 0,
      );
      const tempoAt = (k: number) => 60 / (fit.c1 + 2 * fit.c2 * (k - fit.k0));
      pieces.push({
        seg: si,
        times,
        bpm: tempoAt(first),
        ...(fit.c2 !== 0 ? { bpmEnd: tempoAt(last) } : {}),
        steady: true,
        tempoAt: (t) => tempoAt(first + nearestIndex(times, t)),
        at: (x) => evalFit(fit, first + x) + shift,
      });
    }
  }
  const finish = (pieces: readonly Piece[], scale: number, minGap: number, candidates: TempoCandidate[]): BeatTrackResult => {
    const out = pieces.flatMap((p, pi) => p.times.map((time) => ({ time, seg: pi })));

    // 8. Drop beats outside the recording or too close to the previous one.
    const kept: { time: number; seg: number }[] = [];
    for (const b of out) {
      // Round before the bounds check so rounding cannot push a beat onto duration.
      const time = Math.round(b.time * 1e6) / 1e6;
      if (time < 0 || time >= duration) continue;
      if (!kept.length || time > kept[kept.length - 1]!.time + minGap) kept.push({ time, seg: b.seg });
    }

    const strengths = kept.map((b) => strengthAt(b.time));
    let maxStrength = 1e-9;
    for (const v of strengths) if (v > maxStrength) maxStrength = v;
    const beats: Marker[] = kept.map((b, i) => ({
      id: `b-${String(i + 1).padStart(4, "0")}`,
      kind: "beat",
      time: b.time,
      strength: Math.round(Math.min(1, Math.max(0, strengths[i]! / maxStrength)) * 1e6) / 1e6,
      origin: "detected",
    }));

    // 9. Segment summaries; steady segments set their part of the tempo curve from their fit.
    const bpm = windowLags.map((lag) => ((60 * fr) / lag) * scale);
    const segments: TempoSegment[] = [];
    const reported: { seg: number; start: number; end: number; tempoAt?: (t: number) => number }[] = [];
    pieces.forEach((p, pi) => {
      const times = beats.filter((_, i) => kept[i]!.seg === pi).map((b) => b.time);
      if (!times.length) return;
      const start = times[0]!;
      const end = times[times.length - 1]!;
      segments.push({ start, end, bpm: p.bpm, ...(p.bpmEnd !== undefined ? { bpmEnd: p.bpmEnd } : {}), steady: p.steady });
      reported.push({ seg: p.seg, start, end, tempoAt: p.tempoAt });
    });
    for (let si = 0; si < segs.length; si++) {
      const own = reported.filter((r) => r.seg === si);
      for (let w = segs[si]!.from; w < segs[si]!.to; w++) {
        // The window takes the tempo of the nearest reported part of its segment, if that part is steady.
        const t = toSec(centres[w]!);
        let near: (typeof own)[number] | undefined;
        let dist = Infinity;
        for (const r of own) {
          const d = Math.max(r.start - t, t - r.end, 0);
          if (d < dist) {
            dist = d;
            near = r;
          }
        }
        if (near?.tempoAt) bpm[w] = near.tempoAt(t);
      }
    }

    return {
      beats,
      tempo: { times: centres.map(toSec), bpm, segments, candidates },
    };
  };
  return { candidates, pieces, strengthAt, minGap, duration, finish };
}

/** Largest distance, as a fraction, between a hint and a simple ratio of the unhinted tempo. */
const RELATED_RANGE = 0.03;

/** The factor 1/3, 1/2, 2 or 3 within RELATED_RANGE of hint / bpm, or undefined. */
function relatedFactor(hint: number, bpm: number): number | undefined {
  return [1 / 2, 2, 1 / 3, 3].find((f) => Math.abs(hint / bpm / f - 1) <= RELATED_RANGE);
}

/**
 * Pieces at `factor` times their tempo, scaling the ordered beats of the whole tracking as
 * trackBeats would report them unhinted (inside [0, duration), at least `minGap` apart).
 * For 1/m, every m-th beat of that sequence is kept, in the phase whose beats have the largest
 * summed envelope strength (ties: the phase holding the first beat). For m, m - 1 beats go
 * between each pair of consecutive beats, on the owning piece's fitted curve when both are in
 * the same piece, else evenly spaced, and m - 1 beats extend the first and last beat; those
 * outside the recording are dropped. Consecutive beats of one original piece form one scaled
 * piece; evenly spaced beats between or beyond different pieces form unsteady pieces of their
 * own. A steady scaled piece with at least two beats takes its tempo from the original fit at
 * each beat's fractional index, and its bpm and bpmEnd from that tempo at its first and last beat.
 */
function scalePieces(
  pieces: readonly Piece[],
  factor: number,
  strengthAt: (t: number) => number,
  duration: number,
  minGap: number,
): Piece[] {
  // The unhinted beats in order, each with its piece and index within the piece.
  const seq: { time: number; piece: number; index: number }[] = [];
  pieces.forEach((p, pi) =>
    p.times.forEach((t, index) => {
      const time = Math.round(t * 1e6) / 1e6;
      if (time < 0 || time >= duration) return;
      if (!seq.length || time > seq[seq.length - 1]!.time + minGap) seq.push({ time, piece: pi, index });
    }),
  );
  // Scaled beats; `own` is false for beats evenly spaced between or beyond different pieces.
  // `index` is the fractional beat index within the piece, on its fit when the piece has one.
  const out: { time: number; piece: number; index: number; own: boolean }[] = [];
  if (factor < 1) {
    const m = Math.round(1 / factor);
    let phase = 0;
    let best = -Infinity;
    for (let ph = 0; ph < m; ph++) {
      let sum = 0;
      for (let i = ph; i < seq.length; i += m) sum += strengthAt(seq[i]!.time);
      if (sum > best) {
        best = sum;
        phase = ph;
      }
    }
    for (let i = phase; i < seq.length; i += m) out.push({ ...seq[i]!, own: true });
  } else {
    const m = Math.round(factor);
    // Beat a fraction f of the way from beat i to beat j of seq, on the fit when both share a steady piece.
    const between = (i: number, j: number, f: number, piece: number) => {
      const a = seq[i]!;
      const b = seq[j]!;
      const at = pieces[a.piece]!.at;
      const index = a.index + f * (b.index - a.index);
      if (a.piece !== b.piece) return { time: a.time + f * (b.time - a.time), piece, index, own: false };
      return { time: at ? at(index) : a.time + f * (b.time - a.time), piece, index, own: true };
    };
    const n = seq.length;
    if (n >= 2) for (let j = m - 1; j >= 1; j--) out.push(between(0, 1, -j / m, seq[0]!.piece));
    for (let i = 0; i < n; i++) {
      out.push({ ...seq[i]!, own: true });
      if (i + 1 < n) for (let j = 1; j < m; j++) out.push(between(i, i + 1, j / m, seq[i]!.piece));
    }
    if (n >= 2) for (let j = 1; j < m; j++) out.push(between(n - 2, n - 1, 1 + j / m, seq[n - 1]!.piece));
  }
  const inside = out.filter((b) => {
    const time = Math.round(b.time * 1e6) / 1e6;
    return time >= 0 && time < duration;
  });
  // Runs of consecutive beats with the same piece and ownership.
  const runs: (typeof inside)[] = [];
  for (const b of inside) {
    const run = runs[runs.length - 1];
    if (run && run[0]!.piece === b.piece && run[0]!.own === b.own) run.push(b);
    else runs.push([b]);
  }
  return runs.map((run) => {
    const p = pieces[run[0]!.piece]!;
    const times = run.map((b) => b.time);
    const at = p.at;
    if (!run[0]!.own || !p.steady || !at || run.length < 2) {
      const ibis = times.slice(1).map((t, i) => t - times[i]!);
      const bpm = run[0]!.own || !ibis.length ? p.bpm * factor : 60 / median(ibis);
      return { seg: p.seg, times, bpm, steady: false };
    }
    // Tempo at a fractional index: the fit is quadratic, so this central difference is its exact slope.
    const tempo = (x: number) => (60 / (at(x + 0.5) - at(x - 0.5))) * factor;
    // Fractional index at a time, interpolated between the run's beats and held beyond its ends.
    const indexAt = (t: number) => {
      if (t <= times[0]!) return run[0]!.index;
      for (let i = 1; i < run.length; i++) {
        if (t <= times[i]!) {
          const u = (t - times[i - 1]!) / (times[i]! - times[i - 1]!);
          return run[i - 1]!.index + u * (run[i]!.index - run[i - 1]!.index);
        }
      }
      return run[run.length - 1]!.index;
    };
    return {
      seg: p.seg,
      times,
      steady: true,
      bpm: tempo(run[0]!.index),
      ...(p.bpmEnd !== undefined ? { bpmEnd: tempo(run[run.length - 1]!.index) } : {}),
      tempoAt: (t: number) => tempo(indexAt(t)),
      at,
    };
  });
}

/** Half of the width of the global tempo search around a tempo hint, as a fraction. */
const HINT_RANGE = 0.06;

/**
 * Global tempo candidates from the whole-track comb score: the chosen lag first with
 * score 1, then its half and double tempo when inside [lagMin, lagMax], then the
 * strongest other local maxima, at most 5 and at least 2% apart. Each lag is refined
 * on a 0.01-frame grid within a quarter frame; scores are relative to the chosen lag.
 */
function tempoCandidates(scoreAt: (lag: number) => number, chosen: number, lagMin: number, lagMax: number, fr: number): TempoCandidate[] {
  const refine = (lag: number) => {
    let best = lag;
    let bestScore = scoreAt(lag);
    for (let l = Math.max(lagMin, lag - 0.25); l <= Math.min(lagMax, lag + 0.25); l += 0.01) {
      const v = scoreAt(l);
      if (v > bestScore) {
        bestScore = v;
        best = l;
      }
    }
    return best;
  };
  const top = refine(chosen);
  const ref = scoreAt(top);
  const relative = (lag: number) => {
    const r = ref > 0 ? scoreAt(lag) / ref : 0;
    return Math.min(1, Math.max(MIN_CANDIDATE_SCORE, r));
  };
  const out: { lag: number; score: number }[] = [{ lag: top, score: 1 }];
  const distinct = (lag: number) => out.every((c) => Math.abs(Math.log(lag / c.lag)) > 0.02);
  const forced: { lag: number; score: number }[] = [];
  for (const lag of [top * 2, top / 2]) {
    if (lag < lagMin || lag > lagMax) continue;
    const r = refine(lag);
    forced.push({ lag: r, score: relative(r) });
  }
  for (const c of forced.sort((a, b) => b.score - a.score)) if (distinct(c.lag)) out.push(c);
  const peaks: { lag: number; score: number }[] = [];
  for (let lag = lagMin + 0.25; lag + 0.25 <= lagMax; lag += 0.25) {
    const v = scoreAt(lag);
    if (v > 0 && v >= scoreAt(lag - 0.25) && v > scoreAt(lag + 0.25)) {
      const r = refine(lag);
      peaks.push({ lag: r, score: relative(r) });
    }
  }
  for (const c of peaks.sort((a, b) => b.score - a.score)) {
    if (out.length >= MAX_CANDIDATES) break;
    if (distinct(c.lag)) out.push(c);
  }
  const [first, ...rest] = out;
  return [first!, ...rest.sort((a, b) => b.score - a.score)].map((c) => ({ bpm: (60 * fr) / c.lag, score: c.score }));
}

/** At most this many tempo candidates are reported. */
const MAX_CANDIDATES = 5;

/** Score given to a weak forced half or double tempo candidate, so every score stays above 0. */
const MIN_CANDIDATE_SCORE = 1e-3;

/**
 * Move each beat to the nearest onset within the radius, keeping beats strictly
 * increasing: a beat stays put when no onset is that close or when moving would reorder it.
 */
function snapToOnsets(times: readonly number[], onsets: readonly number[], radius: number): number[] {
  if (!(radius > 0) || !onsets.length) return [...times];
  const out: number[] = [];
  for (let i = 0; i < times.length; i++) {
    const t = times[i]!;
    let lo = 0;
    let hi = onsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (onsets[mid]! < t) lo = mid + 1;
      else hi = mid;
    }
    let best = t;
    let dist = radius;
    for (const o of [onsets[lo - 1], onsets[lo]]) {
      if (o !== undefined && Math.abs(o - t) <= dist) {
        dist = Math.abs(o - t);
        best = o;
      }
    }
    const prev = out.length ? out[out.length - 1]! : -Infinity;
    const next = i + 1 < times.length ? times[i + 1]! : Infinity;
    out.push(best > prev && best < next ? best : t);
  }
  return out;
}

/** Beats of one part of the output, with the tempo summary reported for them. */
interface Piece {
  /** Index of the window segment the beats came from. */
  seg: number;
  times: number[];
  bpm: number;
  bpmEnd?: number;
  steady: boolean;
  /** Tempo of a steady piece at a time, BPM. */
  tempoAt?: (t: number) => number;
  /** Fitted time of a steady piece at a fractional beat index; index 0 is the first grid beat. */
  at?: (x: number) => number;
}

/** time = c0 + c1 (k - k0) + c2 (k - k0)^2 for beat index k; c2 is 0 for a constant tempo. */
interface TempoFit {
  k0: number;
  c0: number;
  c1: number;
  c2: number;
  /** RMS residual over inliers, seconds. */
  rms: number;
}

/** DP beats [from, to) of a segment and the fit chosen for them. */
interface Part {
  from: number;
  to: number;
  fit: TempoFit | null;
}

/** Beat indices counting periods from the first beat, so a skipped beat leaves a gap. */
function beatIndices(bt: readonly number[], P: number): number[] {
  const idx: number[] = bt.length ? [0] : [];
  for (let i = 1; i < bt.length; i++) idx.push(idx[i - 1]! + Math.max(1, Math.round((bt[i]! - bt[i - 1]!) / P)));
  return idx;
}

function evalFit(fit: TempoFit, k: number): number {
  const x = k - fit.k0;
  return fit.c0 + fit.c1 * x + fit.c2 * x * x;
}

/**
 * Least-squares fit of beat time as a polynomial of degree 1 (constant tempo) or
 * 2 (linearly changing tempo) in beat index over beats [from, to). Outliers beyond
 * 0.2 periods are dropped over three iterations; rms is over the remaining inliers.
 */
function fitPoly(bt: readonly number[], idx: readonly number[], from: number, to: number, degree: 1 | 2, P: number): TempoFit | null {
  const limit = 0.2 * P;
  const d = degree + 1;
  let inlier = new Array<boolean>(to - from).fill(true);
  let fit: TempoFit | null = null;
  for (let it = 0; it < 3; it++) {
    let count = 0;
    let k0 = 0;
    for (let i = from; i < to; i++) {
      if (inlier[i - from]) {
        count++;
        k0 += idx[i]!;
      }
    }
    if (count < d) return null;
    k0 /= count;
    // Normal equations: A[r][c] = sum x^(r+c), with sum x^r t in the augmented column d.
    const A = Array.from({ length: d }, () => new Array<number>(d + 1).fill(0));
    for (let i = from; i < to; i++) {
      if (!inlier[i - from]) continue;
      const x = idx[i]! - k0;
      const pw = [1, x, x * x];
      for (let r = 0; r < d; r++) {
        for (let c = 0; c < d; c++) A[r]![c]! += pw[r]! * pw[c]!;
        A[r]![d]! += pw[r]! * bt[i]!;
      }
    }
    const c = solve(A);
    if (!c) return null;
    fit = { k0, c0: c[0]!, c1: c[1]!, c2: degree === 2 ? c[2]! : 0, rms: 0 };
    let q = 0;
    let inliers = 0;
    inlier = inlier.map((_, j) => {
      const r = bt[from + j]! - evalFit(fit!, idx[from + j]!);
      if (Math.abs(r) >= limit) return false;
      q += r * r;
      inliers++;
      return true;
    });
    fit.rms = inliers ? Math.sqrt(q / inliers) : Infinity;
  }
  return fit;
}

/** Gaussian elimination with partial pivoting on an augmented d x (d + 1) matrix; null when singular. */
function solve(A: number[][]): number[] | null {
  const d = A.length;
  for (let i = 0; i < d; i++) {
    let p = i;
    for (let r = i + 1; r < d; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[p]![i]!)) p = r;
    if (!(Math.abs(A[p]![i]!) > 1e-12)) return null;
    [A[i], A[p]] = [A[p]!, A[i]!];
    for (let r = i + 1; r < d; r++) {
      const f = A[r]![i]! / A[i]![i]!;
      for (let c = i; c <= d; c++) A[r]![c]! -= f * A[i]![c]!;
    }
  }
  const x = new Array<number>(d).fill(0);
  for (let i = d - 1; i >= 0; i--) {
    let v = A[i]![d]!;
    for (let c = i + 1; c < d; c++) v -= A[i]![c]! * x[c]!;
    x[i] = v / A[i]![i]!;
  }
  return x;
}

/**
 * Constant-tempo fit, or the linear tempo change when it lowers the inlier RMS by at
 * least 25% and moves some beat more than 5 ms from the constant-tempo grid.
 */
function chooseFit(bt: readonly number[], idx: readonly number[], from: number, to: number, P: number): TempoFit | null {
  const line = fitPoly(bt, idx, from, to, 1, P);
  if (!line || to - from < 6) return line;
  const quad = fitPoly(bt, idx, from, to, 2, P);
  if (!quad || quad.rms > 0.75 * line.rms) return line;
  let deviation = 0;
  for (let k = idx[from]!; k <= idx[to - 1]!; k++) deviation = Math.max(deviation, Math.abs(evalFit(quad, k) - evalFit(line, k)));
  return deviation > 0.005 ? quad : line;
}

/** Parts of at least this many beats may come from a split. */
const MIN_SPLIT_BEATS = 8;

/**
 * Fit beats [from, to); when the inlier RMS residual is over 3 ms and splitting in two
 * lowers it by at least 40%, split at the best beat and fit both parts recursively.
 * Outliers do not count: a real track whose DP beats lose phase for a while keeps one grid.
 */
function splitFit(bt: readonly number[], idx: readonly number[], from: number, to: number, P: number): Part[] {
  const fit = chooseFit(bt, idx, from, to, P);
  if (!fit || fit.rms <= 0.003 || to - from < 2 * MIN_SPLIT_BEATS) return [{ from, to, fit }];
  let best = Infinity;
  let at = -1;
  for (let k = from + MIN_SPLIT_BEATS; k <= to - MIN_SPLIT_BEATS; k++) {
    const left = chooseFit(bt, idx, from, k, P);
    const right = chooseFit(bt, idx, k, to, P);
    if (!left || !right) continue;
    const ms = (left.rms ** 2 * (k - from) + right.rms ** 2 * (to - k)) / (to - from);
    if (ms < best) {
      best = ms;
      at = k;
    }
  }
  if (at < 0 || best > 0.6 ** 2 * fit.rms ** 2) return [{ from, to, fit }];
  return [...splitFit(bt, idx, from, at, P), ...splitFit(bt, idx, at, to, P)];
}

/** Median offset from grid points to their nearest onset within the radius, or 0 without enough matches. */
function phaseShift(grid: readonly number[], onsets: readonly number[], radius: number): number {
  const offsets: number[] = [];
  let j = 0;
  for (const g of radius > 0 ? grid : []) {
    while (j < onsets.length && onsets[j]! < g) j++;
    let best = Infinity;
    for (const o of [onsets[j - 1], onsets[j]]) if (o !== undefined && Math.abs(o - g) < Math.abs(best)) best = o - g;
    if (Math.abs(best) <= radius) offsets.push(best);
  }
  // Short segments need fewer matches: half their beats, at least 3, at most 8.
  const minMatches = Math.min(8, Math.max(3, Math.ceil(0.5 * grid.length)));
  return offsets.length >= minMatches ? median(offsets) : 0;
}

/**
 * Evenly spaced beats strictly between a and b, with the spacing in [minPeriod, maxPeriod]
 * whose beats have the highest mean envelope strength; null when no spacing fits.
 */
function fillGap(a: number, b: number, minPeriod: number, maxPeriod: number, strengthAt: (t: number) => number): number[] | null {
  const gap = b - a;
  let best = -Infinity;
  let count = 0;
  for (let m = Math.max(2, Math.ceil(gap / maxPeriod)); gap / m >= minPeriod; m++) {
    let s = 0;
    for (let j = 1; j < m; j++) s += strengthAt(a + (j * gap) / m);
    s /= m - 1;
    if (s > best) {
      best = s;
      count = m;
    }
  }
  if (!count) return null;
  return Array.from({ length: count - 1 }, (_, j) => a + ((j + 1) * gap) / count);
}

/**
 * Replace each run of weak beats that has a strong beat on both sides with fillGap's
 * beats between those two. Returns null when nothing changed.
 */
function refillWeakRuns(
  bt: readonly number[],
  isWeak: (t: number) => boolean,
  minPeriod: number,
  maxPeriod: number,
  strengthAt: (t: number) => number,
): number[] | null {
  const out: number[] = [];
  let changed = false;
  for (let i = 0; i < bt.length; ) {
    if (!isWeak(bt[i]!) || i === 0) {
      out.push(bt[i++]!);
      continue;
    }
    let j = i;
    while (j < bt.length && isWeak(bt[j]!)) j++;
    const filled = j < bt.length ? fillGap(bt[i - 1]!, bt[j]!, minPeriod, maxPeriod, strengthAt) : null;
    if (filled) {
      out.push(...filled);
      changed = true;
    } else out.push(...bt.slice(i, j));
    i = j;
  }
  return changed ? out : null;
}

/** First part whose fit is missing or over 3 ms RMS and whose first beat has not been tried. */
function findPoorPart(parts: readonly Part[], tried: ReadonlySet<number>, bt: readonly number[]): Part | undefined {
  return parts.find((p) => (!p.fit || p.fit.rms > 0.003) && p.to - p.from >= 2 && !tried.has(bt[p.from]!));
}

/** A beat counts as supported when an onset lies within this many seconds. */
const ONSET_RADIUS = 0.03;

/** Runs of at least this many beats off a fitted grid may become their own part. */
const MIN_SHORT_RUN = 4;

/** Largest RMS residual, seconds, of a re-placed run and its anchors on one grid. */
const MAX_RUN_RMS = 0.005;

/** Distance from t to the nearest value in a sorted array; Infinity when it is empty. */
function nearestDistance(sorted: readonly number[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  let d = Infinity;
  if (lo < sorted.length) d = sorted[lo]! - t;
  if (lo > 0) d = Math.min(d, t - sorted[lo - 1]!);
  return d;
}

/**
 * First untried run of at least MIN_SHORT_RUN consecutive beats, possibly across parts, that
 * are each more than ONSET_RADIUS off their part's grid or without an onset, where fewer than
 * half of the grid points across the run have an onset. `period` is the median period of the
 * fits across the run, seconds. Runs that touch a part without a fit are skipped.
 */
function findUnsupportedRun(
  parts: readonly Part[],
  bt: readonly number[],
  idx: readonly number[],
  hasOnset: (t: number) => boolean,
  tried: ReadonlySet<number>,
): { from: number; to: number; period: number } | undefined {
  const fitOf = new Array<TempoFit | null>(bt.length).fill(null);
  for (const p of parts) for (let i = p.from; i < p.to; i++) fitOf[i] = p.fit;
  const suspect = (i: number) => {
    const fit = fitOf[i];
    return !!fit && (Math.abs(bt[i]! - evalFit(fit, idx[i]!)) > ONSET_RADIUS || !hasOnset(bt[i]!));
  };
  for (let i = 0; i < bt.length; ) {
    if (!suspect(i)) {
      i++;
      continue;
    }
    let j = i;
    while (j < bt.length && suspect(j)) j++;
    if (j - i >= MIN_SHORT_RUN && !tried.has(bt[i]!)) {
      let grid = 0;
      let supported = 0;
      const periods: number[] = [];
      for (const { from, to, fit } of parts) {
        const lo = Math.max(from, i);
        const hi = Math.min(to, j);
        if (!fit || lo >= hi) continue;
        periods.push(fit.c1);
        for (let k = idx[lo]!; k <= idx[hi - 1]!; k++, grid++) if (hasOnset(evalFit(fit, k))) supported++;
      }
      if (supported < 0.5 * grid) return { from: i, to: j, period: median(periods) };
    }
    i = j;
  }
  return undefined;
}

/** splitFit over the ranges between breaks: a part starts at each beat whose time is in `breaks`. */
function splitAtBreaks(bt: readonly number[], idx: readonly number[], breaks: ReadonlySet<number>, P: number): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (let i = 1; i <= bt.length; i++) {
    if (i < bt.length && !breaks.has(bt[i]!)) continue;
    parts.push(...(i - from >= 2 ? splitFit(bt, idx, from, i, P) : [{ from, to: i, fit: null }]));
    from = i;
  }
  return parts;
}

/** Sum over parts of squared RMS residual times beat count; a part without a fit counts as 25 ms RMS. */
function squaredResidual(parts: readonly Part[]): number {
  return parts.reduce((s, p) => s + (p.fit ? p.fit.rms : 0.025) ** 2 * (p.to - p.from), 0);
}

/**
 * Beats strictly between frames a and b, both beats, by dynamic programming over the
 * envelope: each interval is scored by its log ratio to the nearest of the periods (frames).
 */
function placeBeats(env: Float64Array, a: number, b: number, periods: readonly number[], tightness: number): number[] {
  const fa = Math.round(a);
  const fb = Math.min(env.length - 1, Math.round(b));
  const minP = Math.min(...periods);
  const maxP = Math.max(...periods);
  const len = fb - fa + 1;
  const score = new Float64Array(len).fill(-Infinity);
  const back = new Int32Array(len).fill(-1);
  score[0] = 0;
  for (let t = 1; t < len; t++) {
    let best = -Infinity;
    let arg = -1;
    for (let p = Math.max(0, Math.round(t - 2 * maxP)); p <= Math.round(t - minP / 2); p++) {
      if (score[p] === -Infinity) continue;
      let r = Infinity;
      for (const P of periods) r = Math.min(r, Math.log((t - p) / P) ** 2);
      const v = score[p]! - tightness * r;
      if (v > best) {
        best = v;
        arg = p;
      }
    }
    if (arg < 0) continue;
    score[t] = env[fa + t]! + best;
    back[t] = arg;
  }
  const out: number[] = [];
  for (let t = back[len - 1]!; t > 0; t = back[t]!) out.push(fa + t);
  return out.reverse();
}

/** Index of the value in a sorted array nearest to t. */
function nearestIndex(sorted: readonly number[], t: number): number {
  let best = 0;
  for (let i = 1; i < sorted.length; i++) if (Math.abs(sorted[i]! - t) < Math.abs(sorted[best]! - t)) best = i;
  return best;
}

/** Sum of the comb weights 1/k for k = 1..4. */
const COMB_WEIGHT = 1 + 1 / 2 + 1 / 3 + 1 / 4;

/**
 * Median over full analysis windows of the best comb salience in [lagMin, lagMax],
 * with each window's ACF centred on its own mean and divided by its own variance.
 */
function windowedSalience(sm: Float64Array, winFrames: number, hopFrames: number, lagMin: number, lagMax: number): number {
  const values: number[] = [];
  const last = Math.max(0, sm.length - winFrames);
  const spans: [number, number][] = [];
  for (let st = 0; st <= last; st += hopFrames) spans.push([st, Math.min(sm.length, st + winFrames)]);
  const acfs = windowedAutocorrelation(sm, spans, Math.ceil(4 * lagMax));
  for (let w = 0; w < spans.length; w++) {
    const [st, e] = spans[w]!;
    let mean = 0;
    for (let i = st; i < e; i++) mean += sm[i]!;
    mean /= e - st;
    let variance = 0;
    for (let i = st; i < e; i++) variance += (sm[i]! - mean) ** 2;
    variance /= e - st;
    if (!(variance > 0)) continue;
    const acf = acfs[w]!;
    let best = 0;
    for (let lag = lagMin; lag <= lagMax; lag += 0.25) best = Math.max(best, comb(acf, lag) - mean * mean * COMB_WEIGHT);
    values.push(best / variance);
  }
  return values.length ? median(values) : 0;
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

/**
 * autocorrelation() for many windows [from, to) of one envelope at once. For each lag the
 * lagged products are summed once into a running prefix, so every window reads its sum as a
 * difference of two prefixes: O(n * maxLag) in total instead of O(windows * window * maxLag).
 */
function windowedAutocorrelation(env: Float64Array, spans: readonly (readonly [number, number])[], maxLag: number): Float64Array[] {
  const out = spans.map(() => new Float64Array(maxLag + 2));
  const prefix = new Float64Array(env.length + 1);
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    const m = env.length - lag;
    let s = 0;
    for (let i = 0; i < m; i++) {
      prefix[i] = s;
      s += env[i]! * env[i + lag]!;
    }
    prefix[Math.max(0, m)] = s;
    for (let w = 0; w < spans.length; w++) {
      const [from, to] = spans[w]!;
      const end = to - lag;
      out[w]![lag] = end > from ? (prefix[end]! - prefix[from]!) / Math.max(1, to - from - lag) : 0;
    }
  }
  return out;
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
