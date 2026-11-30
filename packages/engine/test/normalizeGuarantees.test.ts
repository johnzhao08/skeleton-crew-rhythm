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

describe("normalizeChart: the brief's example", () => {
  const example = () => ({
    format: "skeleton-crew.chart",
    version: 1,
    recording: { ...recording },
    onsets: [{ id: "", time: "12.384" }],
    cues: [{ id: "s", kind: "slam", at: { type: "time", time: 1 }, offsetSeconds: "0.5", track: 5 }],
  });

  test("onset: id renamed, kind defaulted, time coerced, strength defaulted, origin coerced", () => {
    const r = normalizeChart(example());
    expect(r.chart.onsets).toEqual([
      { id: expect.stringMatching(/^o-fix-\d+$/), kind: "onset", time: 12.384, strength: 1, origin: "manual" },
    ]);
  });

  test("cue: offsetSeconds coerced and track dropped", () => {
    const r = normalizeChart(example());
    expect(r.chart.cues).toHaveLength(1);
    expect(cue(r, 0)).toEqual({ id: "s", kind: "slam", at: { type: "time", time: 1 }, offsetSeconds: 0.5 });
    expect("track" in cue(r, 0)).toBe(false);
  });

  test("missing beats are defaulted and the result has the format, version and recording", () => {
    const r = normalizeChart(example());
    expect(r.chart.beats).toEqual([]);
    expect(r.chart.format).toBe(CHART_FORMAT);
    expect(r.chart.version).toBe(CHART_VERSION);
    expect(r.chart.recording).toEqual(recording);
  });

  test("each repair is recorded exactly once", () => {
    const r = normalizeChart(example());
    expect(r.changes).toHaveLength(8);
    const expected: [string, ChartChange["action"]][] = [
      ["/beats", "defaulted"],
      ["/onsets/0/id", "renamed"],
      ["/onsets/0/kind", "defaulted"],
      ["/onsets/0/time", "coerced"],
      ["/onsets/0/strength", "defaulted"],
      ["/onsets/0/origin", "coerced"],
      ["/cues/0/offsetSeconds", "coerced"],
      ["/cues/0/track", "dropped"],
    ];
    for (const [path, action] of expected) {
      const found = at(r.changes, path);
      expect(found, path).toHaveLength(1);
      expect(found[0]!.action).toBe(action);
    }
  });

  test("compileChart accepts the repaired chart", () => {
    const c = compileChart(normalizeChart(example()).chart);
    expect(c.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(c.ok).toBe(true);
  });
});

describe("normalizeChart: compileChart afterwards", () => {
  const BAD_CODES = ["invalid-marker", "invalid-number", "invalid-cue"];

  test("a messy hand-written chart compiles without invalid-marker, invalid-number or invalid-cue", () => {
    const messy = {
      recording: { ...recording },
      beats: [
        ...beats.slice(0, 10).map((b) => ({ ...b, time: String(b.time) })),
        { id: "", time: Number.NaN },
        { id: "b-1", time: 9 },
        null,
      ],
      onsets: [
        { id: "o", time: "2", strength: "loud", origin: "robot" },
        { id: "o", time: " 3 ", strength: Number.POSITIVE_INFINITY },
        { id: "", time: Number.POSITIVE_INFINITY },
        { time: "later" },
        { id: "z" },
        7,
      ],
      cues: [
        { id: "a", kind: "slam", at: { type: "time", time: "1" }, offsetBeats: "1", offsetSeconds: Number.NaN, judged: "true", track: 3, lane: 4, data: [1] },
        { id: "a", at: { type: "onset", markerId: "o" }, length: { beats: "2" } },
        { id: "", kind: "", at: { type: "time", time: 4 }, length: {}, hold: "false" },
        { id: "d", kind: "x", at: { type: "time", time: 5 }, length: { beats: 1, seconds: 1 }, offsetBeats: Number.POSITIVE_INFINITY },
        { id: "e", kind: "x", at: { type: "time", time: "never" } },
        { id: "f", kind: "x", at: { type: "wat" } },
        { id: "g", kind: "x" },
        null,
      ],
    };
    const r = normalizeChart(messy);
    const c = compileChart(r.chart);
    const codes = c.issues.map((i) => i.code);
    for (const bad of BAD_CODES) expect(codes, bad).not.toContain(bad);
    expect(codes).not.toContain("marker-time");
  });

  test("NaN and Infinity marker times and cue offsets no longer reach compileChart", () => {
    const r = fix({
      beats,
      onsets: [
        { id: "ok", kind: "onset", time: 3, strength: 1, origin: "manual" },
        { id: "nan", kind: "onset", time: Number.NaN, strength: 1, origin: "manual" },
        { id: "inf", kind: "onset", time: Number.POSITIVE_INFINITY, strength: 1, origin: "manual" },
      ],
      cues: [{ id: "c", kind: "x", at: { type: "onset", markerId: "ok" }, offsetBeats: Number.NaN, offsetSeconds: Number.POSITIVE_INFINITY }],
    });
    const c = compileChart(r.chart);
    expect(c.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(c.ok).toBe(true);
  });
});

describe("normalizeChart: never throws, never mutates", () => {
  const oddInputs: [string, unknown][] = [
    ["undefined", undefined],
    ["null", null],
    ["true", true],
    ["false", false],
    ["zero", 0],
    ["a number", 42],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["empty string", ""],
    ["a string", "chart"],
    ["a JSON string of a chart", JSON.stringify(base())],
    ["a bigint", BigInt(5)],
    ["a symbol", Symbol("chart")],
    ["a function", () => 1],
    ["empty array", []],
    ["array of numbers", [1, 2, 3]],
    ["array holding a chart", [base()]],
    ["empty object", {}],
    ["object with a numeric format and version", { format: 5, version: "1" }],
    ["object with null format", { format: null, version: null }],
    ["version as a string", base({ version: "1" })],
    ["version 2", base({ version: 2 })],
    ["recording as an array", base({ recording: [] })],
    ["recording with odd fields", base({ recording: { name: 3, sha256: null, byteLength: "x", duration: {} } })],
    ["cues as null", base({ cues: null })],
    ["cues as a string", base({ cues: "none" })],
    ["cues full of junk", base({ cues: [null, undefined, 1, "a", [], [[]], {}, { at: null }, { id: {}, kind: [], at: [] }] })],
    ["cue ids as numbers and objects", base({ cues: [{ id: 1, kind: "x", at: { type: "time", time: 1 } }, { id: {}, kind: "x", at: { type: "time", time: 1 } }] })],
    ["cue at.time as an object", base({ cues: [{ id: "a", at: { type: "time", time: {} } }] })],
    ["cue at.time as an array", base({ cues: [{ id: "a", at: { type: "time", time: [1] } }] })],
    ["cue with a length string", base({ cues: [{ id: "a", at: { type: "time", time: 1 }, length: "long" }] })],
    ["cue with a length null", base({ cues: [{ id: "a", at: { type: "time", time: 1 }, length: null }] })],
    ["cue with a nested until", base({ cues: [{ id: "a", at: { type: "time", time: 1 }, length: { until: { type: "wat" } } }] })],
    ["cue with a cue anchor to itself", base({ cues: [{ id: "a", at: { type: "cue", cueId: "a" } }] })],
    ["cue offsets as booleans and arrays", base({ cues: [{ id: "a", at: { type: "time", time: 1 }, offsetBeats: true, offsetSeconds: [1] }] })],
    ["cue offsets as empty and blank strings", base({ cues: [{ id: "a", at: { type: "time", time: 1 }, offsetBeats: "", offsetSeconds: "   " }] })],
    ["cue numeric strings in odd notation", base({ cues: [{ id: "a", at: { type: "time", time: "1e2" }, offsetBeats: "0x10", offsetSeconds: "1,5" }] })],
    ["markers as junk", base({ beats: [null, 1, "b", [], {}, { time: {} }], onsets: [undefined, true, { id: 3, time: "1" }] })],
    ["beats as an object", base({ beats: { a: 1 } })],
    ["marker with huge numbers", base({ onsets: [{ id: "a", time: 1e308, strength: -1e308 }, { id: "b", time: "1e999" }] })],
    ["marker ids that look like generated ids", base({ onsets: [{ id: "o-fix-1", time: 1 }, { id: "", time: 2 }, { id: "o-fix-1", time: 3 }] })],
    ["sparse arrays", base({ cues: new Array(3), onsets: [, { id: "a", time: 1 }] })],
    ["deeply nested data", base({ cues: [{ id: "a", at: { type: "time", time: 1 }, data: JSON.parse(`${"[".repeat(200)}${"]".repeat(200)}`) }] })],
    ["object with a __proto__ key", JSON.parse('{"__proto__": {"polluted": true}, "cues": [{"__proto__": {"polluted": true}, "id": "a", "at": {"type": "time", "time": 1}}]}')],
    ["object with a constructor key", JSON.parse('{"constructor": {"prototype": {"polluted": true}}, "cues": [{"id": "constructor", "at": {"type": "time", "time": 1}}]}')],
    ["very large cue list", base({ cues: Array.from({ length: 5000 }, (_, i) => ({ id: i % 2 ? "" : "dup", at: { type: "time", time: String(i) } })) })],
  ];

  test.each(oddInputs)("does not throw for %s and always returns a well-formed chart", (_name, input) => {
    const r = normalizeChart(input);
    expect(typeof r.chart.format).toBe("string");
    expect(r.chart.version).toBeDefined();
    expect(r.chart.recording).toBeTypeOf("object");
    expect(r.chart.recording).not.toBeNull();
    expect(Array.isArray(r.chart.recording)).toBe(false);
    expect(Array.isArray(r.chart.beats)).toBe(true);
    expect(Array.isArray(r.chart.onsets)).toBe(true);
    expect(Array.isArray(r.chart.cues)).toBe(true);
    expect(Array.isArray(r.changes)).toBe(true);
    for (const c of r.changes) {
      expect(typeof c.path).toBe("string");
      expect(["coerced", "defaulted", "dropped", "renamed"]).toContain(c.action);
      expect(typeof c.message).toBe("string");
    }
    expect(({} as Loose).polluted).toBeUndefined();
  });

  test.each(oddInputs.filter(([, v]) => typeof v !== "bigint" && typeof v !== "symbol" && typeof v !== "function"))(
    "does not mutate the input for %s",
    (_name, input) => {
      const before = structuredClone(input);
      deepFreeze(input);
      expect(() => normalizeChart(input)).not.toThrow();
      expect(input).toEqual(before);
    },
  );

  test("anything that is not an object becomes an empty default chart and says so", () => {
    for (const input of [null, undefined, 3, "x", true, []]) {
      const r = normalizeChart(input);
      expect(r.chart.format).toBe(CHART_FORMAT);
      expect(r.chart.version).toBe(CHART_VERSION);
      expect(r.chart.recording).toEqual(emptyRecording);
      expect(r.chart.beats).toEqual([]);
      expect(r.chart.onsets).toEqual([]);
      expect(r.chart.cues).toEqual([]);
      expect(r.changes.length).toBeGreaterThan(0);
    }
  });

  test("the returned chart does not alias the input's arrays, so editing it leaves the input alone", () => {
    const input = base({ onsets: [{ id: "o", kind: "onset", time: 1, strength: 1, origin: "manual" }], cues: [{ id: "c", kind: "x", at: { type: "time", time: 1 } }] });
    const before = structuredClone(input);
    const r = normalizeChart(input);
    r.chart.onsets.push({ id: "n", kind: "onset", time: 2, strength: 1, origin: "manual" });
    r.chart.onsets[0]!.time = 99;
    (r.chart.cues[0] as Loose).at.time = 99;
    r.chart.cues.pop();
    expect(input).toEqual(before);
  });

  test("the input is not mutated when a repair is made", () => {
    const input = base({
      onsets: [{ id: "", time: "1" }],
      cues: [{ id: "s", kind: "slam", at: { type: "time", time: "1" }, offsetSeconds: "0.5", track: 5, length: {}, data: [] }],
    });
    const before = structuredClone(input);
    deepFreeze(input);
    const r = normalizeChart(input);
    expect(r.changes.length).toBeGreaterThan(0);
    expect(input).toEqual(before);
  });

  test("calling twice on the same input gives equal results", () => {
    const input = base({ onsets: [{ id: "", time: "1" }, { id: "", time: "2" }], cues: [{ id: "", at: { type: "time", time: "1" } }] });
    expect(normalizeChart(input)).toEqual(normalizeChart(input));
  });
});
