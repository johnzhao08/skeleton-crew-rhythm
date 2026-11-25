import { describe, expect, test } from "vitest";
import type { Marker } from "../src/analysis/markers.ts";
import { compileChart, compileChartOrThrow } from "../src/chart/compile.ts";
import { createChart, matchRecording, parseChart, serializeChart, sha256Hex } from "../src/chart/serialize.ts";
import type { Chart } from "../src/chart/types.ts";
import { BeatGrid } from "../src/tempo/beatGrid.ts";
import { sortMarkers } from "../src/index.ts";

// 100 BPM until 10 s, then 128 BPM.
const grid = BeatGrid.fromTempo([{ startTime: 0.4, bpm: 100 }, { startTime: 10, bpm: 128 }], 30);
const beats: Marker[] = grid.times.map((time, i) => ({ id: `b-${i}`, kind: "beat", time, strength: 1, origin: "detected" }));
const onsets: Marker[] = [{ id: "o-snare", kind: "onset", time: 12.384, strength: 0.9, band: "mid", origin: "detected" }];
const recording = { name: "demo.wav", sha256: "abc", byteLength: 1, duration: 30 };

function bossChart(): Chart {
  return createChart(recording, {
    beats,
    onsets,
    cues: [
      { id: "slam", kind: "slam", at: { type: "onset", markerId: "o-snare" }, judged: true },
      { id: "warn", kind: "warning", at: { type: "cue", cueId: "slam" }, offsetBeats: -2, length: { until: { type: "cue", cueId: "slam" } } },
      { id: "fade", kind: "fade", at: { type: "onset", markerId: "o-snare" }, length: { beats: 4 } },
      { id: "flash", kind: "flash", at: { type: "time", time: 20 } },
    ],
  });
}

describe("compileChart", () => {
  test("the brief's example: slam on the snare, warning two beats earlier", () => {
    const c = compileChartOrThrow(bossChart());
    const slam = c.byId.get("slam")!;
    const warn = c.byId.get("warn")!;
    expect(slam.start).toBe(12.384);
    expect(warn.end).toBe(12.384);
    // Two beats at 128 BPM.
    expect(warn.start).toBeCloseTo(12.384 - 2 * (60 / 128), 9);
    expect(c.byId.get("fade")!.end).toBeCloseTo(12.384 + 4 * (60 / 128), 9);
    expect(c.cues.map((q) => q.id)).toEqual(["warn", "fade", "slam", "flash"]);
  });

  test("moving the snare marker moves every cue snapped to it", () => {
    const chart = bossChart();
    chart.onsets = [{ ...onsets[0]!, time: 12.5 }];
    const c = compileChartOrThrow(chart);
    expect(c.byId.get("slam")!.start).toBe(12.5);
    expect(c.byId.get("warn")!.end).toBe(12.5);
  });

  test("beat offsets across a tempo change use both tempos", () => {
    const chart = bossChart();
    chart.cues = [{ id: "x", kind: "x", at: { type: "time", time: 10 + 60 / 128 }, offsetBeats: -2 }];
    const c = compileChartOrThrow(chart);
    expect(c.byId.get("x")!.start).toBeCloseTo(10 - 0.6, 9);
  });

  test("reports invalid charts", () => {
    const chart = bossChart();
    chart.cues.push(
      { id: "a", kind: "x", at: { type: "cue", cueId: "b" } },
      { id: "b", kind: "x", at: { type: "cue", cueId: "a" } },
      { id: "lost", kind: "x", at: { type: "onset", markerId: "nope" } },
      { id: "late", kind: "x", at: { type: "time", time: 99 } },
      { id: "wrong", kind: "x", at: { type: "beat", markerId: "o-snare" } },
      { id: "back", kind: "x", at: { type: "time", time: 5 }, length: { until: { type: "time", time: 4 } } },
      { id: "slam", kind: "dup", at: { type: "time", time: 1 } },
    );
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    const codes = c.issues.filter((i) => i.severity === "error").map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["cycle", "missing-marker", "cue-range", "marker-kind", "negative-length", "duplicate-id"]));
    expect(() => compileChartOrThrow(chart)).toThrow(/invalid/);
  });

  test("beat offsets need a beat map", () => {
    const chart = bossChart();
    chart.beats = [];
    expect(compileChart(chart).issues.some((i) => i.code === "no-grid")).toBe(true);
  });
});

describe("serialization", () => {
  test("round-trips through JSON", () => {
    const chart = bossChart();
    const back = parseChart(serializeChart(chart));
    const us = (c: Chart) => compileChartOrThrow(c).cues.map((q) => [q.id, Math.round(q.start * 1e6), Math.round(q.end * 1e6)]);
    expect(us(back)).toEqual(us(chart));
  });

  test("rejects other files", () => {
    expect(() => parseChart(JSON.stringify({ format: "other" }))).toThrow();
  });

  test("hashes bytes and checks the recording", async () => {
    const h = await sha256Hex(new TextEncoder().encode("abc"));
    expect(h).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(matchRecording(recording, { ...recording }).ok).toBe(true);
    expect(matchRecording(recording, { ...recording, sha256: "def" }).ok).toBe(false);
    expect(matchRecording(recording, { ...recording, sha256: "", duration: 31 }).ok).toBe(false);
  });
});

// Charts as they arrive from disk: whatever JSON.parse produced, cast to Chart.
function fromJson(chart: unknown): Chart {
  return JSON.parse(JSON.stringify(chart)) as Chart;
}

function errorsOf(chart: Chart) {
  return compileChart(chart).issues.filter((i) => i.severity === "error");
}

const goodCue = { id: "good", kind: "flash", at: { type: "time", time: 20 } };

function chartWith(cues: unknown[]): Chart {
  const c = fromJson(bossChart());
  c.cues = cues as Chart["cues"];
  return c;
}

describe("compileChart never throws on malformed JSON", () => {
  const malformed: Array<[string, unknown]> = [
    ["a cue with no at", { id: "x", kind: "x" }],
    ["a cue with an unknown at.type", { id: "x", kind: "x", at: { type: "bar" } }],
    ["a null cue entry", null],
    ["a numeric cue entry", 7],
    ["a cue with a non-string id", { id: 5, kind: "x", at: { type: "time", time: 1 } }],
    ["a cue with no id", { kind: "x", at: { type: "time", time: 1 } }],
    ["a cue with a non-string kind", { id: "x", kind: 3, at: { type: "time", time: 1 } }],
    ["a cue with a non-object length", { id: "x", kind: "x", at: { type: "time", time: 1 }, length: 4 }],
    ["a cue with an empty length object", { id: "x", kind: "x", at: { type: "time", time: 1 }, length: {} }],
    ["a cue whose judged is not a boolean", { id: "x", kind: "x", at: { type: "time", time: 1 }, judged: "yes" }],
    ["a cue whose data is an array", { id: "x", kind: "x", at: { type: "time", time: 1 }, data: [1] }],
    ["a cue whose data is null", { id: "x", kind: "x", at: { type: "time", time: 1 }, data: null }],
    ["a cue whose data is a string", { id: "x", kind: "x", at: { type: "time", time: 1 }, data: "d" }],
    ["a cue whose until anchor has an unknown type", { id: "x", kind: "x", at: { type: "time", time: 1 }, length: { until: { type: "bar" } } }],
  ];

  test.each(malformed)("%s", (_name, bad) => {
    const chart = chartWith([goodCue, bad]);
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    const errors = result.issues.filter((i) => i.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((i) => i.code === "invalid-cue")).toBe(true);
    // The malformed cue is dropped; the valid one still compiles.
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
    expect(result.byId.get("good")!.start).toBe(20);
  });

  test("an unknown at.type is reported as invalid-cue and not as a thrown error", () => {
    const chart = chartWith([{ id: "x", kind: "x", at: { type: "bar" } }]);
    const errors = errorsOf(chart);
    expect(errors.map((i) => i.code)).toContain("invalid-cue");
  });

  test("a null marker entry is an invalid-marker error", () => {
    const chart = fromJson(bossChart());
    (chart.onsets as unknown[]).push(null);
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
  });

  test("a null beat entry is an invalid-marker error", () => {
    const chart = fromJson(bossChart());
    (chart.beats as unknown[]).push(null);
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
  });

  test("a marker whose id is not a string is an invalid-marker error", () => {
    const chart = fromJson(bossChart());
    (chart.onsets as unknown[]).push({ id: 42, kind: "onset", time: 3, strength: 1, origin: "manual" });
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
  });

  test("a well-formed chart with optional fields still compiles ok", () => {
    const chart = chartWith([
      { id: "x", kind: "x", track: "t", at: { type: "time", time: 2 }, offsetSeconds: 0.5, length: { seconds: 1 }, judged: true, data: { a: 1 } },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(true);
    expect(c.byId.get("x")!.start).toBeCloseTo(2.5, 9);
    expect(c.byId.get("x")!.end).toBeCloseTo(3.5, 9);
  });
});

describe("compileChart number validation", () => {
  // JSON cannot carry NaN or Infinity, so those are set after parsing, as code would.
  const t = { type: "time", time: 20 };
  const badNumbers: Array<[string, Record<string, unknown>]> = [
    ["offsetBeats as a string", { offsetBeats: "0.5" }],
    ["offsetBeats as NaN", { offsetBeats: Number.NaN }],
    ["offsetBeats as Infinity", { offsetBeats: Number.POSITIVE_INFINITY }],
    ["offsetSeconds as a string", { offsetSeconds: "0.5" }],
    ["offsetSeconds as NaN", { offsetSeconds: Number.NaN }],
    ["offsetSeconds as -Infinity", { offsetSeconds: Number.NEGATIVE_INFINITY }],
    ["length.beats as a string", { length: { beats: "2" } }],
    ["length.beats as NaN", { length: { beats: Number.NaN } }],
    ["length.beats as Infinity", { length: { beats: Number.POSITIVE_INFINITY } }],
    ["length.seconds as a string", { length: { seconds: "2" } }],
    ["length.seconds as NaN", { length: { seconds: Number.NaN } }],
    ["length.seconds as Infinity", { length: { seconds: Number.POSITIVE_INFINITY } }],
  ];

  test.each(badNumbers)("%s gives invalid-number and drops the cue", (_name, extra) => {
    const chart = chartWith([goodCue]);
    chart.cues.push({ id: "bad", kind: "x", at: t, ...extra } as Chart["cues"][number]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    const issue = c.issues.find((i) => i.severity === "error" && i.code === "invalid-number" && i.cueId === "bad");
    expect(issue).toBeDefined();
    expect(c.byId.has("bad")).toBe(false);
    expect(c.cues.map((q) => q.id)).toEqual(["good"]);
    for (const q of c.cues) {
      expect(Number.isFinite(q.start)).toBe(true);
      expect(Number.isFinite(q.end)).toBe(true);
    }
  });

  test("an invalid at.time keeps the anchor code", () => {
    const chart = chartWith([goodCue, { id: "bad", kind: "x", at: { type: "time", time: Number.NaN } }]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "anchor" && i.cueId === "bad")).toBe(true);
    expect(c.cues.map((q) => q.id)).toEqual(["good"]);
  });

  test("an at.time given as a string keeps the anchor code", () => {
    const chart = chartWith([goodCue, { id: "bad", kind: "x", at: { type: "time", time: "5" } }]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "anchor" && i.cueId === "bad")).toBe(true);
    expect(c.byId.has("bad")).toBe(false);
  });

  test("the until anchor is validated like at", () => {
    const chart = chartWith([
      goodCue,
      { id: "bad", kind: "x", at: { type: "time", time: 5 }, length: { until: { type: "bar" } } },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-cue" && i.cueId === "bad")).toBe(true);
    expect(c.byId.has("bad")).toBe(false);
  });

  test("finite numbers, including zero and negatives, are accepted", () => {
    const chart = chartWith([
      { id: "x", kind: "x", at: { type: "time", time: 20 }, offsetBeats: -1, offsetSeconds: 0, length: { seconds: 0 } },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(true);
    expect(Number.isFinite(c.byId.get("x")!.start)).toBe(true);
  });
});

describe("compileChart dependent cues", () => {
  test("a cue anchored to a failed cue gets unresolved-dependency naming the failed cue", () => {
    const chart = chartWith([
      { id: "B", kind: "x", at: { type: "onset", markerId: "missing" } },
      { id: "A", kind: "x", at: { type: "cue", cueId: "B" } },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    const dep = c.issues.find((i) => i.severity === "error" && i.code === "unresolved-dependency" && i.cueId === "A");
    expect(dep).toBeDefined();
    expect(dep!.message).toContain("B");
    // B keeps its own root-cause error.
    expect(c.issues.some((i) => i.severity === "error" && i.code === "missing-marker" && i.cueId === "B")).toBe(true);
    expect(c.cues).toEqual([]);
  });

  test("a length.until pointing at a failed cue gets unresolved-dependency", () => {
    const chart = chartWith([
      { id: "B", kind: "x", at: { type: "onset", markerId: "missing" } },
      { id: "A", kind: "x", at: { type: "time", time: 5 }, length: { until: { type: "cue", cueId: "B" } } },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    const dep = c.issues.find((i) => i.severity === "error" && i.code === "unresolved-dependency" && i.cueId === "A");
    expect(dep).toBeDefined();
    expect(dep!.message).toContain("B");
    expect(c.byId.has("A")).toBe(false);
  });

  test("a cue anchored to a cue that failed on an invalid number is also unresolved-dependency", () => {
    const chart = chartWith([
      { id: "B", kind: "x", at: { type: "time", time: 5 }, offsetBeats: "1" },
      { id: "A", kind: "x", at: { type: "cue", cueId: "B" } },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.code === "invalid-number" && i.cueId === "B")).toBe(true);
    const dep = c.issues.find((i) => i.severity === "error" && i.code === "unresolved-dependency" && i.cueId === "A");
    expect(dep).toBeDefined();
    expect(dep!.message).toContain("B");
  });

  test("a cue anchored to a valid cue is unaffected", () => {
    const chart = chartWith([
      { id: "B", kind: "x", at: { type: "time", time: 5 } },
      { id: "A", kind: "x", at: { type: "cue", cueId: "B" }, offsetSeconds: 1 },
    ]);
    const c = compileChart(chart);
    expect(c.ok).toBe(true);
    expect(c.byId.get("A")!.start).toBeCloseTo(6, 9);
  });
});

describe("parseChart structure checks", () => {
  const base = () => JSON.parse(serializeChart(bossChart())) as Record<string, unknown>;

  test("still throws for a wrong format", () => {
    expect(() => parseChart(JSON.stringify({ ...base(), format: "other" }))).toThrow();
  });

  test("still throws for a wrong version", () => {
    expect(() => parseChart(JSON.stringify({ ...base(), version: 99 }))).toThrow();
  });

  test("throws an Error when recording is missing", () => {
    const o = base();
    delete o.recording;
    expect(() => parseChart(JSON.stringify(o))).toThrow(Error);
  });

  test.each([
    ["null", null],
    ["a string", "demo.wav"],
    ["a number", 3],
    ["an array", []],
  ])("throws an Error when recording is %s", (_name, value) => {
    expect(() => parseChart(JSON.stringify({ ...base(), recording: value }))).toThrow(Error);
  });

  test.each(["beats", "onsets", "cues"])("throws an Error when %s is present but not an array", (key) => {
    for (const value of [{}, "x", 5, null]) {
      expect(() => parseChart(JSON.stringify({ ...base(), [key]: value }))).toThrow(Error);
    }
  });

  test("leaves per-item problems to compileChart", () => {
    const o = base();
    o.cues = [null, { id: "x" }];
    o.onsets = [null];
    let chart!: Chart;
    expect(() => {
      chart = parseChart(JSON.stringify(o));
    }).not.toThrow();
    expect(compileChart(chart).ok).toBe(false);
  });

  test("a valid chart still parses", () => {
    expect(() => parseChart(serializeChart(bossChart()))).not.toThrow();
  });
});

describe("tie ordering uses code-unit string order", () => {
  test("cues with the same start sort by code unit, not locale", () => {
    const chart = chartWith([
      { id: "a", kind: "x", at: { type: "time", time: 5 } },
      { id: "B", kind: "x", at: { type: "time", time: 5 } },
    ]);
    expect(compileChartOrThrow(chart).cues.map((q) => q.id)).toEqual(["B", "a"]);
  });

  test("cue order does not depend on input order", () => {
    const chart = chartWith([
      { id: "B", kind: "x", at: { type: "time", time: 5 } },
      { id: "a", kind: "x", at: { type: "time", time: 5 } },
    ]);
    expect(compileChartOrThrow(chart).cues.map((q) => q.id)).toEqual(["B", "a"]);
  });

  test("sortMarkers breaks time ties by code unit", () => {
    const m = (id: string): Marker => ({ id, kind: "onset", time: 1, strength: 1, origin: "manual" });
    expect(sortMarkers([m("a"), m("B")]).map((x) => x.id)).toEqual(["B", "a"]);
    expect(sortMarkers([m("B"), m("a")]).map((x) => x.id)).toEqual(["B", "a"]);
  });

  test("sortMarkers still orders by time first", () => {
    const at = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, origin: "manual" });
    expect(sortMarkers([at("B", 2), at("a", 1)]).map((x) => x.id)).toEqual(["a", "B"]);
  });

  test("serializeChart orders tied markers by code unit", () => {
    const m = (id: string): Marker => ({ id, kind: "onset", time: 1, strength: 1, origin: "manual" });
    const chart = { ...bossChart(), onsets: [m("a"), m("B")] };
    const out = JSON.parse(serializeChart(chart)) as { onsets: Array<{ id: string }> };
    expect(out.onsets.map((x) => x.id)).toEqual(["B", "a"]);
  });

  test("serializeChart orders tied beats by code unit", () => {
    const m = (id: string): Marker => ({ id, kind: "beat", time: 1, strength: 1, origin: "manual" });
    const chart = { ...bossChart(), beats: [m("a"), m("B")] };
    const out = JSON.parse(serializeChart(chart)) as { beats: Array<{ id: string }> };
    expect(out.beats.map((x) => x.id)).toEqual(["B", "a"]);
  });
});

describe("compileChart validates the chart header and recording", () => {
  // Objects whose valueOf and toString are not functions cannot be coerced to a string or a number.
  const uncoercible = `{"format":{"valueOf":1,"toString":1},"version":{"toString":1},"recording":{"name":"x","sha256":"","byteLength":1,"duration":{"valueOf":1}},"beats":[],"onsets":[],"cues":[]}`;

  test("format, version and recording.duration that cannot be coerced give errors and no throw", () => {
    const chart = JSON.parse(uncoercible) as Chart;
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    const codes = result.issues.filter((i) => i.severity === "error").map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["format", "version", "recording"]));
  });

  test("a recording duration given as a string is a recording error", () => {
    const chart = fromJson(bossChart());
    (chart.recording as unknown as Record<string, unknown>).duration = "30";
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "recording")).toBe(true);
  });

  test("a valid header and recording raise none of these errors", () => {
    const codes = errorsOf(fromJson(bossChart())).map((i) => i.code);
    expect(codes).not.toContain("format");
    expect(codes).not.toContain("version");
    expect(codes).not.toContain("recording");
  });
});

describe("compileChart validates cue track", () => {
  test.each([
    ["an object", {}],
    ["a number", 5],
    ["an array", ["t"]],
    ["a boolean", true],
  ])("a track that is %s gives invalid-cue and drops the cue", (_name, track) => {
    const chart = chartWith([goodCue, { id: "bad", kind: "x", track, at: { type: "time", time: 5 } }]);
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-cue" && i.cueId === "bad")).toBe(true);
    expect(result.byId.has("bad")).toBe(false);
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
  });

  test("a string track still compiles and is kept on the compiled cue", () => {
    const chart = chartWith([{ id: "x", kind: "x", track: "lane-1", at: { type: "time", time: 5 } }]);
    const c = compileChart(chart);
    expect(c.ok).toBe(true);
    expect(c.byId.get("x")!.track).toBe("lane-1");
  });
});

describe("compileChart validates marker strength and origin", () => {
  type Bad = Record<string, unknown>;
  const snare = { id: "o-snare", kind: "onset", time: 12.384 };
  const snapped = { id: "snap", kind: "x", at: { type: "onset", markerId: "o-snare" } };

  function withOnset(marker: Bad): Chart {
    const chart = chartWith([goodCue, snapped]);
    chart.onsets = [marker as unknown as Marker];
    return chart;
  }

  function expectDropped(chart: Chart) {
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
    // The marker is excluded, so a cue snapped to it cannot find it.
    expect(result.issues.some((i) => i.severity === "error" && i.code === "missing-marker" && i.cueId === "snap")).toBe(true);
    expect(result.byId.has("snap")).toBe(false);
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
  }

  test.each([
    ["a string", "0.9"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["an object", {}],
    ["a boolean", true],
  ])("a strength that is %s is an invalid-marker error and the marker is excluded", (_name, strength) => {
    expectDropped(withOnset({ ...snare, strength, origin: "detected" }));
  });

  test.each([
    ["an unknown string", "auto"],
    ["an empty string", ""],
    ["a number", 1],
    ["an object", {}],
    ["a differently cased name", "Manual"],
  ])("an origin that is %s is an invalid-marker error and the marker is excluded", (_name, origin) => {
    expectDropped(withOnset({ ...snare, strength: 0.9, origin }));
  });

  test("an invalid strength on a beat marker is an invalid-marker error", () => {
    const chart = fromJson(bossChart());
    (chart.beats[3] as unknown as Bad).strength = "loud";
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
  });

  test("an invalid origin on a beat marker is an invalid-marker error", () => {
    const chart = fromJson(bossChart());
    (chart.beats[3] as unknown as Bad).origin = "guess";
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
  });

  test("a marker with no strength and no origin still compiles", () => {
    const c = compileChart(withOnset({ ...snare }));
    expect(c.ok).toBe(true);
    expect(c.byId.get("snap")!.start).toBe(12.384);
  });

  test("a marker with only a valid strength, or only a valid origin, still compiles", () => {
    expect(compileChart(withOnset({ ...snare, strength: 0 })).ok).toBe(true);
    expect(compileChart(withOnset({ ...snare, strength: -1.5 })).ok).toBe(true);
    expect(compileChart(withOnset({ ...snare, origin: "manual" })).ok).toBe(true);
  });

  test.each(["detected", "manual", "adjusted"])("origin %s is accepted", (origin) => {
    const c = compileChart(withOnset({ ...snare, strength: 1, origin }));
    expect(c.ok).toBe(true);
    expect(c.byId.get("snap")!.start).toBe(12.384);
  });
});

describe("compileChart resolves deep cue chains without recursion", () => {
  const n = 5000;

  test("a 5,000-cue chain anchored to a time compiles and sums every offset", () => {
    const cues: unknown[] = [];
    for (let i = 0; i < n; i++) {
      const at = i === 0 ? { type: "time", time: 1 } : { type: "cue", cueId: `c${i - 1}` };
      cues.push({ id: `c${i}`, kind: "x", at, offsetSeconds: 0.001 });
    }
    // List the last cue first so resolving it must walk the whole chain at once.
    cues.reverse();
    const chart = fromJson(chartWith(cues));
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(true);
    let expected = 1;
    for (let i = 0; i < n; i++) expected += 0.001;
    expect(result.byId.get(`c${n - 1}`)!.start).toBeCloseTo(expected, 9);
    expect(result.byId.get(`c${n - 1}`)!.start).toBeCloseTo(1 + n * 0.001, 6);
  });

  test("a 5,000-cue cycle reports cycle without throwing", () => {
    const cues: unknown[] = [];
    for (let i = 0; i < n; i++) cues.push({ id: `c${i}`, kind: "x", at: { type: "cue", cueId: `c${(i + 1) % n}` } });
    const chart = fromJson(chartWith(cues));
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "cycle")).toBe(true);
    expect(result.cues).toEqual([]);
  });
});

describe("compileChart validates marker id and kind", () => {
  const snapped = { id: "snap", kind: "x", at: { type: "onset", markerId: "o-snare" } };

  function withOnset(marker: Record<string, unknown>): Chart {
    const chart = chartWith([goodCue, snapped]);
    chart.onsets = [marker as unknown as Marker];
    return chart;
  }

  test.each([
    ["an empty id", { id: "", kind: "onset", time: 12.384 }],
    ["an empty kind", { id: "o-snare", kind: "", time: 12.384 }],
    ["the kind bar", { id: "o-snare", kind: "bar", time: 12.384 }],
  ])("a marker with %s is an invalid-marker error and the marker is excluded", (_name, marker) => {
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(withOnset(marker));
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-marker")).toBe(true);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "missing-marker" && i.cueId === "snap")).toBe(true);
    expect(result.byId.has("snap")).toBe(false);
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
  });
});
