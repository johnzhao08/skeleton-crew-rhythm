import { CHART_FORMAT, CHART_VERSION, type Chart } from "./types.ts";

/** One repair made by normalizeChart, at a JSON-pointer-like path such as "/cues/3/offsetSeconds". */
export interface ChartChange {
  path: string;
  action: "coerced" | "defaulted" | "dropped" | "renamed";
  message: string;
}

type Loose = Record<string, unknown>;
const isObject = (x: unknown): x is Loose => typeof x === "object" && x !== null && !Array.isArray(x);
const isName = (x: unknown): x is string => typeof x === "string" && x !== "";
const ORIGINS: readonly unknown[] = ["detected", "manual", "adjusted"];
const MARKER_KINDS: readonly unknown[] = ["onset", "beat"];
const LENGTH_KEYS = ["beats", "seconds", "until"] as const;

/** A finite number, or a string holding one. Empty and blank strings are not numbers. */
function toNumber(x: unknown): number | undefined {
  if (typeof x === "number") return Number.isFinite(x) ? x : undefined;
  if (typeof x !== "string" || x.trim() === "") return undefined;
  const n = Number(x.trim());
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Repair an old or hand-written chart so compileChart sees well-formed markers and cues.
 * Every repair is listed in `changes`; nothing is fixed silently. Never throws and never
 * mutates the input. Problems it cannot repair safely (wrong format, missing markers) are
 * left for compileChart to report.
 */
export function normalizeChart(input: unknown): { chart: Chart; changes: ChartChange[] } {
  const changes: ChartChange[] = [];
  const note = (path: string, action: ChartChange["action"], message: string) => changes.push({ path, action, message });
  const src: Loose = isObject(input) ? input : {};
  const out: Loose = { ...src };

  if (!isName(src.format)) {
    out.format = CHART_FORMAT;
    note("/format", "defaulted", `Missing format set to ${CHART_FORMAT}`);
  }
  if (src.version === undefined) {
    out.version = CHART_VERSION;
    note("/version", "defaulted", `Missing version set to ${CHART_VERSION}`);
  }
  if (isObject(src.recording)) out.recording = { ...src.recording };
  else {
    out.recording = { name: "", sha256: "", byteLength: 0, duration: 0 };
    note("/recording", "defaulted", "Missing recording reference replaced with an empty one");
  }
  const list = (key: string): unknown[] => {
    const value = src[key];
    if (Array.isArray(value)) return Array.from(value);
    note(`/${key}`, "defaulted", `${key} is not an array; set to []`);
    return [];
  };
  const lists = { beats: list("beats"), onsets: list("onsets"), cues: list("cues") };

  // Generated ids avoid every id written anywhere in the input, so no hand-written id is ever renamed for them.
  const reserved = new Set<unknown>();
  for (const items of Object.values(lists)) for (const item of items) if (isObject(item)) reserved.add(item.id);
  const seen = new Set<string>();
  let next = 0;
  const uniqueId = (id: unknown, prefix: string, path: string): string => {
    if (isName(id) && !seen.has(id)) {
      seen.add(id);
      return id;
    }
    let fresh: string;
    do fresh = `${prefix}-fix-${next++}`;
    while (reserved.has(fresh));
    reserved.add(fresh);
    seen.add(fresh);
    note(`${path}/id`, "renamed", `${isName(id) ? `Duplicate id ${id}` : "Missing id"} renamed to ${fresh}`);
    return fresh;
  };
  const coerced = (path: string, from: unknown, to: unknown) => note(path, "coerced", `${show(from)} read as ${show(to)}`);

  for (const key of ["beats", "onsets"] as const) {
    const kind = key === "beats" ? "beat" : "onset";
    out[key] = lists[key].flatMap((m, i) => {
      const path = `/${key}/${i}`;
      const time = isObject(m) ? toNumber(m.time) : undefined;
      if (!isObject(m) || time === undefined) {
        note(path, "dropped", "Marker is not an object or has no finite time");
        return [];
      }
      const r: Loose = { ...m, id: uniqueId(m.id, kind[0]!, path) };
      if (!MARKER_KINDS.includes(m.kind)) {
        r.kind = kind;
        note(`${path}/kind`, "defaulted", `Marker kind set to ${kind}`);
      }
      if (typeof m.time === "string") coerced(`${path}/time`, m.time, (r.time = time));
      const strength = toNumber(m.strength);
      if (strength === undefined) {
        r.strength = 1;
        note(`${path}/strength`, "defaulted", "Missing or invalid strength set to 1");
      } else if (typeof m.strength === "string") coerced(`${path}/strength`, m.strength, (r.strength = strength));
      if (!ORIGINS.includes(m.origin)) coerced(`${path}/origin`, m.origin ?? null, (r.origin = "manual"));
      return [r];
    });
  }

  /** A copy of a well-formed anchor (coercing a numeric-string time), or null. */
  const fixAnchor = (a: unknown, path: string): Loose | null => {
    if (!isObject(a)) return null;
    switch (a.type) {
      case "time": {
        const time = toNumber(a.time);
        if (time === undefined) return null;
        if (typeof a.time === "string") coerced(`${path}/time`, a.time, time);
        return { ...a, time };
      }
      case "onset":
      case "beat":
        return typeof a.markerId === "string" ? { ...a } : null;
      case "cue":
        return typeof a.cueId === "string" && (a.edge === undefined || a.edge === "start" || a.edge === "end") ? { ...a } : null;
      case "bar": {
        const bar = toNumber(a.bar);
        if (bar === undefined || !Number.isInteger(bar)) return null;
        if (typeof a.bar === "string") coerced(`${path}/bar`, a.bar, bar);
        const out: Loose = { ...a, bar };
        if (a.beat !== undefined) {
          const beat = toNumber(a.beat);
          if (beat === undefined || beat < 1) return null;
          if (typeof a.beat === "string") coerced(`${path}/beat`, a.beat, beat);
          out.beat = beat;
        }
        return out;
      }
      default:
        return null;
    }
  };
  const fixLength = (len: unknown, path: string): Loose | null => {
    if (!isObject(len)) return null;
    const keys = LENGTH_KEYS.filter((k) => k in len);
    if (keys.length !== 1) return null;
    const key = keys[0]!;
    if (key === "until") {
      const until = fixAnchor(len.until, `${path}/until`);
      return until && { ...len, until };
    }
    const n = toNumber(len[key]);
    if (n === undefined) return null;
    if (typeof len[key] === "string") coerced(`${path}/${key}`, len[key], n);
    return { ...len, [key]: n };
  };

  out.cues = lists.cues.flatMap((c, i) => {
    const path = `/cues/${i}`;
    const at = isObject(c) ? fixAnchor(c.at, `${path}/at`) : null;
    if (!isObject(c) || !at) {
      note(path, "dropped", "Cue is not an object or has no valid at anchor");
      return [];
    }
    const r: Loose = { ...c, id: uniqueId(c.id, "cue", path), at };
    const drop = (key: string, why: string) => {
      delete r[key];
      note(`${path}/${key}`, "dropped", `Cue ${String(r.id)} ${key} ${why}; removed`);
    };
    if (!isName(c.kind)) {
      r.kind = "cue";
      note(`${path}/kind`, "defaulted", 'Missing cue kind set to "cue"');
    }
    if (c.track !== undefined && typeof c.track !== "string") drop("track", "is not a string");
    if (c.lane !== undefined && !isName(c.lane)) drop("lane", "is not a non-empty string");
    for (const key of ["judged", "hold"]) {
      const v = c[key];
      if (v === "true" || v === "false") coerced(`${path}/${key}`, v, (r[key] = v === "true"));
      else if (v !== undefined && typeof v !== "boolean") drop(key, "is not a boolean");
    }
    if (c.data !== undefined && !isObject(c.data)) drop("data", "is not an object");
    if (c.length !== undefined) {
      const length = fixLength(c.length, `${path}/length`);
      if (length) r.length = length;
      else drop("length", "needs exactly one finite beats, seconds or valid until");
    }
    for (const key of ["offsetBeats", "offsetSeconds"]) {
      const n = toNumber(c[key]);
      if (n === undefined) {
        if (c[key] !== undefined) drop(key, "is not a finite number");
      } else if (typeof c[key] === "string") coerced(`${path}/${key}`, c[key], (r[key] = n));
    }
    return [r];
  });

  return { chart: out as unknown as Chart, changes };
}

/** Short, non-recursive description of any value for change messages. */
function show(x: unknown): string {
  if (typeof x === "string") return JSON.stringify(x.length > 40 ? `${x.slice(0, 40)}…` : x);
  if (typeof x === "number" || typeof x === "boolean" || x === null || x === undefined) return String(x);
  return Array.isArray(x) ? "an array" : `a ${typeof x}`;
}
