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

describe("normalizeChart: cue repairs", () => {
  const cueAt = (extra: Loose = {}): Loose => ({ id: "c", kind: "slam", at: { type: "time", time: 1 }, ...extra });

  test("null and non-object entries are dropped", () => {
    const r = fix({ cues: [cueAt(), null, 7, "x"] });
    expect(r.chart.cues.map((q) => q.id)).toEqual(["c"]);
    expect(pairs(r.changes)).toEqual([["/cues/1", "dropped"], ["/cues/2", "dropped"], ["/cues/3", "dropped"]]);
  });

  test.each([
    ["missing", undefined],
    ["empty", ""],
  ])("a cue with a %s id is renamed to cue-fix-N", (_name, id) => {
    const q = cueAt();
    if (id === undefined) delete q.id;
    else q.id = id;
    const r = fix({ cues: [q] });
    expect(cue(r, 0).id).toMatch(/^cue-fix-\d+$/);
    expect(pairs(r.changes)).toEqual([["/cues/0/id", "renamed"]]);
  });

  test("a duplicate cue id keeps the first and renames the later one", () => {
    const r = fix({ cues: [cueAt({ id: "a" }), cueAt({ id: "a" }), cueAt({ id: "b" })] });
    expect(cue(r, 0).id).toBe("a");
    expect(cue(r, 1).id).toMatch(/^cue-fix-\d+$/);
    expect(cue(r, 2).id).toBe("b");
    expect(pairs(r.changes)).toEqual([["/cues/1/id", "renamed"]]);
  });

  test("generated cue ids are unique and avoid existing ids", () => {
    const r = fix({ cues: [cueAt({ id: "cue-fix-0" }), cueAt({ id: "cue-fix-1" }), cueAt({ id: "" }), cueAt({ id: "" }), cueAt({ id: "cue-fix-1" })] });
    const ids = r.chart.cues.map((q) => q.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids.slice(0, 2)).toEqual(["cue-fix-0", "cue-fix-1"]);
    for (const id of ids.slice(2)) expect(id).toMatch(/^cue-fix-\d+$/);
  });

  test.each([
    ["missing", undefined],
    ["empty", ""],
    ["a number", 5],
    ["null", null],
    ["an array", ["slam"]],
  ])("kind that is %s is defaulted to \"cue\"", (_name, kind) => {
    const q = cueAt();
    if (kind === undefined) delete q.kind;
    else q.kind = kind;
    const r = fix({ cues: [q] });
    expect(cue(r, 0).kind).toBe("cue");
    expect(pairs(r.changes)).toEqual([["/cues/0/kind", "defaulted"]]);
  });

  test.each([
    ["track", 5],
    ["track", { a: 1 }],
    ["lane", 7],
    ["lane", null],
    ["lane", ["parry"]],
  ])("%s that is not a string (%j) is dropped", (key, value) => {
    const r = fix({ cues: [cueAt({ [key]: value })] });
    expect(key in cue(r, 0)).toBe(false);
    expect(pairs(r.changes)).toEqual([[`/cues/0/${key}`, "dropped"]]);
  });

  test("string track and lane are kept", () => {
    const r = fix({ cues: [cueAt({ track: "boss", lane: "parry" })] });
    expect(cue(r, 0).track).toBe("boss");
    expect(cue(r, 0).lane).toBe("parry");
    expect(r.changes).toEqual([]);
  });

  test.each(["judged", "hold"])("%s given as the string \"true\" or \"false\" is coerced to a boolean", (key) => {
    const r = fix({ cues: [cueAt({ id: "t", [key]: "true" }), cueAt({ id: "f", [key]: "false" })] });
    expect(cue(r, 0)[key]).toBe(true);
    expect(cue(r, 1)[key]).toBe(false);
    expect(pairs(r.changes)).toEqual([[`/cues/0/${key}`, "coerced"], [`/cues/1/${key}`, "coerced"]]);
  });

  test.each(["judged", "hold"])("%s that is another non-boolean value is dropped", (key) => {
    const values = ["yes", "TRUE ", 1, 0, null, {}];
    const r = fix({ cues: values.map((v, i) => cueAt({ id: `c${i}`, [key]: v })) });
    values.forEach((_v, i) => expect(key in cue(r, i)).toBe(false));
    expect(pairs(r.changes)).toEqual(values.map((_v, i) => [`/cues/${i}/${key}`, "dropped"]));
  });

  test("a real boolean judged flag is kept without a change", () => {
    const r = fix({ cues: [cueAt({ id: "a", judged: true }), cueAt({ id: "b", judged: false })] });
    expect(cue(r, 0).judged).toBe(true);
    expect(cue(r, 1).judged).toBe(false);
    expect(r.changes).toEqual([]);
  });

  test.each([
    ["an array", [1, 2]],
    ["a string", "power"],
    ["a number", 4],
    ["null", null],
  ])("data that is %s is dropped", (_name, data) => {
    const r = fix({ cues: [cueAt({ data })] });
    expect("data" in cue(r, 0)).toBe(false);
    expect(pairs(r.changes)).toEqual([["/cues/0/data", "dropped"]]);
  });

  test("a plain-object data field is kept as is", () => {
    const data = { power: 3, nested: { list: [1, 2, { x: "y" }] } };
    const r = fix({ cues: [cueAt({ data })] });
    expect(cue(r, 0).data).toEqual(data);
    expect(r.changes).toEqual([]);
  });

  test("an empty length object is dropped", () => {
    const r = fix({ cues: [cueAt({ length: {} })] });
    expect("length" in cue(r, 0)).toBe(false);
    expect(pairs(r.changes)).toEqual([["/cues/0/length", "dropped"]]);
  });

  test("a length with several keys is dropped", () => {
    const r = fix({ cues: [cueAt({ length: { beats: 2, seconds: 1 } })] });
    expect("length" in cue(r, 0)).toBe(false);
    expect(pairs(r.changes)).toEqual([["/cues/0/length", "dropped"]]);
  });

  test("a length with one valid key is kept", () => {
    const r = fix({ cues: [cueAt({ id: "a", length: { beats: 4 } }), cueAt({ id: "b", length: { seconds: 2 } })] });
    expect(cue(r, 0).length).toEqual({ beats: 4 });
    expect(cue(r, 1).length).toEqual({ seconds: 2 });
    expect(r.changes).toEqual([]);
  });

  test("a length with an until anchor is kept", () => {
    const length = { until: { type: "time", time: 5 } };
    const r = fix({ cues: [cueAt({ length })] });
    expect(cue(r, 0).length).toEqual(length);
    expect(r.changes).toEqual([]);
  });

  test("numeric-string length.beats and length.seconds are coerced", () => {
    const r = fix({ cues: [cueAt({ id: "a", length: { beats: "4" } }), cueAt({ id: "b", length: { seconds: " 1.5 " } })] });
    expect(cue(r, 0).length).toEqual({ beats: 4 });
    expect(cue(r, 1).length).toEqual({ seconds: 1.5 });
    expect(pairs(r.changes)).toEqual([["/cues/0/length/beats", "coerced"], ["/cues/1/length/seconds", "coerced"]]);
  });

  test.each([
    ["non-numeric string", "long"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("a length whose value is a %s is dropped and the cue is kept", (_name, beatsValue) => {
    const r = fix({ cues: [cueAt({ length: { beats: beatsValue } })] });
    expect(r.chart.cues).toHaveLength(1);
    expect("length" in cue(r, 0)).toBe(false);
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0]!.action).toBe("dropped");
    expect(r.changes[0]!.path.startsWith("/cues/0/length")).toBe(true);
  });

  test("numeric-string offsetBeats and offsetSeconds are coerced", () => {
    const r = fix({ cues: [cueAt({ offsetBeats: "-2", offsetSeconds: " 0.25 " })] });
    expect(cue(r, 0).offsetBeats).toBe(-2);
    expect(cue(r, 0).offsetSeconds).toBe(0.25);
    expect(pairs(r.changes)).toEqual([["/cues/0/offsetBeats", "coerced"], ["/cues/0/offsetSeconds", "coerced"]]);
  });

  test.each([
    ["a non-numeric string", "later"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("offsets that are %s are dropped and the cue is kept", (_name, value) => {
    const r = fix({ cues: [cueAt({ offsetBeats: value, offsetSeconds: value })] });
    expect(r.chart.cues).toHaveLength(1);
    expect("offsetBeats" in cue(r, 0)).toBe(false);
    expect("offsetSeconds" in cue(r, 0)).toBe(false);
    expect(pairs(r.changes)).toEqual([["/cues/0/offsetBeats", "dropped"], ["/cues/0/offsetSeconds", "dropped"]]);
  });

  test("valid numeric offsets are kept without a change", () => {
    const r = fix({ cues: [cueAt({ offsetBeats: -2, offsetSeconds: 0.1 })] });
    expect(cue(r, 0).offsetBeats).toBe(-2);
    expect(cue(r, 0).offsetSeconds).toBe(0.1);
    expect(r.changes).toEqual([]);
  });

  test("a numeric-string at.time is coerced", () => {
    const r = fix({ cues: [cueAt({ at: { type: "time", time: " 2.5 " } })] });
    expect(cue(r, 0).at).toEqual({ type: "time", time: 2.5 });
    expect(pairs(r.changes)).toEqual([["/cues/0/at/time", "coerced"]]);
  });

  test.each([
    ["a non-numeric string", "soon"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["missing", undefined],
  ])("a time anchor whose time is %s drops the cue", (_name, time) => {
    const at: Loose = { type: "time" };
    if (time !== undefined) at.time = time;
    const r = fix({ cues: [cueAt({ id: "keep" }), cueAt({ id: "bad", at })] });
    expect(r.chart.cues.map((q) => q.id)).toEqual(["keep"]);
    expect(pairs(r.changes)).toEqual([["/cues/1", "dropped"]]);
  });

  test.each([
    ["an unknown type", { type: "bogus", time: 1 }],
    ["a missing type", { time: 1 }],
    ["a numeric type", { type: 3 }],
    ["null", null],
    ["a string", "time"],
    ["an array", []],
  ])("a cue whose at is %s is dropped", (_name, anchor) => {
    const r = fix({ cues: [cueAt({ id: "keep" }), cueAt({ id: "bad", at: anchor })] });
    expect(r.chart.cues.map((q) => q.id)).toEqual(["keep"]);
    expect(pairs(r.changes)).toEqual([["/cues/1", "dropped"]]);
  });

  test("a cue with no at is dropped", () => {
    const bad = cueAt({ id: "bad" });
    delete bad.at;
    const r = fix({ cues: [cueAt({ id: "keep" }), bad] });
    expect(r.chart.cues.map((q) => q.id)).toEqual(["keep"]);
    expect(pairs(r.changes)).toEqual([["/cues/1", "dropped"]]);
  });

  test("onset, beat and cue anchors are kept as written, even when they point nowhere", () => {
    const anchors = [
      { type: "onset", markerId: "o-1" },
      { type: "beat", markerId: "b-1" },
      { type: "cue", cueId: "missing", edge: "end" },
    ];
    const r = fix({ cues: anchors.map((a, i) => cueAt({ id: `c${i}`, at: a })) });
    expect(r.chart.cues.map((q) => q.at)).toEqual(anchors);
    expect(r.changes).toEqual([]);
  });

  test("a repaired cue keeps its other fields", () => {
    const r = fix({ cues: [cueAt({ id: "x", kind: "slam", judged: "true", lane: "parry", data: { p: 1 }, extra: "kept?" })] });
    const q = cue(r, 0);
    expect(q).toMatchObject({ id: "x", kind: "slam", judged: true, lane: "parry", data: { p: 1 }, at: { type: "time", time: 1 } });
  });
});


describe("normalizeChart: bar anchors and holds", () => {
  test("a valid bar anchor is kept, a bar anchor with a string bar is coerced", () => {
    const input = {
      format: "skeleton-crew.chart", version: 1, recording: { name: "", sha256: "", byteLength: 0, duration: 30 }, beats: [], onsets: [],
      cues: [
        { id: "a", kind: "x", at: { type: "bar", bar: 2, beat: 3 } },
        { id: "b", kind: "x", at: { type: "bar", bar: "4" } },
        { id: "c", kind: "x", at: { type: "bar", bar: "nope" } },
      ],
    };
    const r = normalizeChart(input);
    expect(r.chart.cues.map((c) => c.id)).toEqual(["a", "b"]);
    expect(r.chart.cues[0]!.at).toEqual({ type: "bar", bar: 2, beat: 3 });
    expect(r.chart.cues[1]!.at).toEqual({ type: "bar", bar: 4 });
  });
});
