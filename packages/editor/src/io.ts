import {
  analyzeInWorker,
  analyzeRecording,
  bufferToMono,
  compileChart,
  createChart,
  decodeAudio,
  describeRecording,
  matchRecording,
  normalizeChart,
  parseChart,
  serializeChart,
  type AnalysisProgress,
  type AnalysisResult,
  type Chart,
  type ChartChange,
  type CompiledChart,
  type CompiledCue,
  type Marker,
  type RecordingMatch,
  type RecordingRef,
} from "@skeleton-crew/engine";
import type { EditorPlugin } from "./plugin.ts";

/** A decoded recording, ready to play and analyse. */
export interface Track {
  recording: RecordingRef;
  buffer: AudioBuffer;
  mono: Float32Array;
}

/** Decode audio bytes and describe the recording, so a chart can name the exact file it was made for. */
export async function openTrack(ctx: BaseAudioContext, name: string, bytes: ArrayBuffer): Promise<Track> {
  const buffer = await decodeAudio(ctx, bytes.slice(0));
  const recording = await describeRecording(name, bytes, buffer.duration, undefined, { sampleRate: buffer.sampleRate, frames: buffer.length });
  return { recording, buffer, mono: bufferToMono(buffer) };
}

/**
 * Find beats and onsets in a worker made by `worker` (Vite needs the app to build
 * it from its own URL), or on the main thread when there is none or it fails.
 */
export async function analyzeTrack(
  track: Track,
  options: { worker?: () => Worker; onProgress?: (p: AnalysisProgress) => void } = {},
): Promise<AnalysisResult> {
  let w: Worker | null = null;
  try {
    if (!options.worker) throw new Error("no worker");
    w = options.worker();
    const failed = new Promise<never>((_, reject) => w!.addEventListener("error", () => reject(new Error("worker failed"))));
    return await Promise.race([analyzeInWorker(w, track.mono, track.buffer.sampleRate, { onProgress: options.onProgress }), failed]);
  } catch {
    return analyzeRecording(track.mono, track.buffer.sampleRate, { onProgress: options.onProgress });
  } finally {
    w?.terminate();
  }
}

/** An empty chart on a recording, carrying the analysis markers for the creator to correct. */
export function newChart(recording: RecordingRef, markers: { beats: Marker[]; onsets: Marker[] }, title?: string): Chart {
  return createChart(recording, { ...(title ? { title } : {}), beats: markers.beats, onsets: markers.onsets, cues: [] });
}

/** Compile a chart with the plugin's cue kinds. */
export function compileFor(plugin: EditorPlugin, chart: Chart): CompiledChart {
  return compileChart(chart, { kinds: plugin.kinds });
}

/** The chart as JSON with a file name from its recording, or the errors that stop it being exported. */
export function exportChart(plugin: EditorPlugin, chart: Chart): { ok: boolean; text: string; fileName: string; errors: string[] } {
  const compiled = compileFor(plugin, chart);
  const errors = compiled.issues.filter((i) => i.severity === "error").map((i) => (i.cueId ? `${i.cueId}: ${i.message}` : i.message));
  const fileName = `${chart.recording.name.replace(/\.[^.]+$/, "")}.chart.json`;
  return { ok: compiled.ok, text: compiled.ok ? serializeChart(chart) : "", fileName, errors };
}

/** Read chart JSON, repairing what it can, and check it was made for `recording`. Throws when it is not a chart. */
export function importChart(text: string, recording: RecordingRef): { chart: Chart; changes: ChartChange[]; match: RecordingMatch } {
  const { chart, changes } = normalizeChart(JSON.parse(text));
  const parsed = parseChart(JSON.stringify(chart));
  return { chart: parsed, changes, match: matchRecording(parsed.recording, recording) };
}

const PITCH = { beat: 1600, low: 500, mid: 900, high: 2400 } as const;

/**
 * Unjudged click cues, one per marker, so a creator can hear the beats and onsets.
 * Pitch tells them apart: beats are high, onsets follow their band. Add them to a
 * compiled chart's cues and play kind "audition" with `data.frequency`.
 */
export function auditionCues(markers: readonly Marker[]): CompiledCue[] {
  return [...markers]
    .sort((a, b) => a.time - b.time)
    .map((m) => ({
      id: `audition-${m.id}`,
      kind: "audition",
      track: "audition",
      start: m.time,
      end: m.time,
      instant: true,
      judged: false,
      beat: NaN,
      data: { frequency: m.kind === "beat" ? PITCH.beat : PITCH[m.band ?? "mid"] },
    }));
}

/** Fetch and open a recording from a URL. */
export async function fetchTrack(ctx: BaseAudioContext, url: string | URL, name: string): Promise<Track> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${String(url)} returned ${res.status}`);
  return openTrack(ctx, name, await res.arrayBuffer());
}

/** The first track whose recording matches the chart's, else `fallback`. */
export function trackFor(chart: Chart, tracks: readonly (Track | null)[], fallback: Track | null): Track | null {
  return tracks.find((t) => t && matchRecording(chart.recording, t.recording).ok) ?? fallback;
}
