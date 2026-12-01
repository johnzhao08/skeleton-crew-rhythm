import { placeHit } from "@skeleton-crew/editor";
import { createChart, CueTimeline, describeRecording, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import bundled from "../src/encounter.chart.json" with { type: "json" };
import { FIGHT } from "../src/game.ts";
import { bossPose } from "../src/visuals.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 };

describe("fight settings", () => {
  it("parries with the arrow keys and WASD, leaving Space for the tap test", () => {
    expect(FIGHT.keyLanes).toEqual({
      ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
      ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    });
  });

  it("winds a slam up two beats before it lands, worth 15 damage by default", () => {
    const base = createChart(rec, { beats: Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)), onsets: [onset("o-snare", 12.384)] });
    const song = FIGHT.load(placeHit(base, FIGHT.plugin, { at: { type: "onset", markerId: "o-snare" }, lane: "left" }).chart);
    expect(FIGHT.damage(song.notes[0]!)).toBe(15);
    const tl = new CueTimeline(song.compiled.cues);
    expect(bossPose(tl, 11)).toMatchObject({ state: "idle" });
    expect(bossPose(tl, 11.884)).toMatchObject({ state: "windup", direction: "left", progress: expect.closeTo(0.5, 6) });
    expect(bossPose(tl, 12.534)).toMatchObject({ state: "strike", progress: expect.closeTo(0.5, 6) });
    expect(bossPose(tl, 12.7).state).toBe("idle");
  });
});

/** Node's fs, reached without Node type declarations (the app's tsconfig is browser-only). */
function readFileSync(path: string): Uint8Array {
  const proc = (globalThis as { process?: { getBuiltinModule(id: string): unknown } }).process!;
  return (proc.getBuiltinModule("node:fs") as { readFileSync(path: string): Uint8Array }).readFileSync(path);
}

describe("bundled encounter chart", () => {
  const chart = bundled as Chart;
  const song = FIGHT.load(chart);

  it("is valid, with every slam on a detected onset and its warning two beats earlier on the beat map", () => {
    expect(song.ok).toBe(true);
    const grid = song.compiled.grid!;
    for (const slam of song.notes) {
      expect(chart.cues.find((c) => c.id === slam.id)!.at.type).toBe("onset");
      const warning = song.compiled.cues.find((c) => c.kind === "warning" && Math.abs(c.end - slam.start) < 1e-9)!;
      expect(grid.beatAt(slam.start) - grid.beatAt(warning.start)).toBeCloseTo(2, 6);
    }
  });

  it("sends at least 60 attacks, from all four directions", () => {
    expect(song.notes.length).toBeGreaterThanOrEqual(60);
    expect(new Set(song.targets.map((t) => t.lane))).toEqual(new Set(["up", "down", "left", "right"]));
  });

  it("references the song file the fight plays", async () => {
    const bytes = new Uint8Array(readFileSync(new URL("../public/music/the-9th-circle.flac", import.meta.url).pathname));
    const ref = await describeRecording("the-9th-circle.flac", bytes, chart.recording.duration);
    expect(chart.recording.sha256).toBe(ref.sha256);
  });
});
