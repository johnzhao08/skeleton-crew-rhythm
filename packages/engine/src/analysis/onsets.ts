import type { Band, Marker } from "./markers.ts";
import { slidingMedian, type SpectralFlux } from "./spectral.ts";

export interface OnsetOptions {
  /** Threshold above the local median, relative to the envelope peak. */
  delta?: number;
  /** Multiplier on the local median. */
  lambda?: number;
  /** Half-width of the median window in seconds. */
  medianWindow?: number;
  /** Minimum gap between onsets in seconds. */
  minGap?: number;
  /** Refine each onset in the time domain to ~1 ms. */
  refine?: boolean;
}

/**
 * Pick onsets from a spectral-flux envelope with an adaptive median threshold,
 * then refine each pick to the steepest energy rise in the waveform.
 */
export function detectOnsets(
  samples: Float32Array,
  sf: SpectralFlux,
  options: OnsetOptions = {},
): Marker[] {
  const delta = options.delta ?? 0.06;
  const lambda = options.lambda ?? 1.4;
  const fr = sf.frameRate;
  const w = Math.max(1, Math.round((options.medianWindow ?? 0.12) * fr));
  const minGapFrames = Math.max(1, Math.round((options.minGap ?? 0.035) * fr));
  const env = normalize(sf.flux);
  const med = slidingMedian(env, w);

  const picks: number[] = [];
  const localW = Math.max(1, Math.round(0.03 * fr));
  for (let i = 1; i < env.length - 1; i++) {
    const v = env[i]!;
    if (v < delta + lambda * med[i]!) continue;
    let isMax = true;
    for (let j = Math.max(0, i - localW); j <= Math.min(env.length - 1, i + localW); j++) {
      if (env[j]! > v || (env[j] === v && j < i)) {
        isMax = false;
        break;
      }
    }
    if (!isMax) continue;
    const last = picks[picks.length - 1];
    if (last !== undefined && i - last < minGapFrames) {
      if (v > env[last]!) picks[picks.length - 1] = i;
      continue;
    }
    picks.push(i);
  }

  const refine = options.refine ?? true;
  return picks.map((frame, idx) => {
    const coarse = (frame * sf.hop) / sf.sampleRate;
    const time = refine ? refineOnset(samples, sf.sampleRate, coarse) : coarse;
    return {
      id: `o-${String(idx + 1).padStart(4, "0")}`,
      kind: "onset",
      time: round6(time),
      strength: round6(Math.min(1, env[frame]!)),
      band: dominantBand(sf, frame + Math.max(1, Math.round(0.012 * fr))),
      origin: "detected",
    } satisfies Marker;
  });
}

/**
 * Find the steepest rise in 1 ms block energy (dB) near a coarse onset time.
 * Spectral frames are ~23 ms long; this brings the marker onto the transient.
 */
export function refineOnset(samples: Float32Array, sampleRate: number, coarse: number): number {
  const block = Math.max(1, Math.round(sampleRate * 0.001));
  const from = Math.max(0, Math.floor((coarse - 0.03) * sampleRate));
  const to = Math.min(samples.length, Math.ceil((coarse + 0.015) * sampleRate));
  const nBlocks = Math.floor((to - from) / block);
  if (nBlocks < 4) return coarse;
  const db = new Float64Array(nBlocks);
  let maxE = 0;
  const energy = new Float64Array(nBlocks);
  for (let b = 0; b < nBlocks; b++) {
    let e = 0;
    for (let i = 0; i < block; i++) {
      const s = samples[from + b * block + i]!;
      e += s * s;
    }
    energy[b] = e;
    if (e > maxE) maxE = e;
    db[b] = 10 * Math.log10(e + 1e-12);
  }
  let best = -1;
  let bestRise = 0;
  for (let b = 2; b < nBlocks; b++) {
    if (energy[b]! < maxE * 0.02) continue;
    const rise = db[b]! - db[b - 2]!;
    if (rise > bestRise) {
      bestRise = rise;
      best = b;
    }
  }
  if (best < 0 || bestRise < 3) return coarse;
  // The rise lands in block `best`; step back one block to its leading edge.
  return (from + (best - 1) * block + block / 2) / sampleRate;
}

/**
 * Label by where the energy sits just after the onset: kick-like (low),
 * snare-like (mid) or hat-like (high). A loud kick under a quiet hat is low.
 */
function dominantBand(sf: SpectralFlux, frame: number): Band {
  const f = Math.min(frame, sf.flux.length - 1);
  const [lo, , hi] = sf.energyShare.map((b) => b[f] ?? 0) as [number, number, number];
  if (lo > 0.5) return "low";
  if (hi > 0.5) return "high";
  return "mid";
}

function normalize(x: Float64Array): Float64Array {
  const sorted = Float64Array.from(x).sort();
  const ref = sorted[Math.floor(sorted.length * 0.995)] || 1;
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i]! / ref;
  return out;
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}
