import { describe, expect, test } from "vitest";
import type { Marker } from "../src/analysis/markers.ts";
import { compileChartOrThrow } from "../src/chart/compile.ts";
import { createChart } from "../src/chart/serialize.ts";
import type { Chart, CompiledCue, Cue } from "../src/chart/types.ts";
import { CuePlayer, CueTimeline } from "../src/cues/timeline.ts";
import { BeatGrid } from "../src/tempo/beatGrid.ts";
import { mergeMarkers, reanchor } from "../src/index.ts";

const det = (id: string, time: number, extra: Partial<Marker> = {}): Marker => ({
  id, kind: id.startsWith("b") ? "beat" : "onset", time, strength: 0.5, origin: "detected", ...extra,
});
const manual = (id: string, time: number, origin: "manual" | "adjusted" = "manual", extra: Partial<Marker> = {}): Marker => ({
  id, kind: id.startsWith("b") ? "beat" : "onset", time, strength: 1, origin, ...extra,
});
const summary = (ms: readonly Marker[]) => ms.map((m) => `${m.id}@${m.time}`);

describe("mergeMarkers", () => {
  test("the spec example: stable ids, one match, a new id, a dropped duplicate", () => {
    const previous = [det("o-0001", 1), det("o-0002", 2), manual("o-m1", 3)];
    const fresh = [det("o-0001", 1.008), det("o-0002", 2.5), det("o-0003", 3.004)];
    const r = mergeMarkers(previous, fresh);
    expect(summary(r.markers)).toEqual(["o-0001@1.008", "o-0003@2.5", "o-m1@3"]);
    expect(r.matched).toBe(1);
    expect(r.added).toEqual(["o-0003"]);
    expect(r.removed).toEqual(["o-0002"]);
  });

  test("a matched pair keeps the previous id and takes the fresh time, strength and band, with origin detected", () => {
    const previous = [det("o-0001", 1, { strength: 0.2, band: "low" })];
    const fresh = [det("o-0777", 1.01, { strength: 0.9, band: "high" })];
    const r = mergeMarkers(previous, fresh);
    expect(r.markers).toEqual([{ id: "o-0001", kind: "onset", time: 1.01, strength: 0.9, band: "high", origin: "detected" }]);
    expect(r.matched).toBe(1);
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual([]);
  });

  test("manual and adjusted previous markers are kept unchanged, even with no fresh marker near them", () => {
    const m = manual("o-m1", 1.5, "manual", { band: "mid" });
    const a = manual("o-a1", 2.5, "adjusted", { strength: 0.7, band: "low" });
    const r = mergeMarkers([m, a], []);
    expect(r.markers).toEqual([m, a]);
    expect(r.matched).toBe(0);
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual([]);
  });

  test("a fresh marker near a manual or adjusted marker of the same kind is dropped, not added", () => {
    const previous = [manual("o-m1", 1), manual("o-a1", 2, "adjusted")];
    const fresh = [det("o-0001", 1.01), det("o-0002", 1.99)];
    const r = mergeMarkers(previous, fresh);
    expect(summary(r.markers)).toEqual(["o-m1@1", "o-a1@2"]);
    expect(r.matched).toBe(0);
    expect(r.added).toEqual([]);
  });

  test("a fresh marker near a manual marker of another kind is kept as a new marker", () => {
    const r = mergeMarkers([manual("o-m1", 1)], [det("b-0001", 1.002)]);
    expect(summary(r.markers)).toEqual(["o-m1@1", "b-0001@1.002"]); // time order
    expect(r.added).toEqual(["b-0001"]);
  });

  test("a fresh marker dropped as a duplicate of a manual marker cannot match a detected one", () => {
    const previous = [det("o-0001", 3.002), manual("o-m1", 3)];
    const r = mergeMarkers(previous, [det("o-0001", 3.004)]);
    expect(summary(r.markers)).toEqual(["o-m1@3"]);
    expect(r.matched).toBe(0);
    expect(r.removed).toEqual(["o-0001"]);
    expect(r.added).toEqual([]);
  });

  test("tolerance defaults to 0.015 s", () => {
    const within = mergeMarkers([det("o-0001", 1)], [det("o-0001", 1.014)]);
    expect(within.matched).toBe(1);
    const outside = mergeMarkers([det("o-0001", 1)], [det("o-0001", 1.016)]);
    expect(outside.matched).toBe(0);
    expect(outside.removed).toEqual(["o-0001"]);
    expect(outside.added).toEqual(["o-0002"]);
  });

  test("the tolerance option widens and narrows matching", () => {
    expect(mergeMarkers([det("o-0001", 1)], [det("o-0001", 1.04)], { tolerance: 0.05 }).matched).toBe(1);
    expect(mergeMarkers([det("o-0001", 1)], [det("o-0001", 1.01)], { tolerance: 0.005 }).matched).toBe(0);
  });

  test("tolerance also applies to dropping duplicates of manual markers", () => {
    const r = mergeMarkers([manual("o-m1", 1)], [det("o-0001", 1.04)], { tolerance: 0.05 });
    expect(summary(r.markers)).toEqual(["o-m1@1"]);
    expect(r.added).toEqual([]);
  });

  test("closest pairs match first: the nearer previous marker wins a single fresh marker", () => {
    const r = mergeMarkers([det("o-0001", 1.0), det("o-0002", 1.01)], [det("o-0009", 1.007)]);
    expect(summary(r.markers)).toEqual(["o-0002@1.007"]);
    expect(r.matched).toBe(1);
    expect(r.removed).toEqual(["o-0001"]);
  });

  test("matching is one-to-one: a second fresh marker near the same previous marker is added", () => {
    const r = mergeMarkers([det("o-0001", 1.0)], [det("o-0005", 1.004), det("o-0006", 1.012)]);
    expect(r.matched).toBe(1);
    expect(summary(r.markers)).toEqual(["o-0001@1.004", "o-0002@1.012"]);
    expect(r.added).toEqual(["o-0002"]);
  });

  test("equal distances go to the earlier previous time", () => {
    // Binary-exact times so both distances are exactly 2^-8.
    const r = mergeMarkers([det("o-0001", 1), det("o-0002", 1 + 2 ** -7)], [det("o-0003", 1 + 2 ** -8)]);
    expect(summary(r.markers)).toEqual([`o-0001@${1 + 2 ** -8}`]);
    expect(r.removed).toEqual(["o-0002"]);
  });

  test("equal distances at equal previous times go to the smaller code-unit id", () => {
    const r = mergeMarkers([det("o-0002", 1), det("o-0001", 1)], [det("o-0003", 1 + 2 ** -8)]);
    expect(summary(r.markers)).toEqual([`o-0001@${1 + 2 ** -8}`]);
    expect(r.removed).toEqual(["o-0002"]);
  });

  test("unmatched fresh markers are numbered after the highest numeric id of that prefix in previous", () => {
    const previous = [det("o-0004", 1), manual("o-0009", 2), det("o-0002", 3)];
    const r = mergeMarkers(previous, [det("o-0001", 5), det("o-0002", 6)]);
    expect(r.added.sort()).toEqual(["o-0010", "o-0011"]);
    expect(r.removed.sort()).toEqual(["o-0002", "o-0004"]);
    expect(r.markers.filter((m) => r.added.includes(m.id)).map((m) => m.time)).toEqual([5, 6]);
  });

  test("the highest id counts even when that previous marker is removed", () => {
    const r = mergeMarkers([det("o-0007", 1)], [det("o-0001", 9)]);
    expect(r.removed).toEqual(["o-0007"]);
    expect(r.added).toEqual(["o-0008"]);
  });

  test("ids like o-m123 are not numeric and are ignored for numbering", () => {
    const r = mergeMarkers([manual("o-m123", 1), det("o-0003", 2)], [det("o-0003", 2), det("o-0050", 8)]);
    expect(r.added).toEqual(["o-0004"]);
    const only = mergeMarkers([manual("o-m123", 1)], [det("o-0050", 8)]);
    expect(only.added).toEqual(["o-0001"]);
  });

  test("beats and onsets are numbered independently with their own prefix", () => {
    const previous = [det("o-0005", 1), det("b-0002", 1)];
    const r = mergeMarkers(previous, [det("o-0001", 10), det("b-0001", 11)]);
    expect(r.added.sort()).toEqual(["b-0003", "o-0006"]);
  });

  test("with an empty previous list new ids start at 0001 in time order", () => {
    const r = mergeMarkers([], [det("o-0042", 3), det("o-0007", 1), det("o-0001", 2)]);
    expect(r.added).toEqual(["o-0001", "o-0002", "o-0003"]);
    expect(r.markers.map((m) => m.time)).toEqual([1, 2, 3]);
    expect(r.markers.map((m) => m.id).sort()).toEqual(["o-0001", "o-0002", "o-0003"]);
    expect(r.markers.every((m) => m.origin === "detected")).toBe(true);
    expect(r.matched).toBe(0);
    expect(r.removed).toEqual([]);
  });

  test("new ids are zero-padded to at least four digits and grow past it", () => {
    expect(mergeMarkers([], [det("o-1", 1)]).added).toEqual(["o-0001"]);
    expect(mergeMarkers([det("o-9999", 1)], [det("o-1", 8)]).added).toEqual(["o-10000"]);
  });

  test("added ids never collide with ids in previous or in the result", () => {
    const previous = [det("o-0001", 1), det("o-0002", 2), manual("o-0003", 3)];
    const fresh = [det("o-0001", 1.001), det("o-0002", 5), det("o-0003", 6), det("o-0004", 7)];
    const r = mergeMarkers(previous, fresh);
    const all = r.markers.map((m) => m.id);
    expect(new Set(all).size).toBe(all.length);
    for (const id of r.added) expect(previous.map((m) => m.id)).not.toContain(id);
  });

  test("unmatched previous detected markers are dropped and listed in removed", () => {
    const r = mergeMarkers([det("o-0001", 1), det("o-0002", 2), det("b-0001", 3)], []);
    expect(r.markers).toEqual([]);
    expect(r.removed.sort()).toEqual(["b-0001", "o-0001", "o-0002"]);
    expect(r.matched).toBe(0);
  });

  test("the result is sorted by time, then by code-unit id", () => {
    const previous = [manual("o-b", 2), manual("o-a", 2), manual("o-z", 1)];
    const r = mergeMarkers(previous, [det("o-0001", 0.5), det("o-0002", 3)]);
    expect(r.markers.map((m) => m.time)).toEqual([0.5, 1, 2, 2, 3]);
    expect(r.markers.slice(2, 4).map((m) => m.id)).toEqual(["o-a", "o-b"]);
  });

  test("marker kinds never mix", () => {
    const previous = [det("b-0001", 1), det("o-0001", 2)];
    const fresh = [det("o-0001", 1.001), det("b-0001", 2.001)];
    const r = mergeMarkers(previous, fresh);
    expect(r.matched).toBe(0);
    expect(r.removed.sort()).toEqual(["b-0001", "o-0001"]);
    expect(r.added.sort()).toEqual(["b-0002", "o-0002"]);
    const kinds = Object.fromEntries(r.markers.map((m) => [m.id, m.kind]));
    expect(kinds["b-0002"]).toBe("beat");
    expect(kinds["o-0002"]).toBe("onset");
  });

  test("numeric ids beyond the safe-integer range keep counting in decimal", () => {
    const r = mergeMarkers([det("o-999999999999999999999", 1)], [det("o-x", 5)]);
    expect(r.added).toEqual(["o-1000000000000000000000"]);
    const s = mergeMarkers([det("o-9007199254740993", 1), det("o-9007199254740994", 2)], [det("o-x", 5)]);
    expect(s.added).toEqual(["o-9007199254740995"]);
  });

  test("inputs are not mutated", () => {
    const previous = Object.freeze([Object.freeze(det("o-0001", 1)), Object.freeze(manual("o-m1", 3))]);
    const fresh = Object.freeze([Object.freeze(det("o-0009", 1.004)), Object.freeze(det("o-0010", 7))]);
    const before = JSON.stringify([previous, fresh]);
    const r = mergeMarkers(previous, fresh);
    expect(JSON.stringify([previous, fresh])).toBe(before);
    expect(r.markers).not.toBe(previous);
    expect(r.matched).toBe(1);
  });
});

// ---------------------------------------------------------------------------

// 100 BPM until 10 s, then 128 BPM.
const grid = BeatGrid.fromTempo([{ startTime: 0.4, bpm: 100 }, { startTime: 10, bpm: 128 }], 30);
const beats: Marker[] = grid.times.map((time, i) => ({ id: `b-${i}`, kind: "beat", time, strength: 1, origin: "detected" }));
const onsets: Marker[] = [{ id: "o-snare", kind: "onset", time: 12.384, strength: 0.9, band: "mid", origin: "detected" }];
const recording = { name: "demo.wav", sha256: "abc", byteLength: 1, duration: 30 };
const beat128 = 60 / 128;

function bossChart(): Chart {
  return createChart(recording, {
    beats,
    onsets,
    cues: [
      { id: "slam", kind: "slam", at: { type: "onset", markerId: "o-snare" }, judged: true },
      { id: "warn", kind: "warning", at: { type: "cue", cueId: "slam" }, offsetBeats: -2, length: { until: { type: "cue", cueId: "slam" } } },
      { id: "fade", kind: "fade", at: { type: "onset", markerId: "o-snare" }, length: { beats: 4 } },
      { id: "flash", kind: "flash", at: { type: "time", time: 20 }, data: { color: "red" }, track: "fx" },
    ],
  });
}
const cueOf = (chart: Chart, id: string): Cue => chart.cues.find((c) => c.id === id)!;
const startOf = (chart: Chart, id: string) => compileChartOrThrow(chart).byId.get(id)!.start;
const withCue = (chart: Chart, cue: Cue): Chart => ({ ...chart, cues: chart.cues.map((c) => (c.id === cue.id ? cue : c)) });

describe("reanchor", () => {
  test("returns a new cue with the same id, kind, at, length and other fields; the input is untouched", () => {
    const chart = bossChart();
    const flash = cueOf(chart, "flash");
    const before = JSON.stringify(flash);
    const out = reanchor(flash, 22, compileChartOrThrow(chart));
    expect(out).not.toBe(flash);
    expect(JSON.stringify(flash)).toBe(before);
    expect(out).toMatchObject({ id: "flash", kind: "flash", track: "fx", at: { type: "time", time: 20 }, data: { color: "red" } });
    const fade = cueOf(chart, "fade");
    expect(reanchor(fade, 13, compileChartOrThrow(chart)).length).toEqual({ beats: 4 });
  });

  test("time anchor: keeps the anchor and sets offsetSeconds so the cue compiles at newStart", () => {
    const chart = bossChart();
    const out = reanchor(cueOf(chart, "flash"), 22.25, compileChartOrThrow(chart));
    expect(out.at).toEqual({ type: "time", time: 20 });
    expect(out.offsetSeconds).toBeCloseTo(2.25, 9);
    expect("offsetBeats" in out).toBe(false);
    expect(startOf(withCue(chart, out), "flash")).toBeCloseTo(22.25, 9);
  });

  test("onset anchor: the offset is measured from the marker's time in the chart", () => {
    const chart = bossChart();
    const out = reanchor(cueOf(chart, "slam"), 12.5, compileChartOrThrow(chart));
    expect(out.at).toEqual({ type: "onset", markerId: "o-snare" });
    expect(out.offsetSeconds).toBeCloseTo(0.116, 9);
    expect(out.judged).toBe(true);
    expect(startOf(withCue(chart, out), "slam")).toBeCloseTo(12.5, 9);
  });

  test("beat anchor: the offset is measured from the beat marker's time", () => {
    const chart = bossChart();
    const marker = beats[10]!;
    const cue: Cue = { id: "tick", kind: "tick", at: { type: "beat", markerId: marker.id } };
    const withTick: Chart = { ...chart, cues: [...chart.cues, cue] };
    const out = reanchor(cue, marker.time - 0.3, compileChartOrThrow(withTick));
    expect(out.at).toEqual({ type: "beat", markerId: marker.id });
    expect(out.offsetSeconds).toBeCloseTo(-0.3, 9);
    expect(startOf({ ...chart, cues: [...chart.cues, out] }, "tick")).toBeCloseTo(marker.time - 0.3, 9);
  });

  test("cue anchor, start edge: measured from the referenced cue's start (zero offsetBeats uses the seconds branch)", () => {
    const chart = bossChart();
    const cue: Cue = { id: "echo", kind: "echo", at: { type: "cue", cueId: "slam" }, offsetBeats: 0 };
    const full: Chart = { ...chart, cues: [...chart.cues, cue] };
    const out = reanchor(cue, 12.384 + 0.5, compileChartOrThrow(full));
    expect(out.offsetBeats).toBe(0);
    expect(out.offsetSeconds).toBeCloseTo(0.5, 9);
    expect(startOf({ ...chart, cues: [...chart.cues, out] }, "echo")).toBeCloseTo(12.884, 9);
  });

  test("cue anchor, end edge: measured from the referenced cue's end", () => {
    const chart = bossChart();
    const fadeEnd = 12.384 + 4 * beat128;
    const cue: Cue = { id: "after", kind: "after", at: { type: "cue", cueId: "fade", edge: "end" } };
    const full: Chart = { ...chart, cues: [...chart.cues, cue] };
    const out = reanchor(cue, fadeEnd + 1, compileChartOrThrow(full));
    expect(out.at).toEqual({ type: "cue", cueId: "fade", edge: "end" });
    expect(out.offsetSeconds).toBeCloseTo(1, 9);
    expect(startOf({ ...chart, cues: [...chart.cues, out] }, "after")).toBeCloseTo(fadeEnd + 1, 9);
  });

  test("seconds branch: the original offsetBeats stays and offsetSeconds absorbs the rest (needs no grid math when beats are 0)", () => {
    const chart = bossChart();
    const base: Cue = { id: "x", kind: "x", at: { type: "time", time: 20 }, offsetBeats: 0, offsetSeconds: 1 };
    const full: Chart = { ...chart, cues: [...chart.cues, base] };
    const out = reanchor(base, 21.5, compileChartOrThrow(full));
    expect(out.offsetBeats).toBe(0);
    expect(out.offsetSeconds).toBeCloseTo(1.5, 9);
  });

  test("an offsetSeconds of exactly 0 is left absent when the original had none", () => {
    const chart = bossChart();
    const flash = cueOf(chart, "flash");
    const out = reanchor(flash, 20, compileChartOrThrow(chart));
    expect("offsetSeconds" in out).toBe(false);
    expect(startOf(withCue(chart, out), "flash")).toBeCloseTo(20, 9);
  });

  test("an offsetSeconds of exactly 0 is kept when the original cue had the key", () => {
    const chart = bossChart();
    const flash: Cue = { ...cueOf(chart, "flash"), offsetSeconds: 1 };
    const out = reanchor(flash, 20, compileChartOrThrow(withCue(chart, flash)));
    expect(out.offsetSeconds).toBe(0);
  });

  test("non-zero offsetBeats with a grid: offsetSeconds is kept and offsetBeats becomes the beat distance from the anchor", () => {
    const chart = bossChart();
    const warn = cueOf(chart, "warn");
    const T = 11;
    const out = reanchor(warn, T, compileChartOrThrow(chart));
    expect(out.at).toEqual({ type: "cue", cueId: "slam" });
    expect(out.length).toEqual({ until: { type: "cue", cueId: "slam" } });
    expect(out.offsetSeconds ?? 0).toBe(0);
    expect(out.offsetBeats).toBeCloseTo(grid.beatAt(T) - grid.beatAt(12.384), 9);
    expect(startOf(withCue(chart, out), "warn")).toBeCloseTo(T, 9);
  });

  test("the brief example: moving the onset marker later moves both cues by the beat map", () => {
    const chart = bossChart();
    const T = 11.2;
    const out = reanchor(cueOf(chart, "warn"), T, compileChartOrThrow(chart));
    const edited = withCue(chart, out);
    expect(startOf(edited, "warn")).toBeCloseTo(T, 9);

    edited.onsets = [{ ...onsets[0]!, time: 12.5 }];
    const moved = compileChartOrThrow(edited);
    expect(moved.byId.get("slam")!.start).toBe(12.5);
    expect(moved.byId.get("warn")!.start).toBeCloseTo(grid.timeAt(grid.beatAt(12.5) + out.offsetBeats!), 9);
    expect(moved.byId.get("warn")!.start).toBeGreaterThan(T);
    expect(moved.byId.get("warn")!.end).toBe(12.5);
  });

  test("with offsetBeats and offsetSeconds, the seconds are kept and the beats absorb the move", () => {
    const chart = bossChart();
    const cue: Cue = { id: "x", kind: "x", at: { type: "time", time: 20 }, offsetBeats: 1, offsetSeconds: 0.25 };
    const full: Chart = { ...chart, cues: [...chart.cues, cue] };
    const out = reanchor(cue, 25, compileChartOrThrow(full));
    expect(out.offsetSeconds).toBe(0.25);
    expect(out.offsetBeats).toBeCloseTo(grid.beatAt(25 - 0.25) - grid.beatAt(20), 9);
    expect(startOf({ ...chart, cues: [...chart.cues, out] }, "x")).toBeCloseTo(25, 9);
  });

  test("a move across the tempo change still lands on newStart", () => {
    const chart = bossChart();
    const cue: Cue = { id: "x", kind: "x", at: { type: "time", time: 8 }, offsetBeats: 2 };
    const full: Chart = { ...chart, cues: [...chart.cues, cue] };
    const out = reanchor(cue, 14, compileChartOrThrow(full));
    expect(startOf({ ...chart, cues: [...chart.cues, out] }, "x")).toBeCloseTo(14, 9);
  });

  test("subdivision rounds offsetBeats to the nearest 1/n and the cue lands on that grid position", () => {
    const chart = bossChart();
    const cue: Cue = { id: "x", kind: "x", at: { type: "time", time: 20 }, offsetBeats: 1 };
    const full: Chart = { ...chart, cues: [...chart.cues, cue] };
    const raw = grid.beatAt(20.9) - grid.beatAt(20); // about 1.92 beats
    const out = reanchor(cue, 20.9, compileChartOrThrow(full), { subdivision: 4 });
    expect(out.offsetBeats).toBeCloseTo(Math.round(raw * 4) / 4, 9);
    expect(out.offsetBeats).toBeCloseTo(2, 9);
    expect(startOf({ ...chart, cues: [...chart.cues, out] }, "x")).toBeCloseTo(grid.timeAt(grid.beatAt(20) + 2), 9);
  });

  test("subdivision 2 rounds to halves", () => {
    const chart = bossChart();
    const cue: Cue = { id: "x", kind: "x", at: { type: "time", time: 20 }, offsetBeats: 1 };
    const full: Chart = { ...chart, cues: [...chart.cues, cue] };
    // 0.7 s after 20 s is about 1.49 beats at 128 BPM, which rounds to 1.5.
    const out = reanchor(cue, 20.7, compileChartOrThrow(full), { subdivision: 2 });
    expect(out.offsetBeats).toBeCloseTo(1.5, 9);
  });

  test("throws when the anchor marker is missing", () => {
    const chart = bossChart();
    const compiled = compileChartOrThrow(chart);
    expect(() => reanchor({ id: "x", kind: "x", at: { type: "onset", markerId: "o-snare" } }, 5, compiled)).not.toThrow();
    expect(() => reanchor({ id: "x", kind: "x", at: { type: "onset", markerId: "nope" } }, 5, compiled)).toThrow(Error);
    expect(() => reanchor({ id: "x", kind: "x", at: { type: "beat", markerId: "nope" }, offsetBeats: 1 }, 5, compiled)).toThrow(Error);
  });

  test("throws when the anchor cue is missing", () => {
    const compiled = compileChartOrThrow(bossChart());
    expect(() => reanchor({ id: "x", kind: "x", at: { type: "cue", cueId: "slam" } }, 5, compiled)).not.toThrow();
    expect(() => reanchor({ id: "x", kind: "x", at: { type: "cue", cueId: "ghost" } }, 5, compiled)).toThrow(Error);
    expect(() => reanchor({ id: "x", kind: "x", at: { type: "cue", cueId: "ghost", edge: "end" }, offsetBeats: -1 }, 5, compiled)).toThrow(Error);
  });
});

