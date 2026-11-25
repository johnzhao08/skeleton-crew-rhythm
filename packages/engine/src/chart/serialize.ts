import { CHART_FORMAT, CHART_VERSION, type Chart, type RecordingRef } from "./types.ts";

export function createChart(recording: RecordingRef, init: Partial<Omit<Chart, "format" | "version" | "recording">> = {}): Chart {
  return {
    format: CHART_FORMAT,
    version: CHART_VERSION,
    recording,
    beats: [],
    onsets: [],
    cues: [],
    ...init,
  };
}

/** Stable JSON: rounded to microseconds, markers sorted by time. */
export function serializeChart(chart: Chart): string {
  const round = (x: number) => Math.round(x * 1e6) / 1e6;
  const sortM = <T extends { time: number; id: string }>(ms: T[]) =>
    [...ms].sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((m) => ({ ...m, time: round(m.time) }));
  const out: Chart = {
    format: chart.format,
    version: chart.version,
    ...(chart.title ? { title: chart.title } : {}),
    recording: chart.recording,
    beats: sortM(chart.beats),
    onsets: sortM(chart.onsets),
    cues: chart.cues,
  };
  return JSON.stringify(out, null, 2) + "\n";
}

export function parseChart(json: string): Chart {
  const data = JSON.parse(json) as Partial<Chart> | null;
  if (data?.format !== CHART_FORMAT) throw new Error("Not a skeleton-crew chart file");
  if (data.version !== CHART_VERSION) throw new Error(`Unsupported chart version ${String(data.version)}`);
  const rec: unknown = data.recording;
  if (typeof rec !== "object" || rec === null || Array.isArray(rec)) throw new Error("Chart has no recording reference");
  // Per-item problems are left to compileChart, which reports them as issues.
  for (const key of ["beats", "onsets", "cues"] as const) {
    if (key in data && !Array.isArray(data[key])) throw new Error(`Chart ${key} must be an array`);
  }
  return {
    format: CHART_FORMAT,
    version: CHART_VERSION,
    ...(data.title ? { title: data.title } : {}),
    recording: data.recording as RecordingRef,
    beats: data.beats ?? [],
    onsets: data.onsets ?? [],
    cues: data.cues ?? [],
  };
}

/** SHA-256 hex of file bytes (WebCrypto; works in browsers and Node 20+). */
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", view as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function describeRecording(name: string, bytes: ArrayBuffer | Uint8Array, duration: number, src?: string): Promise<RecordingRef> {
  return {
    name,
    sha256: await sha256Hex(bytes),
    byteLength: bytes.byteLength,
    duration: Math.round(duration * 1e6) / 1e6,
    ...(src ? { src } : {}),
  };
}

export type RecordingMatch = { ok: true } | { ok: false; reason: string };

/** Check that loaded audio is the recording a chart was made for. */
export function matchRecording(expected: RecordingRef, actual: RecordingRef): RecordingMatch {
  if (expected.sha256 && actual.sha256 && expected.sha256 !== actual.sha256) {
    return { ok: false, reason: `Audio file differs from the chart's recording (${expected.name})` };
  }
  if (Math.abs(expected.duration - actual.duration) > 0.05) {
    return { ok: false, reason: `Duration ${actual.duration.toFixed(2)} s does not match chart's ${expected.duration.toFixed(2)} s` };
  }
  return { ok: true };
}
