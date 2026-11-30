import type { Marker } from "../analysis/markers.ts";
import type { Target } from "../input/judge.ts";
import { BarMap } from "../tempo/barMap.ts";
import { BeatGrid } from "../tempo/beatGrid.ts";
import { checkCueKind, type CueKindRegistry } from "./kinds.ts";
import { CHART_FORMAT, CHART_VERSION, type Anchor, type Chart, type CompiledCue, type Cue, type Issue } from "./types.ts";

export interface CompiledChart {
  chart: Chart;
  grid: BeatGrid | null;
  /** Null without a beat grid or without valid meter marks. */
  bars: BarMap | null;
  /** Sorted by start, then id. */
  cues: CompiledCue[];
  byId: Map<string, CompiledCue>;
  issues: Issue[];
  ok: boolean;
}

export interface CompileOptions {
  /** App-registered cue kinds; when given, each cue is checked against its kind. */
  kinds?: CueKindRegistry;
  /** With `kinds`, an unknown kind is an error and the cue is excluded instead of a warning. */
  strictKinds?: boolean;
}

export class ChartError extends Error {
  constructor(readonly issues: Issue[]) {
    super(`Chart is invalid:\n${issues.filter((i) => i.severity === "error").map((i) => `- ${i.message}`).join("\n")}`);
  }
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isName = (x: unknown): x is string => typeof x === "string" && x !== "";
const asList = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const ORIGINS: readonly unknown[] = ["detected", "manual", "adjusted"];
const MARKER_KINDS: readonly unknown[] = ["onset", "beat"];

/** Describe an unchecked value for a message without coercing it. */
function describe(x: unknown): string {
  if (typeof x === "string") return JSON.stringify(x);
  if (typeof x === "number") return `${x}`;
  if (x === null) return "null";
  if (Array.isArray(x)) return "an array";
  return `a value of type ${typeof x}`;
}

/** Shape check only; a time anchor's value is checked on resolve so it keeps the "anchor" code. */
function isAnchor(a: unknown): boolean {
  if (!isObject(a)) return false;
  switch (a.type) {
    case "time":
      return true;
    case "onset":
    case "beat":
      return typeof a.markerId === "string";
    case "cue":
      return typeof a.cueId === "string" && (a.edge === undefined || a.edge === "start" || a.edge === "end");
    case "bar":
      return Number.isInteger(a.bar) && (a.beat === undefined || (typeof a.beat === "number" && Number.isFinite(a.beat) && a.beat >= 1));
    default:
      return false;
  }
}

/** Why a cue read from JSON cannot be compiled, or null if its shape is valid. */
function cueProblem(c: unknown): { code: "invalid-cue" | "invalid-number" | "invalid-hold"; reason: string } | null {
  const invalid = (reason: string) => ({ code: "invalid-cue" as const, reason });
  if (!isObject(c)) return invalid("is not an object");
  if (!isName(c.id)) return invalid("has no id");
  if (!isName(c.kind)) return invalid("has no kind");
  if (!isAnchor(c.at)) return invalid("has an invalid at anchor");
  const len = c.length;
  if (len !== undefined) {
    if (!isObject(len)) return invalid("has a length that is not an object");
    if (["beats", "seconds", "until"].filter((k) => k in len).length !== 1) return invalid("needs exactly one of length.beats, length.seconds or length.until");
    if ("until" in len && !isAnchor(len.until)) return invalid("has an invalid length.until anchor");
  }
  if (c.track !== undefined && typeof c.track !== "string") return invalid("has a track that is not a string");
  if (c.judged !== undefined && typeof c.judged !== "boolean") return invalid("has a judged flag that is not a boolean");
  if (c.lane !== undefined && !isName(c.lane)) return invalid("has a lane that is not a non-empty string");
  if (c.data !== undefined && !isObject(c.data)) return invalid("has data that is not an object");
  if (c.hold !== undefined && typeof c.hold !== "boolean") return invalid("has a hold flag that is not a boolean");
  const numbers: Array<[string, boolean, unknown]> = [
    ["offsetBeats", c.offsetBeats !== undefined, c.offsetBeats],
    ["offsetSeconds", c.offsetSeconds !== undefined, c.offsetSeconds],
    ["length.beats", isObject(len) && "beats" in len, isObject(len) && len.beats],
    ["length.seconds", isObject(len) && "seconds" in len, isObject(len) && len.seconds],
  ];
  for (const [name, present, value] of numbers) {
    if (present && !Number.isFinite(value)) return { code: "invalid-number", reason: `has a ${name} that is not a finite number` };
  }
  if (c.hold === true && (c.judged !== true || len === undefined)) return { code: "invalid-hold", reason: "is a hold but is not judged or has no length" };
  return null;
}

/**
 * Resolve every cue to absolute song time and validate the chart. Never throws,
 * even for unchecked JSON; check `ok`. Use `compileChartOrThrow` before playback.
 */
export function compileChart(chart: Chart, options: CompileOptions = {}): CompiledChart {
  const issues: Issue[] = [];
  const err = (code: string, message: string, extra: Partial<Issue> = {}) =>
    issues.push({ severity: "error", code, message, ...extra });
  const warn = (code: string, message: string, extra: Partial<Issue> = {}) =>
    issues.push({ severity: "warning", code, message, ...extra });

  if (!isObject(chart)) {
    err("format", "Chart is not an object");
    return { chart, grid: null, bars: null, cues: [], byId: new Map(), issues, ok: false };
  }
  if (chart.format !== CHART_FORMAT) err("format", `Unknown chart format ${describe(chart.format)}`);
  if (chart.version !== CHART_VERSION) err("version", `Unsupported chart version ${describe(chart.version)}`);
  const recording: unknown = chart.recording;
  const rawDuration = isObject(recording) ? recording.duration : undefined;
  const duration = typeof rawDuration === "number" && Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
  if (!isObject(recording) || !duration) err("recording", "Chart has no recording reference with a finite positive duration");
  else if (!recording.sha256) warn("recording-hash", "Recording reference has no hash; mismatched audio cannot be detected");

  // Markers
  const validMarkers = (list: unknown, where: string): Marker[] =>
    asList(list).filter((m, i): m is Marker => {
      const id = isObject(m) && isName(m.id) ? m.id : undefined;
      const fail = (reason: string) => {
        err("invalid-marker", `Marker ${id ?? `at ${where}[${i}]`} ${reason}`, id === undefined ? {} : { markerId: id });
        return false;
      };
      if (!isObject(m) || id === undefined || !MARKER_KINDS.includes(m.kind) || !Number.isFinite(m.time)) return fail("needs a non-empty id, a kind of onset or beat and a finite time");
      if ("strength" in m && !Number.isFinite(m.strength)) return fail(`has a strength ${describe(m.strength)} that is not a finite number`);
      if ("origin" in m && !ORIGINS.includes(m.origin)) return fail(`has an origin ${describe(m.origin)} that is not detected, manual or adjusted`);
      return true;
    });
  const beatMarkers = validMarkers(chart.beats, "beats");
  const onsetMarkers = validMarkers(chart.onsets, "onsets");
  const markers = new Map<string, { kind: string; time: number }>();
  for (const m of [...beatMarkers, ...onsetMarkers]) {
    if (markers.has(m.id)) err("duplicate-id", `Duplicate marker id ${m.id}`, { markerId: m.id });
    markers.set(m.id, m);
    if (duration && (m.time < 0 || m.time > duration)) warn("marker-range", `Marker ${m.id} at ${m.time.toFixed(3)} s is outside the recording`, { markerId: m.id });
  }
  for (const m of beatMarkers) if (m.kind !== "beat") err("marker-kind", `Marker ${m.id} is in beats but has kind ${m.kind}`, { markerId: m.id });
  for (const m of onsetMarkers) if (m.kind !== "onset") err("marker-kind", `Marker ${m.id} is in onsets but has kind ${m.kind}`, { markerId: m.id });

  let grid: BeatGrid | null = null;
  const beatTimes = beatMarkers.map((b) => b.time).sort((a, b) => a - b);
  if (beatTimes.length >= 2) {
    try {
      grid = new BeatGrid(beatTimes);
    } catch {
      err("beat-order", "Two beat markers share the same time");
    }
  }

  // Meter
  const meterMarks: Array<{ markerId: string; time: number; beatsPerBar: number }> = [];
  const seenMeter = new Set<string>();
  if (chart.meter !== undefined && !Array.isArray(chart.meter)) err("invalid-meter", "Chart meter is not an array");
  for (const [i, e] of asList(chart.meter).entries()) {
    const id = isObject(e) && typeof e.markerId === "string" ? e.markerId : undefined;
    const fail = (reason: string) => err("invalid-meter", `Meter entry ${id ?? `at meter[${i}]`} ${reason}`, id === undefined ? {} : { markerId: id });
    if (!isObject(e) || id === undefined) {
      fail("needs a markerId");
      continue;
    }
    // The first entry on a marker claims it, even if it turns out invalid.
    if (seenMeter.has(id)) {
      fail("is on the same marker as an earlier entry");
      continue;
    }
    seenMeter.add(id);
    const m = markers.get(id);
    if (!m || m.kind !== "beat") {
      fail("does not name a beat marker");
      continue;
    }
    const bpb = e.beatsPerBar;
    if (typeof bpb !== "number" || !Number.isInteger(bpb) || bpb < 1 || bpb > 32) {
      fail(`has beatsPerBar ${describe(bpb)}, which is not an integer from 1 to 32`);
      continue;
    }
    meterMarks.push({ markerId: id, time: m.time, beatsPerBar: bpb });
  }
  const bars = grid && meterMarks.length ? new BarMap(grid, meterMarks.map((x) => ({ beat: Math.round(grid!.beatAt(x.time)), beatsPerBar: x.beatsPerBar }))) : null;

  // Cues
  const validCues: Cue[] = [];
  const rejected = new Set<string>();
  for (const [i, c] of asList(chart.cues).entries()) {
    const problem = cueProblem(c);
    if (!problem) {
      validCues.push(c as Cue);
      continue;
    }
    const id = isObject(c) && typeof c.id === "string" ? c.id : undefined;
    err(problem.code, `Cue ${id ?? `at cues[${i}]`} ${problem.reason}`, id === undefined ? {} : { cueId: id });
    if (id !== undefined) rejected.add(id);
  }
  const cueById = new Map<string, Cue>();
  for (const c of validCues) {
    if (cueById.has(c.id) || markers.has(c.id)) err("duplicate-id", `Duplicate id ${c.id}`, { cueId: c.id });
    cueById.set(c.id, c);
  }

  // Kind checks. Excluded cues are marked failed below so dependents report the dependency.
  const kindData = new Map<Cue, Record<string, unknown>>();
  const excluded = new Set<string>();
  if (options.kinds) {
    for (const c of validCues) {
      const def = options.kinds.get(c.kind);
      if (!def) {
        const message = `Cue ${c.id} has unknown kind ${JSON.stringify(c.kind)}`;
        if (options.strictKinds) {
          err("unknown-kind", message, { cueId: c.id });
          excluded.add(c.id);
        } else warn("unknown-kind", message, { cueId: c.id });
        continue;
      }
      // A broken app definition (throwing getters, odd shapes) must never escape compileChart.
      let checked: ReturnType<typeof checkCueKind>;
      try {
        checked = checkCueKind(def, c);
      } catch {
        checked = { data: {}, problems: ["failed its kind check (the kind definition threw)"] };
      }
      const { data, problems } = checked;
      for (const p of problems) err("invalid-data", `Cue ${c.id} ${p}`, { cueId: c.id });
      if (problems.length) excluded.add(c.id);
      else kindData.set(c, data);
    }
  }

  const resolved = new Map<string, { start: number; end: number } | null>();
  // Rejected cues count as failed, so cues relative to them report the dependency.
  for (const id of rejected) if (!cueById.has(id)) resolved.set(id, null);
  for (const id of excluded) resolved.set(id, null);
  const visiting = new Set<string>();

  type Span = { start: number; end: number } | null;

  /** Yields the id of a cue it depends on and receives that cue's resolved span. */
  function* anchorTime(a: Anchor, from: Cue): Generator<string, number | null, Span> {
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
        if (!cueById.has(a.cueId) && !resolved.has(a.cueId)) {
          err("missing-cue", `Cue ${from.id} is relative to missing cue ${a.cueId}`, { cueId: from.id });
          return null;
        }
        // A cycle is reported once by resolve; other failures name the cue they came from.
        const cyclic = visiting.has(a.cueId);
        const r = yield a.cueId;
        if (!r) {
          if (!cyclic) err("unresolved-dependency", `Cue ${from.id} is relative to cue ${a.cueId}, which could not be resolved`, { cueId: from.id });
          return null;
        }
        return a.edge === "end" ? r.end : r.start;
      }
      case "bar":
        if (!bars) {
          err("no-meter", `Cue ${from.id} uses a bar anchor but the chart has no valid meter and beat grid`, { cueId: from.id });
          return null;
        }
        return bars.timeAt(a.bar, a.beat ?? 1);
    }
  }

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

  function* resolveCue(cue: Cue): Generator<string, Span, Span> {
    let start = yield* anchorTime(cue.at, cue);
    if (start !== null) start = shiftBeats(start, cue.offsetBeats ?? 0, cue);
    if (start !== null) start += cue.offsetSeconds ?? 0;
    let end = start;
    if (start !== null && cue.length) {
      const len = cue.length;
      if ("beats" in len) end = shiftBeats(start, len.beats, cue);
      else if ("seconds" in len) end = start + len.seconds;
      else end = yield* anchorTime(len.until, cue);
      if (end !== null && end < start) {
        err("negative-length", `Cue ${cue.id} ends before it starts`, { cueId: cue.id });
        end = null;
      }
    }
    return start !== null && end !== null ? { start, end } : null;
  }

  // Iterative so long chains of relative cues cannot overflow the call stack.
  function resolve(rootId: string): Span {
    const stack: Array<{ id: string; steps: Generator<string, Span, Span> }> = [];
    // Returns the span when it is already known; otherwise starts resolving the cue.
    const enter = (id: string): { known: Span } | null => {
      if (resolved.has(id)) return { known: resolved.get(id)! };
      if (visiting.has(id)) {
        err("cycle", `Cue ${id} depends on itself through relative anchors`, { cueId: id });
        return { known: null };
      }
      visiting.add(id);
      stack.push({ id, steps: resolveCue(cueById.get(id)!) });
      return null;
    };
    let value: Span = enter(rootId)?.known ?? null;
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const step = top.steps.next(value);
      if (step.done) {
        stack.pop();
        visiting.delete(top.id);
        resolved.set(top.id, step.value);
        value = step.value;
      } else {
        value = enter(step.value)?.known ?? null;
      }
    }
    return value;
  }

  const cues: CompiledCue[] = [];
  for (const c of validCues) {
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
      data: kindData.get(c) ?? c.data ?? {},
      ...(c.lane === undefined ? {} : { lane: c.lane }),
      ...(bars ? { bar: barOf(bars, r.start) } : {}),
      ...(c.hold === true ? { hold: true } : {}),
    });
  }
  cues.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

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
    bars,
    cues,
    byId: new Map(cues.map((c) => [c.id, c])),
    issues,
    ok: !issues.some((i) => i.severity === "error"),
  };
}

function barOf(bars: BarMap, t: number): { bar: number; beat: number } {
  const p = bars.position(t);
  return { bar: p.bar, beat: p.beat };
}

/** One judgement target per judged cue, at the cue start and in the cue's lane, in the given order. Holds release at the cue end. */
export function targetsFromCues(cues: readonly CompiledCue[]): Target[] {
  return cues
    .filter((c) => c.judged)
    .map((c) => ({
      id: c.id,
      time: c.start,
      ...(c.lane === undefined ? {} : { lane: c.lane }),
      ...(c.hold === true ? { release: c.end } : {}),
    }));
}

export function compileChartOrThrow(chart: Chart, options: CompileOptions = {}): CompiledChart {
  const compiled = compileChart(chart, options);
  if (!compiled.ok) throw new ChartError(compiled.issues);
  return compiled;
}
