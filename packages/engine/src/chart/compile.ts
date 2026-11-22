import { BeatGrid } from "../tempo/beatGrid.ts";
import { CHART_FORMAT, CHART_VERSION, type Anchor, type Chart, type CompiledCue, type Cue, type Issue } from "./types.ts";

export interface CompiledChart {
  chart: Chart;
  grid: BeatGrid | null;
  /** Sorted by start, then id. */
  cues: CompiledCue[];
  byId: Map<string, CompiledCue>;
  issues: Issue[];
  ok: boolean;
}

export class ChartError extends Error {
  constructor(readonly issues: Issue[]) {
    super(`Chart is invalid:\n${issues.filter((i) => i.severity === "error").map((i) => `- ${i.message}`).join("\n")}`);
  }
}

/**
 * Resolve every cue to absolute song time and validate the chart. Never throws;
 * check `ok`. Use `compileChartOrThrow` before playback.
 */
export function compileChart(chart: Chart): CompiledChart {
  const issues: Issue[] = [];
  const err = (code: string, message: string, extra: Partial<Issue> = {}) =>
    issues.push({ severity: "error", code, message, ...extra });
  const warn = (code: string, message: string, extra: Partial<Issue> = {}) =>
    issues.push({ severity: "warning", code, message, ...extra });

  if (chart.format !== CHART_FORMAT) err("format", `Unknown chart format "${String(chart.format)}"`);
  if (chart.version !== CHART_VERSION) err("version", `Unsupported chart version ${String(chart.version)}`);
  const duration = chart.recording?.duration;
  if (!chart.recording || !(duration! > 0)) err("recording", "Chart has no recording reference with a duration");
  else if (!chart.recording.sha256) warn("recording-hash", "Recording reference has no hash; mismatched audio cannot be detected");

  // Markers
  const markers = new Map<string, { kind: string; time: number }>();
  for (const m of [...(chart.beats ?? []), ...(chart.onsets ?? [])]) {
    if (markers.has(m.id)) err("duplicate-id", `Duplicate marker id ${m.id}`, { markerId: m.id });
    markers.set(m.id, m);
    if (!Number.isFinite(m.time)) err("marker-time", `Marker ${m.id} has no valid time`, { markerId: m.id });
    else if (duration && (m.time < 0 || m.time > duration)) warn("marker-range", `Marker ${m.id} at ${m.time.toFixed(3)} s is outside the recording`, { markerId: m.id });
  }
  for (const m of chart.beats ?? []) if (m.kind !== "beat") err("marker-kind", `Marker ${m.id} is in beats but has kind ${m.kind}`, { markerId: m.id });
  for (const m of chart.onsets ?? []) if (m.kind !== "onset") err("marker-kind", `Marker ${m.id} is in onsets but has kind ${m.kind}`, { markerId: m.id });

  let grid: BeatGrid | null = null;
  const beatTimes = [...(chart.beats ?? [])].map((b) => b.time).sort((a, b) => a - b);
  if (beatTimes.length >= 2) {
    try {
      grid = new BeatGrid(beatTimes);
    } catch {
      err("beat-order", "Two beat markers share the same time");
    }
  }

  // Cues
  const cueById = new Map<string, Cue>();
  for (const c of chart.cues ?? []) {
    if (cueById.has(c.id) || markers.has(c.id)) err("duplicate-id", `Duplicate id ${c.id}`, { cueId: c.id });
    cueById.set(c.id, c);
  }

  const resolved = new Map<string, { start: number; end: number } | null>();
  const visiting = new Set<string>();

  const anchorTime = (a: Anchor, from: Cue): number | null => {
    switch (a.type) {
      case "time":
        if (!Number.isFinite(a.time)) {
          err("anchor", `Cue ${from.id} has an invalid time`, { cueId: from.id });
          return null;
        }
        return a.time;
      case "onset":
      case "beat": {
        const m = markers.get(a.markerId);
        if (!m) {
          err("missing-marker", `Cue ${from.id} snaps to missing ${a.type} marker ${a.markerId}`, { cueId: from.id, markerId: a.markerId });
          return null;
        }
        if (m.kind !== a.type) {
          err("marker-kind", `Cue ${from.id} expects a ${a.type} marker but ${a.markerId} is a ${m.kind}`, { cueId: from.id });
          return null;
        }
        return m.time;
      }
      case "cue": {
        const r = resolve(a.cueId, from.id);
        if (!r) return null;
        return a.edge === "end" ? r.end : r.start;
      }
    }
  };

  const shiftBeats = (t: number, beats: number, cue: Cue): number | null => {
    if (!beats) return t;
    if (!grid) {
      err("no-grid", `Cue ${cue.id} uses beat offsets but the chart has fewer than two beat markers`, { cueId: cue.id });
      return null;
    }
    const out = grid.shift(t, beats);
    if (!grid.covers(t) || !grid.covers(out)) warn("grid-extrapolated", `Cue ${cue.id} uses beats outside the marked beat range; tempo is extrapolated`, { cueId: cue.id });
    return out;
  };

  function resolve(id: string, from?: string): { start: number; end: number } | null {
    if (resolved.has(id)) return resolved.get(id)!;
    const cue = cueById.get(id);
    if (!cue) {
      err("missing-cue", `Cue ${from} is relative to missing cue ${id}`, { cueId: from });
      return null;
    }
    if (visiting.has(id)) {
      err("cycle", `Cue ${id} depends on itself through relative anchors`, { cueId: id });
      return null;
    }
    visiting.add(id);
    let start = anchorTime(cue.at, cue);
    if (start !== null) start = shiftBeats(start, cue.offsetBeats ?? 0, cue);
    if (start !== null) start += cue.offsetSeconds ?? 0;
    let end = start;
    if (start !== null && cue.length) {
      const len = cue.length;
      if ("beats" in len) end = shiftBeats(start, len.beats, cue);
      else if ("seconds" in len) end = start + len.seconds;
      else end = anchorTime(len.until, cue);
      if (end !== null && end < start) {
        err("negative-length", `Cue ${cue.id} ends before it starts`, { cueId: cue.id });
        end = null;
      }
    }
    visiting.delete(id);
    const r = start !== null && end !== null ? { start, end } : null;
    resolved.set(id, r);
    return r;
  }

  const cues: CompiledCue[] = [];
  for (const c of chart.cues ?? []) {
    const r = resolve(c.id);
    if (!r) continue;
    if (duration && (r.start < 0 || r.start > duration)) err("cue-range", `Cue ${c.id} starts at ${r.start.toFixed(3)} s, outside the recording`, { cueId: c.id });
    else if (duration && r.end > duration) warn("cue-range", `Cue ${c.id} ends after the recording`, { cueId: c.id });
    cues.push({
      id: c.id,
      kind: c.kind,
      track: c.track ?? c.kind,
      start: r.start,
      end: r.end,
      instant: r.end === r.start,
      judged: c.judged ?? false,
      beat: grid ? grid.beatAt(r.start) : NaN,
      data: c.data ?? {},
    });
  }
  cues.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));

  // Judged cues too close together cannot be told apart by a single key.
  const judged = cues.filter((c) => c.judged);
  for (let i = 1; i < judged.length; i++) {
    if (judged[i]!.start - judged[i - 1]!.start < 0.1) {
      warn("judged-crowded", `Judged cues ${judged[i - 1]!.id} and ${judged[i]!.id} are less than 100 ms apart`, { cueId: judged[i]!.id });
    }
  }

  return {
    chart,
    grid,
    cues,
    byId: new Map(cues.map((c) => [c.id, c])),
    issues,
    ok: !issues.some((i) => i.severity === "error"),
  };
}

export function compileChartOrThrow(chart: Chart): CompiledChart {
  const compiled = compileChart(chart);
  if (!compiled.ok) throw new ChartError(compiled.issues);
  return compiled;
}
