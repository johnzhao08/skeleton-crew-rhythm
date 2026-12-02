import { describeRecording, type Chart, type CompiledCue } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import dramaChart from "../src/drama.chart.json" with { type: "json" };
import songChart from "../src/song.chart.json" with { type: "json" };
import { NIGHT_LANES } from "../src/game.ts";
import { BUNDLED } from "../src/tracks.ts";

/** Node's fs, reached without Node type declarations (the app's tsconfig is browser-only). */
function readFileSync(path: string): Uint8Array {
  const proc = (globalThis as { process?: { getBuiltinModule(id: string): unknown } }).process!;
  return (proc.getBuiltinModule("node:fs") as { readFileSync(path: string): Uint8Array }).readFileSync(path);
}

describe("bundled tracks", () => {
  it("lists 4.35 first, with its credit and Night theme", () => {
    const t = BUNDLED[0]!;
    expect(BUNDLED).toHaveLength(2);
    expect({ id: t.id, title: t.title, artist: t.artist, file: t.file, theme: t.theme, creditHref: t.creditHref }).toEqual({
      id: "435", title: "4.35", artist: "sdacfn", file: "4.35.flac", theme: "night", creditHref: "https://opengameart.org/content/435",
    });
    expect(t.chart).toEqual(songChart);
  });

  it("lists Drama second, with its credit and Ember theme", () => {
    const t = BUNDLED[1]!;
    expect({ id: t.id, title: t.title, artist: t.artist, file: t.file, theme: t.theme, creditHref: t.creditHref }).toEqual({
      id: "drama", title: "Drama", artist: "Tricks & Traps", file: "drama.flac", theme: "ember",
      creditHref: "https://opengameart.org/content/free-rhythm-game-music-pack-2",
    });
    expect(t.chart).toEqual(dramaChart);
  });

  it("gives the two tracks different ids and themes", () => {
    expect(BUNDLED[0]!.id).not.toBe(BUNDLED[1]!.id);
    expect(BUNDLED[0]!.theme).not.toBe(BUNDLED[1]!.theme);
  });
});

describe("Drama chart", () => {
  const chart = dramaChart as Chart;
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
    const bytes = new Uint8Array(readFileSync(new URL("../public/music/drama.flac", import.meta.url).pathname));
    expect(chart.recording.sha256).toBe((await describeRecording("drama.flac", bytes, chart.recording.duration)).sha256);
  });

  it("runs at 130 BPM, within 1 BPM", () => {
    const times = song.compiled.grid!.times;
    const gaps = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b);
    const median = gaps.length % 2 ? gaps[(gaps.length - 1) / 2]! : (gaps[gaps.length / 2 - 1]! + gaps[gaps.length / 2]!) / 2;
    expect(Math.abs(60 / median - 130)).toBeLessThanOrEqual(1);
  });
});
