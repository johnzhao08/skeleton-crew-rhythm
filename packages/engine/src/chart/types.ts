import type { Marker } from "../analysis/markers.ts";

export const CHART_FORMAT = "skeleton-crew.chart";
export const CHART_VERSION = 1;

/** Identifies the exact recording a chart was authored against. */
export interface RecordingRef {
  /** Display name, usually the file name. */
  name: string;
  /** SHA-256 of the file bytes, hex. */
  sha256: string;
  byteLength: number;
  /** Decoded duration in seconds. */
  duration: number;
  /** Optional URL or relative path the app can load the file from. */
  src?: string;
  /** Decoded sample rate in Hz. */
  sampleRate?: number;
  /** Decoded sample frames per channel. */
  frames?: number;
}

/**
 * Where a cue sits in the recording.
 * - time: an exact song time in seconds.
 * - onset / beat: snapped to a marker; moving the marker moves the cue.
 * - cue: relative to another cue's start or end (e.g. a warning before an impact).
 * - bar: a beat (1-based, fractional allowed, default 1) in a bar of the chart's meter.
 */
export type Anchor =
  | { type: "time"; time: number }
  | { type: "onset"; markerId: string }
  | { type: "beat"; markerId: string }
  | { type: "cue"; cueId: string; edge?: "start" | "end" }
  | { type: "bar"; bar: number; beat?: number };

export type CueLength = { beats: number } | { seconds: number } | { until: Anchor };

export interface Cue {
  id: string;
  /** App-defined kind: "slam", "warning", "fade", "caption", ... */
  kind: string;
  /** Lane or track for grouping and overlap checks. */
  track?: string;
  at: Anchor;
  /** Shift from the anchor in beats on the local tempo (negative = earlier). */
  offsetBeats?: number;
  /** Additional shift in seconds, applied after offsetBeats. */
  offsetSeconds?: number;
  /** Omit for an instantaneous cue. */
  length?: CueLength;
  /** Is this a target the player must hit? Judgement uses its start time. */
  judged?: boolean;
  /** App-defined input lane a judged cue must be hit from, e.g. "parry". Non-empty when present. */
  lane?: string;
  /** A hold: pressed at the start and released at the end. Needs `judged: true` and a `length`. */
  hold?: boolean;
  /** App-defined parameters. */
  data?: Record<string, unknown>;
}

/** The beat marker `markerId` is beat 1 of a bar; from there bars have `beatsPerBar` beats until the next mark. */
export interface MeterMark {
  markerId: string;
  beatsPerBar: number;
}

export interface Chart {
  format: typeof CHART_FORMAT;
  version: typeof CHART_VERSION;
  title?: string;
  recording: RecordingRef;
  beats: Marker[];
  onsets: Marker[];
  /** Bar lines and meter changes, set by the creator. */
  meter?: MeterMark[];
  cues: Cue[];
}

export interface CompiledCue {
  id: string;
  kind: string;
  track: string;
  start: number;
  end: number;
  /** end === start */
  instant: boolean;
  judged: boolean;
  /** Fractional beat index of start in the chart's grid. */
  beat: number;
  data: Record<string, unknown>;
  /** The cue's input lane; absent when the cue has none. */
  lane?: string;
  /** Bar position of start; absent when the chart has no bar map. */
  bar?: { bar: number; beat: number };
  /** True for a hold cue; absent otherwise. */
  hold?: boolean;
}

export interface Issue {
  severity: "error" | "warning";
  code: string;
  message: string;
  cueId?: string;
  markerId?: string;
}
