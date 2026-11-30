import { describe, expect, test } from "vitest";
import type { Marker } from "../src/analysis/markers.ts";
import {
  CHART_FORMAT,
  CHART_VERSION,
  compileChart,
  createChart,
  normalizeChart,
  type ChartChange,
} from "../src/index.ts";

type Loose = Record<string, any>;

const recording = { name: "demo.wav", sha256: "abc", byteLength: 1, duration: 30 };
const emptyRecording = { name: "", sha256: "", byteLength: 0, duration: 0 };
const beats: Marker[] = Array.from({ length: 40 }, (_, i) => ({ id: `b-${i}`, kind: "beat", time: 0.5 * i, strength: 1, origin: "detected" }));

/** A valid chart object as plain JSON, with fields overridden by `over`. */
function base(over: Loose = {}): Loose {
  return { format: CHART_FORMAT, version: CHART_VERSION, recording: { ...recording }, beats: [], onsets: [], cues: [], ...over };
}

function fix(over: Loose = {}) {
  return normalizeChart(base(over));
}

const pairs = (changes: ChartChange[]) => changes.map((c) => [c.path, c.action]);
const at = (changes: ChartChange[], path: string) => changes.filter((c) => c.path === path);
const cue = (r: { chart: unknown }, i: number) => (r.chart as Loose).cues[i] as Loose;
const onset = (r: { chart: unknown }, i: number) => (r.chart as Loose).onsets[i] as Loose;
const beat = (r: { chart: unknown }, i: number) => (r.chart as Loose).beats[i] as Loose;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as object)) deepFreeze(v);
  }
  return value;
}

describe("normalizeChart: valid charts", () => {
  test("an editor-written chart comes back unchanged with no change entries", () => {
    const chart = createChart(recording, {
      beats,
      onsets: [{ id: "o-snare", kind: "onset", time: 12.384, strength: 0.9, band: "mid", origin: "detected" }],
      cues: [
        { id: "slam", kind: "slam", at: { type: "onset", markerId: "o-snare" }, judged: true, lane: "parry", track: "boss", data: { power: 3 } },
        { id: "warn", kind: "warning", at: { type: "cue", cueId: "slam" }, offsetBeats: -2, length: { until: { type: "cue", cueId: "slam" } } },
        { id: "fade", kind: "fade", at: { type: "onset", markerId: "o-snare" }, length: { beats: 4 } },
      ],
    });
    const json = JSON.parse(JSON.stringify(chart));
    const r = normalizeChart(json);
    expect(r.changes).toEqual([]);
    expect(r.chart).toEqual(json);
  });

  test("every change has a path, a known action and a message", () => {
    const r = fix({ recording: null, cues: [{ id: "", kind: 3, at: { type: "time", time: "1" }, track: 5 }, null] });
    expect(r.changes.length).toBeGreaterThan(0);
    for (const c of r.changes) {
      expect(c.path.startsWith("/")).toBe(true);
      expect(["coerced", "defaulted", "dropped", "renamed"]).toContain(c.action);
      expect(typeof c.message).toBe("string");
      expect(c.message.length).toBeGreaterThan(0);
    }
  });
});

describe("normalizeChart: top-level repairs", () => {
  test("missing format and version are defaulted", () => {
    const input = base();
    delete input.format;
    delete input.version;
    const r = normalizeChart(input);
    expect(r.chart.format).toBe(CHART_FORMAT);
    expect(r.chart.version).toBe(CHART_VERSION);
    expect(pairs(r.changes)).toEqual([["/format", "defaulted"], ["/version", "defaulted"]]);
  });

  test("a different non-empty format string is left alone and compileChart reports it", () => {
    const r = fix({ format: "other.chart" });
    expect((r.chart as Loose).format).toBe("other.chart");
    expect(at(r.changes, "/format")).toEqual([]);
    const c = compileChart(r.chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error")).toBe(true);
  });

  test.each([
    ["missing", undefined],
    ["null", null],
    ["a number", 5],
    ["a string", "demo.wav"],
    ["an array", [1, 2]],
  ])("recording that is %s is defaulted to the empty recording", (_name, value) => {
    const input = base();
    if (value === undefined) delete input.recording;
    else input.recording = value;
    const r = normalizeChart(input);
    expect(r.chart.recording).toEqual(emptyRecording);
    expect(pairs(r.changes)).toEqual([["/recording", "defaulted"]]);
    // The caller still has to supply a real recording.
    expect(compileChart(r.chart).issues.some((i) => i.severity === "error" && /recording/.test(i.code + i.message))).toBe(true);
  });

  test("a valid recording object is kept as is", () => {
    const r = fix({ recording: { ...recording, src: "demo.wav", sampleRate: 44100 } });
    expect(r.chart.recording).toEqual({ ...recording, src: "demo.wav", sampleRate: 44100 });
    expect(r.changes).toEqual([]);
  });

  test.each(["beats", "onsets", "cues"])("%s missing is defaulted to an empty array", (key) => {
    const input = base();
    delete input[key];
    const r = normalizeChart(input);
    expect((r.chart as Loose)[key]).toEqual([]);
    expect(pairs(r.changes)).toEqual([[`/${key}`, "defaulted"]]);
  });

  test.each([
    ["null", null],
    ["a string", "x"],
    ["a number", 3],
    ["an object", { 0: { id: "a" } }],
  ])("beats, onsets and cues that are %s are defaulted to empty arrays", (_name, value) => {
    const r = fix({ beats: value, onsets: value, cues: value });
    expect(r.chart.beats).toEqual([]);
    expect(r.chart.onsets).toEqual([]);
    expect(r.chart.cues).toEqual([]);
    expect(pairs(r.changes)).toEqual([["/beats", "defaulted"], ["/onsets", "defaulted"], ["/cues", "defaulted"]]);
  });

  test("unknown top-level keys and the title are kept as is, with no change entry", () => {
    const extra = { nested: [1, { deep: true }], note: "hand written" };
    const r = fix({ title: "Boss", editorState: extra, zoom: 2 });
    const chart = r.chart as Loose;
    expect(chart.title).toBe("Boss");
    expect(chart.editorState).toEqual(extra);
    expect(chart.zoom).toBe(2);
    expect(r.changes).toEqual([]);
  });

  test("unknown keys are kept even when other repairs happen", () => {
    const r = fix({ keepMe: { a: 1 }, cues: undefined });
    expect((r.chart as Loose).keepMe).toEqual({ a: 1 });
    expect(r.changes.some((c) => c.path.startsWith("/keepMe"))).toBe(false);
  });
});

describe("normalizeChart: marker repairs", () => {
  test("null and non-object entries are dropped", () => {
    const r = fix({
      onsets: [{ id: "a", kind: "onset", time: 1, strength: 1, origin: "manual" }, null, 5, "x"],
      beats: [{ id: "b", kind: "beat", time: 1, strength: 1, origin: "manual" }, null, true],
    });
    expect(r.chart.onsets.map((m) => m.id)).toEqual(["a"]);
    expect(r.chart.beats.map((m) => m.id)).toEqual(["b"]);
    expect(pairs(r.changes).map((p) => p.join(" ")).sort()).toEqual(
      ["/beats/1 dropped", "/beats/2 dropped", "/onsets/1 dropped", "/onsets/2 dropped", "/onsets/3 dropped"].sort(),
    );
  });

  test.each([
    ["missing", undefined],
    ["empty", ""],
  ])("an onset with a %s id is renamed to o-fix-N", (_name, id) => {
    const m: Loose = { kind: "onset", time: 2, strength: 1, origin: "manual" };
    if (id !== undefined) m.id = id;
    const r = fix({ onsets: [m] });
    expect(onset(r, 0).id).toMatch(/^o-fix-\d+$/);
    expect(pairs(r.changes)).toEqual([["/onsets/0/id", "renamed"]]);
  });

  test("a beat with a missing id is renamed to b-fix-N", () => {
    const r = fix({ beats: [{ kind: "beat", time: 2, strength: 1, origin: "manual" }] });
    expect(beat(r, 0).id).toMatch(/^b-fix-\d+$/);
    expect(pairs(r.changes)).toEqual([["/beats/0/id", "renamed"]]);
  });

  test("generated ids are unique among themselves and never collide with existing ids", () => {
    const mk = (id: string) => ({ id, kind: "onset", time: 1, strength: 1, origin: "manual" });
    const r = fix({ onsets: [mk("o-fix-0"), mk("o-fix-1"), mk("o-fix-2"), mk(""), mk(""), mk("")] });
    const ids = r.chart.onsets.map((m) => m.id);
    expect(new Set(ids).size).toBe(6);
    expect(ids.slice(0, 3)).toEqual(["o-fix-0", "o-fix-1", "o-fix-2"]);
    for (const id of ids.slice(3)) expect(id).toMatch(/^o-fix-\d+$/);
    expect(r.changes.filter((c) => c.action === "renamed")).toHaveLength(3);
  });

  test("a duplicate marker id keeps the first and renames the later one", () => {
    const mk = (id: string, time: number) => ({ id, kind: "onset", time, strength: 1, origin: "manual" });
    const r = fix({ onsets: [mk("a", 1), mk("b", 2), mk("a", 3)] });
    expect(r.chart.onsets.map((m) => m.time)).toEqual([1, 2, 3]);
    expect(onset(r, 0).id).toBe("a");
    expect(onset(r, 2).id).toMatch(/^o-fix-\d+$/);
    expect(pairs(r.changes)).toEqual([["/onsets/2/id", "renamed"]]);
  });

  test("a duplicate beat id is renamed with the b-fix prefix", () => {
    const mk = (id: string, time: number) => ({ id, kind: "beat", time, strength: 1, origin: "manual" });
    const r = fix({ beats: [mk("a", 1), mk("a", 2)] });
    expect(beat(r, 1).id).toMatch(/^b-fix-\d+$/);
    expect(pairs(r.changes)).toEqual([["/beats/1/id", "renamed"]]);
  });

  test("missing kind is defaulted from the list the marker is in", () => {
    const r = fix({
      beats: [{ id: "b", time: 1, strength: 1, origin: "manual" }],
      onsets: [{ id: "o", time: 1, strength: 1, origin: "manual" }],
    });
    expect(beat(r, 0).kind).toBe("beat");
    expect(onset(r, 0).kind).toBe("onset");
    expect(pairs(r.changes)).toEqual([["/beats/0/kind", "defaulted"], ["/onsets/0/kind", "defaulted"]]);
  });

  test.each([
    ["missing", undefined, 1],
    ["not a number", "loud", 1],
    ["NaN", Number.NaN, 1],
    ["Infinity", Number.POSITIVE_INFINITY, 1],
    ["null", null, 1],
  ])("strength that is %s is defaulted to 1", (_name, strength, expected) => {
    const m: Loose = { id: "o", kind: "onset", time: 1, origin: "manual" };
    if (strength !== undefined) m.strength = strength;
    const r = fix({ onsets: [m] });
    expect(onset(r, 0).strength).toBe(expected);
    expect(pairs(r.changes)).toEqual([["/onsets/0/strength", "defaulted"]]);
  });

  test("a numeric-string strength and time are coerced to numbers", () => {
    const r = fix({ onsets: [{ id: "o", kind: "onset", time: " 12.384 ", strength: "0.5", origin: "manual" }] });
    expect(onset(r, 0).time).toBe(12.384);
    expect(onset(r, 0).strength).toBe(0.5);
    expect(pairs(r.changes)).toEqual([["/onsets/0/time", "coerced"], ["/onsets/0/strength", "coerced"]]);
  });

  test("a beat's numeric-string time is coerced", () => {
    const r = fix({ beats: [{ id: "b", kind: "beat", time: "0.5", strength: 1, origin: "detected" }] });
    expect(beat(r, 0).time).toBe(0.5);
    expect(pairs(r.changes)).toEqual([["/beats/0/time", "coerced"]]);
  });

  test.each([
    ["a non-numeric string", "soon"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["missing", undefined],
    ["null", null],
    ["an object", {}],
  ])("a marker whose time is %s is dropped", (_name, time) => {
    const bad: Loose = { id: "bad", kind: "onset", strength: 1, origin: "manual" };
    if (time !== undefined) bad.time = time;
    const good = { id: "good", kind: "onset", time: 1, strength: 1, origin: "manual" };
    const r = fix({ onsets: [good, bad] });
    expect(r.chart.onsets.map((m) => m.id)).toEqual(["good"]);
    expect(pairs(r.changes)).toEqual([["/onsets/1", "dropped"]]);
  });

  test.each(["detected", "manual", "adjusted"])("origin %s is valid and unchanged", (origin) => {
    const r = fix({ onsets: [{ id: "o", kind: "onset", time: 1, strength: 1, origin }] });
    expect(onset(r, 0).origin).toBe(origin);
    expect(r.changes).toEqual([]);
  });

  test.each([
    ["missing", undefined],
    ["unknown", "robot"],
    ["a number", 3],
    ["null", null],
  ])("origin that is %s is coerced to manual", (_name, origin) => {
    const m: Loose = { id: "o", kind: "onset", time: 1, strength: 1 };
    if (origin !== undefined) m.origin = origin;
    const r = fix({ onsets: [m] });
    expect(onset(r, 0).origin).toBe("manual");
    expect(pairs(r.changes)).toEqual([["/onsets/0/origin", "coerced"]]);
  });

  test("a valid marker's extra fields such as band are kept", () => {
    const r = fix({ onsets: [{ id: "o", kind: "onset", time: 1, strength: 0.4, band: "low", origin: "detected" }] });
    expect(onset(r, 0)).toEqual({ id: "o", kind: "onset", time: 1, strength: 0.4, band: "low", origin: "detected" });
  });
});


describe("normalizeChart: deeply nested odd values", () => {
  test("a marker origin nested 10,000 arrays deep is coerced without throwing", () => {
    let deep: unknown = "x";
    for (let i = 0; i < 10_000; i++) deep = [deep];
    const input = { format: "skeleton-crew.chart", version: 1, recording: { name: "", sha256: "", byteLength: 0, duration: 1 }, onsets: [{ id: "o", kind: "onset", time: 0.5, strength: 1, origin: deep }], beats: [], cues: [] };
    let r!: ReturnType<typeof normalizeChart>;
    expect(() => (r = normalizeChart(input))).not.toThrow();
    expect(r.chart.onsets[0]!.origin).toBe("manual");
    expect(r.changes.some((c) => c.path === "/onsets/0/origin")).toBe(true);
  });
});
