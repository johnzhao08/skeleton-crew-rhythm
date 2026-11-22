import { describe, expect, test } from "vitest";
import type { Marker } from "../src/analysis/markers.ts";
import { compileChart, compileChartOrThrow } from "../src/chart/compile.ts";
import { createChart, matchRecording, parseChart, serializeChart, sha256Hex } from "../src/chart/serialize.ts";
import type { Chart } from "../src/chart/types.ts";
import { BeatGrid } from "../src/tempo/beatGrid.ts";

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
