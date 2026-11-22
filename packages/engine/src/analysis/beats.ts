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
  /** Cost of changing tempo between analysis windows. */
  tempoChangePenalty?: number;
}

export interface TempoCurve {
  /** Window centre times in seconds. */
  times: number[];
  /** Estimated BPM per window. */
  bpm: number[];
}

export interface BeatTrackResult {
  beats: Marker[];
  tempo: TempoCurve;
}

/**
 * Beat tracking with a time-varying tempo. Local tempo comes from windowed
 * autocorrelation of the onset envelope, smoothed across windows by Viterbi
 * decoding; beats are then placed by dynamic programming (Ellis 2007) against
 * the local period, so a tempo change does not break the grid.
 */
export function trackBeats(sf: SpectralFlux, options: BeatTrackOptions = {}): BeatTrackResult {
  const fr = sf.frameRate;
  const minBpm = options.minBpm ?? 70;
  const maxBpm = options.maxBpm ?? 190;
  const preferred = options.preferredBpm ?? 120;
  const winFrames = Math.round((options.window ?? 6) * fr);
  const hopFrames = Math.max(1, Math.round((options.windowHop ?? 1) * fr));
  const tightness = options.tightness ?? 100;
  const changePenalty = options.tempoChangePenalty ?? 30;

  const env = standardize(sf.flux);
  const n = env.length;
  const lagMin = Math.max(1, Math.floor((60 / maxBpm) * fr));
  const lagMax = Math.ceil((60 / minBpm) * fr);
  const nLags = lagMax - lagMin + 1;

  // 1. Windowed tempo salience.
  const centres: number[] = [];
  const salience: Float64Array[] = [];
  const effWin = Math.min(winFrames, n);
  for (let start = 0; start + effWin <= n; start += hopFrames) {
    const s = new Float64Array(nLags);
    for (let li = 0; li < nLags; li++) {
      const lag = lagMin + li;
      let acc = 0;
      // Include the double lag to favour the beat level over the half-beat.
      for (let i = start; i + lag < start + effWin; i++) acc += env[i]! * env[i + lag]!;
      let acc2 = 0;
      for (let i = start; i + 2 * lag < start + effWin; i++) acc2 += env[i]! * env[i + 2 * lag]!;
      const bpm = (60 * fr) / lag;
      const prior = Math.exp(-0.5 * (Math.log2(bpm / preferred) / 0.9) ** 2);
      s[li] = Math.max(0, (acc + 0.5 * acc2) / effWin) * prior;
    }
    const max = Math.max(...s) || 1;
    for (let li = 0; li < nLags; li++) s[li] = s[li]! / max;
    centres.push(start + effWin / 2);
    salience.push(s);
    if (effWin === n) break;
  }

  // 2. Viterbi over windows: stay near the previous tempo unless evidence changes.
  const W = salience.length;
  const path = new Int32Array(W);
  {
    let score = Float64Array.from(salience[0]!, (v) => Math.log(v + 1e-3));
    const back: Int32Array[] = [];
    for (let w = 1; w < W; w++) {
      const next = new Float64Array(nLags);
      const bk = new Int32Array(nLags);
      for (let j = 0; j < nLags; j++) {
        let best = -Infinity;
        let arg = 0;
        const lj = lagMin + j;
        for (let i = 0; i < nLags; i++) {
          const r = Math.log((lagMin + i) / lj);
          const v = score[i]! - changePenalty * r * r;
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
    for (let j = 1; j < nLags; j++) if (score[j]! > score[arg]!) arg = j;
    path[W - 1] = arg;
    for (let w = W - 1; w > 0; w--) {
      arg = back[w - 1]![arg]!;
      path[w - 1] = arg;
    }
  }
  const windowPeriods = Array.from(path, (li, w) => refineLag(salience[w]!, li) + lagMin);

  // 3. Per-frame period by linear interpolation between window centres.
  const period = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    if (W === 1 || f <= centres[0]!) period[f] = windowPeriods[0]!;
    else if (f >= centres[W - 1]!) period[f] = windowPeriods[W - 1]!;
    else {
      let w = 0;
      while (centres[w + 1]! < f) w++;
      const a = centres[w]!;
      const b = centres[w + 1]!;
      const u = (f - a) / (b - a);
      period[f] = windowPeriods[w]! * (1 - u) + windowPeriods[w + 1]! * u;
    }
  }

  // 4. Dynamic-programming beat placement.
  const score = new Float64Array(n);
  const backlink = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    const P = period[t]!;
    const from = Math.max(0, Math.round(t - 2 * P));
    const to = Math.round(t - P / 2);
    let best = -Infinity;
    let arg = -1;
    for (let p = from; p <= to; p++) {
      const r = Math.log((t - p) / P);
      const v = score[p]! - tightness * r * r;
      if (v > best) {
        best = v;
        arg = p;
      }
    }
    score[t] = env[t]! + (arg >= 0 ? Math.max(0, best) : 0);
    backlink[t] = arg >= 0 && best > 0 ? arg : -1;
  }
  // Start from the best-scoring local peak in the final period.
  const lastP = Math.round(period[n - 1]!);
  let end = n - 1;
  for (let t = Math.max(0, n - 1 - lastP); t < n; t++) if (score[t]! > score[end]!) end = t;
  const frames: number[] = [];
  for (let t = end; t >= 0; t = backlink[t]!) {
    frames.push(t);
    if (backlink[t] === -1) break;
  }
  frames.reverse();

  // 5. Trim weak beats at the edges (silence lead-in / tail).
  const strengths = frames.map((f) => localMax(env, f, 3));
  const meanStrength = strengths.reduce((a, b) => a + b, 0) / (strengths.length || 1);
  let first = 0;
  let last = frames.length - 1;
  while (first < last && strengths[first]! < 0.3 * meanStrength) first++;
  while (last > first && strengths[last]! < 0.3 * meanStrength) last--;
  const kept = frames.slice(first, last + 1);
  const maxStrength = Math.max(...strengths, 1e-9);

  const beats: Marker[] = kept.map((f, i) => ({
    id: `b-${String(i + 1).padStart(4, "0")}`,
    kind: "beat",
    time: Math.round(((f * sf.hop) / sf.sampleRate) * 1e6) / 1e6,
    strength: Math.round(Math.min(1, Math.max(0, localMax(env, f, 3) / maxStrength)) * 1e6) / 1e6,
    origin: "detected",
  }));

  return {
    beats,
    tempo: {
      times: centres.map((c) => (c * sf.hop) / sf.sampleRate),
      bpm: windowPeriods.map((lag) => (60 * fr) / lag),
    },
  };
}

/** Parabolic interpolation around a salience peak, in lag units relative to lagMin. */
function refineLag(s: Float64Array, i: number): number {
  if (i <= 0 || i >= s.length - 1) return i;
  const a = s[i - 1]!;
  const b = s[i]!;
  const c = s[i + 1]!;
  const d = a - 2 * b + c;
  if (d >= 0) return i;
  return i + (0.5 * (a - c)) / d;
}

function standardize(x: Float64Array): Float64Array {
  let mean = 0;
  for (const v of x) mean += v;
  mean /= x.length || 1;
  let varr = 0;
  for (const v of x) varr += (v - mean) ** 2;
  const sd = Math.sqrt(varr / (x.length || 1)) || 1;
  return Float64Array.from(x, (v) => v / sd);
}

function localMax(x: Float64Array, i: number, w: number): number {
  let m = 0;
  for (let j = Math.max(0, i - w); j <= Math.min(x.length - 1, i + w); j++) m = Math.max(m, x[j]!);
  return m;
}
