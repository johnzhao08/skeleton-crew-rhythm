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
}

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
  const sf = spectralFlux(samples, sampleRate, options.spectral);
  const onsets = detectOnsets(samples, sf, options.onsets);
  const { beats, tempo } = trackBeats(sf, options.beats);
  const snap = options.beatSnap ?? 0.035;
  const snapped =
    snap > 0
      ? beats.map((b) => {
          const o = nearestMarker(onsets, b.time, snap);
          return o ? { ...b, time: o.time } : b;
        })
      : beats;
  // Snapping must keep beats strictly increasing.
  const clean: Marker[] = [];
  for (const b of snapped) if (!clean.length || b.time > clean[clean.length - 1]!.time) clean.push(b);

  const max = Math.max(...sf.flux, 1e-9);
  return {
    sampleRate,
    duration: samples.length / sampleRate,
    onsets,
    beats: clean,
    tempo,
    envelope: Float32Array.from(sf.flux, (v) => v / max),
    envelopeRate: sf.frameRate,
  };
}
