import { describeRecording, type Chart, type CompiledCue } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import bundled from "../src/song.chart.json" with { type: "json" };
import { NIGHT_LANES } from "../src/game.ts";

describe("Night Lanes settings", () => {
  it("plays seven lanes on S D F Space J K L, left to right", () => {
    expect(NIGHT_LANES.keyLanes).toEqual({ KeyS: "l1", KeyD: "l2", KeyF: "l3", Space: "l4", KeyJ: "l5", KeyK: "l6", KeyL: "l7" });
  });
});

/** Node's fs, reached without Node type declarations (the app's tsconfig is browser-only). */
function readFileSync(path: string): Uint8Array {
  const proc = (globalThis as { process?: { getBuiltinModule(id: string): unknown } }).process!;
  return (proc.getBuiltinModule("node:fs") as { readFileSync(path: string): Uint8Array }).readFileSync(path);
}

describe("bundled song chart", () => {
  const chart = bundled as Chart;
  const song = NIGHT_LANES.load(chart);

  it("is playable: notes on half beats, one per lane per moment, nothing in a lane while it holds", () => {
    expect(song.ok).toBe(true);
    const grid = song.compiled.grid!;
    const seen = new Set<string>();
    for (const n of song.notes) {
      expect(Math.abs(grid.beatAt(n.start) * 2 - Math.round(grid.beatAt(n.start) * 2))).toBeLessThan(1e-6);
      expect(seen.has(`${n.lane}@${n.start.toFixed(4)}`)).toBe(false);
      seen.add(`${n.lane}@${n.start.toFixed(4)}`);
    }
    const holds = song.notes.filter((n: CompiledCue) => n.kind === "hold");
    for (const h of holds) expect(song.notes.some((n) => n !== h && n.lane === h.lane && n.start >= h.start - 1e-6 && n.start <= h.end + 1e-6)).toBe(false);
  });

  it("uses all seven lanes, with at least 150 notes and 4 holds", () => {
    expect(new Set(song.notes.map((n) => n.lane)).size).toBe(7);
    expect(song.notes.length).toBeGreaterThanOrEqual(150);
    expect(song.notes.filter((n) => n.kind === "hold").length).toBeGreaterThanOrEqual(4);
  });

  it("references the song file the game plays", async () => {
    const bytes = new Uint8Array(readFileSync(new URL("../public/music/4.35.flac", import.meta.url).pathname));
    expect(chart.recording.sha256).toBe((await describeRecording("4.35.flac", bytes, chart.recording.duration)).sha256);
  });
});
