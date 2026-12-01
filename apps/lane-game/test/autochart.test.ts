import { createChart, describeRecording, type Chart, type CompiledCue, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import bundled from "../src/song.chart.json" with { type: "json" };
import { autoChart } from "../src/autochart.ts";
import { LANES, loadSong } from "../src/lanes.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number, band: Marker["band"], strength = 1): Marker => ({ id, kind: "onset", time, strength, band, origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 60 };

/** 120 BPM for 64 beats from 0 s, with a kick on every beat and a hat on every off-beat. */
function grooveChart(): Chart {
  const beats = Array.from({ length: 64 }, (_, i) => beat(`b-${i}`, i * 0.5));
  const onsets = beats.flatMap((b, i) => [onset(`k-${i}`, b.time + 0.004, "low"), onset(`h-${i}`, b.time + 0.252, "high", 0.6)]);
  return createChart(rec, { beats, onsets });
}

/** Rules every generated chart keeps, so it is playable. */
function expectPlayable(notes: CompiledCue[], grid: { beatAt(t: number): number }): void {
  const slots = new Set<string>();
  for (const n of notes) {
    // Every note starts on a half beat.
    const b = grid.beatAt(n.start) * 2;
    expect(Math.abs(b - Math.round(b))).toBeLessThan(1e-6);
    // One note per lane per moment.
    const key = `${n.lane}@${n.start.toFixed(4)}`;
    expect(slots.has(key)).toBe(false);
    slots.add(key);
  }
  // Nothing else lands in a lane while it holds.
  for (const h of notes.filter((n) => n.kind === "hold")) {
    expect(notes.some((n) => n !== h && n.lane === h.lane && n.start >= h.start - 1e-6 && n.start <= h.end + 1e-6)).toBe(false);
  }
}

describe("autoChart", () => {
  it("puts a note on drum hits, kicks in the middle lanes and hats on the outside, with holds", () => {
    const song = loadSong(autoChart(grooveChart()));
    expect(song.ok).toBe(true);
    expectPlayable(song.notes, song.compiled.grid!);
    const lanesOf = (beatPart: 0 | 0.5) => new Set(song.notes.filter((n) => n.kind === "tap" && (song.compiled.grid!.beatAt(n.start) % 1) === beatPart).map((n) => n.lane));
    for (const l of lanesOf(0)) expect([LANES[2], LANES[3], LANES[4]]).toContain(l);
    for (const l of lanesOf(0.5)) expect([LANES[0], LANES[6]]).toContain(l);
    expect(song.notes.some((n) => n.kind === "hold")).toBe(true);
  });

  it("leaves the first two beats empty as a lead-in", () => {
    const song = loadSong(autoChart(grooveChart()));
    expect(Math.min(...song.notes.map((n) => n.start))).toBeGreaterThanOrEqual(1);
  });
});

describe("bundled song chart", () => {
  const chart = bundled as Chart;

  it("is playable, uses all seven lanes and has holds", () => {
    const song = loadSong(chart);
    expect(song.ok).toBe(true);
    expectPlayable(song.notes, song.compiled.grid!);
    expect(new Set(song.notes.map((n) => n.lane))).toEqual(new Set(LANES));
    expect(song.notes.length).toBeGreaterThanOrEqual(150);
    expect(song.notes.filter((n) => n.kind === "hold").length).toBeGreaterThanOrEqual(4);
  });

  it("references the song file the game plays", async () => {
    const bytes = new Uint8Array(readFileSync(new URL("../public/music/4.35.flac", import.meta.url).pathname));
    const ref = await describeRecording("4.35.flac", bytes, chart.recording.duration);
    expect(chart.recording.sha256).toBe(ref.sha256);
  });
});

/** Node's fs, reached without Node type declarations (the app's tsconfig is browser-only). */
function readFileSync(path: string): Uint8Array {
  const proc = (globalThis as { process?: { getBuiltinModule(id: string): unknown } }).process!;
  return (proc.getBuiltinModule("node:fs") as { readFileSync(path: string): Uint8Array }).readFileSync(path);
}
