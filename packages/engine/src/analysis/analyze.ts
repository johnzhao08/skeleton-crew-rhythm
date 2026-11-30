import { trackBeats, type BeatTrackOptions, type TempoCurve } from "./beats.ts";
import { nearestMarker, type Marker } from "./markers.ts";
import { detectOnsets, type OnsetOptions } from "./onsets.ts";
import { spectralFlux, type SpectralFluxOptions } from "./spectral.ts";

export interface AnalysisOptions {
  spectral?: SpectralFluxOptions;
  onsets?: OnsetOptions;
  beats?: BeatTrackOptions;
  /** Snap each beat onto an onset this close (seconds) for ms accuracy. 0 disables. */
  beatSnap?: number;
  /** Called as analysis advances; exceptions it throws propagate to the caller. */
  onProgress?: (progress: AnalysisProgress) => void;
  /** Expected tempo (BPM); see BeatTrackOptions.tempoHint. Overrides beats.tempoHint. */
  tempoHint?: number;
  /**
   * After a steady segment's grid is aligned, move each of its beats to the nearest onset
   * within this radius (seconds). Default 0: steady beats stay on the grid.
   */
  beatSnapSteady?: number;
}

export interface AnalysisProgress {
  stage: "spectral" | "onsets" | "beats" | "done";
  /** Overall progress in [0, 1], never decreasing; the last call is { stage: "done", fraction: 1 }. */
  fraction: number;
}

/** Share of the overall progress at which each stage starts, from measured run times. */
const STAGE_START = { spectral: 0, onsets: 0.75, beats: 0.85, done: 1 } as const;

export interface AnalysisResult {
  sampleRate: number;
  duration: number;
  onsets: Marker[];
  beats: Marker[];
  tempo: TempoCurve;
  /** Onset envelope for drawing, one value per frame, normalised to [0, 1]. */
  envelope: Float32Array;
  envelopeRate: number;
}

/** Mix an AudioBuffer-like set of channels down to mono. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]!;
  const n = channels[0]?.length ?? 0;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i]! += ch[i]! / channels.length;
  return out;
}

/**
 * Offline analysis of a recording. The output is a set of suggestions: the
 * creator still decides which onsets and beats drive the experience.
 */
export function analyzeRecording(
  samples: Float32Array,
  sampleRate: number,
  options: AnalysisOptions = {},
): AnalysisResult {
  const report = options.onProgress;
  const sf = spectralFlux(
    samples,
    sampleRate,
    options.spectral,
    report && ((f) => report({ stage: "spectral", fraction: f * STAGE_START.onsets })),
  );
  report?.({ stage: "onsets", fraction: STAGE_START.onsets });
  const onsets = detectOnsets(samples, sf, options.onsets);
  report?.({ stage: "beats", fraction: STAGE_START.beats });
  const duration = samples.length / sampleRate;
  const snap = options.beatSnap ?? 0.035;
  // beatSnap is the phase radius for steady segments; the recording length is not overridable.
  const { beats, tempo } = trackBeats(sf, {
    onsets: onsets.map((o) => o.time),
    ...options.beats,
    ...(options.tempoHint !== undefined ? { tempoHint: options.tempoHint } : {}),
    phaseRadius: snap,
    steadySnapRadius: options.beatSnapSteady ?? 0,
    duration,
  });
  // Steady segments are already aligned to the onsets; only free beats are snapped one by one.
  const steady = tempo.segments.filter((s) => s.steady);
  const inSteady = (t: number) => steady.some((s) => t >= s.start - 1e-6 && t <= s.end + 1e-6);
  const snapped =
    snap > 0
      ? beats.map((b) => {
          if (inSteady(b.time)) return b;
          const o = nearestMarker(onsets, b.time, snap);
          return o ? { ...b, time: o.time } : b;
        })
      : beats;
  // Snapping must keep beats strictly increasing and inside [0, duration).
  const clean: Marker[] = [];
  for (const b of snapped) {
    if (b.time < 0 || b.time >= duration) continue;
    if (!clean.length || b.time > clean[clean.length - 1]!.time) clean.push(b);
  }
  // Snapped beats may move past the edges of their free segment.
  const segments = tempo.segments.map((s, i) => {
    if (s.steady) return s;
    const lo = i > 0 ? tempo.segments[i - 1]!.end : -Infinity;
    const hi = i + 1 < tempo.segments.length ? tempo.segments[i + 1]!.start : Infinity;
    const times = clean.filter((b) => b.time > lo && b.time < hi && !inSteady(b.time)).map((b) => b.time);
    return times.length ? { ...s, start: times[0]!, end: times[times.length - 1]! } : s;
  });

  let max = 1e-9;
  for (const v of sf.flux) if (v > max) max = v;
  const result: AnalysisResult = {
    sampleRate,
    duration,
    onsets,
    beats: clean,
    tempo: { ...tempo, segments },
    envelope: Float32Array.from(sf.flux, (v) => v / max),
    envelopeRate: sf.frameRate,
  };
  report?.({ stage: "done", fraction: STAGE_START.done });
  return result;
}
