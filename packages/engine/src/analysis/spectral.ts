import { fft } from "./fft.ts";

export interface SpectralFluxOptions {
  /** FFT frame length in samples (power of two). */
  frameSize?: number;
  /** Hop between frames in samples. */
  hop?: number;
  /** Band edges in Hz between low/mid and mid/high. */
  bandEdges?: [number, number];
}

export interface SpectralFlux {
  /** Positive spectral flux per frame (log-compressed magnitudes). */
  flux: Float64Array;
  /** Flux split into low, mid and high bands. */
  bands: [Float64Array, Float64Array, Float64Array];
  /** Share of linear spectral energy in the low, mid and high bands per frame. */
  energyShare: [Float64Array, Float64Array, Float64Array];
  hop: number;
  frameSize: number;
  sampleRate: number;
  /** Frames per second. */
  frameRate: number;
}

/**
 * Frame i is centred on sample i * hop, so frame time is i * hop / sampleRate.
 * onProgress, when given, receives the share of frames done in [0, 1], ending with 1.
 */
export function spectralFlux(
  samples: Float32Array,
  sampleRate: number,
  options: SpectralFluxOptions = {},
  onProgress?: (fraction: number) => void,
): SpectralFlux {
  const frameSize = options.frameSize ?? 1024;
  const hop = options.hop ?? 256;
  const [lowEdge, highEdge] = options.bandEdges ?? [200, 5000];
  const half = frameSize >> 1;
  const nFrames = Math.max(1, Math.ceil(samples.length / hop));
  const window = new Float64Array(frameSize);
  for (let i = 0; i < frameSize; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frameSize);

  const binHz = sampleRate / frameSize;
  const lowBin = Math.round(lowEdge / binHz);
  const highBin = Math.round(highEdge / binHz);

  const flux = new Float64Array(nFrames);
  const bands: [Float64Array, Float64Array, Float64Array] = [
    new Float64Array(nFrames),
    new Float64Array(nFrames),
    new Float64Array(nFrames),
  ];
  const energyShare: [Float64Array, Float64Array, Float64Array] = [
    new Float64Array(nFrames),
    new Float64Array(nFrames),
    new Float64Array(nFrames),
  ];
  const re = new Float64Array(frameSize);
  const im = new Float64Array(frameSize);
  let prev = new Float64Array(half + 1);
  let cur = new Float64Array(half + 1);

  const progressEvery = Math.max(1, Math.ceil(nFrames / 20));
  for (let f = 0; f < nFrames; f++) {
    if (onProgress && f % progressEvery === 0) onProgress(f / nFrames);
    const start = f * hop - half;
    for (let i = 0; i < frameSize; i++) {
      const s = start + i;
      re[i] = s >= 0 && s < samples.length ? samples[s]! * window[i]! : 0;
      im[i] = 0;
    }
    fft(re, im);
    let total = 0;
    let lo = 0;
    let mid = 0;
    let hi = 0;
    const e = [0, 0, 0];
    for (let k = 1; k <= half; k++) {
      const p = re[k]! * re[k]! + im[k]! * im[k]!;
      e[k < lowBin ? 0 : k < highBin ? 1 : 2]! += p;
      const mag = Math.log1p(100 * Math.sqrt(p));
      cur[k] = mag;
      const d = mag - prev[k]!;
      if (d > 0 && f > 0) {
        total += d;
        if (k < lowBin) lo += d;
        else if (k < highBin) mid += d;
        else hi += d;
      }
    }
    const eTotal = e[0]! + e[1]! + e[2]! || 1;
    for (let b = 0; b < 3; b++) energyShare[b]![f] = e[b]! / eTotal;
    flux[f] = total;
    bands[0][f] = lo;
    bands[1][f] = mid;
    bands[2][f] = hi;
    const t = prev;
    prev = cur;
    cur = t;
  }
  onProgress?.(1);
  return { flux, bands, energyShare, hop, frameSize, sampleRate, frameRate: sampleRate / hop };
}

/** Sliding median, window of 2w+1 samples. O(n·w), fine for envelopes. */
export function slidingMedian(x: Float64Array, w: number): Float64Array {
  const out = new Float64Array(x.length);
  const buf: number[] = [];
  for (let i = 0; i < x.length; i++) {
    buf.length = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(x.length - 1, i + w); j++) buf.push(x[j]!);
    buf.sort((a, b) => a - b);
    out[i] = buf[buf.length >> 1]!;
  }
  return out;
}
