import { createChart, type Chart, type CompiledCue } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { defineGame } from "../src/index.ts";
import { beat, LANES, onset, rec } from "./helpers.ts";

const game = defineGame(LANES);

/** 120 BPM for 64 beats from 0 s, a kick on every beat and a hat on every off-beat. */
function groove(): Chart {
  const beats = Array.from({ length: 64 }, (_, i) => beat(`b-${i}`, i * 0.5));
  const onsets = beats.flatMap((b, i) => [onset(`k-${i}`, b.time + 0.004, "low"), onset(`h-${i}`, b.time + 0.252, "high", 0.6)]);
  return createChart(rec, { beats, onsets });
}

function expectPlayable(notes: CompiledCue[], grid: { beatAt(t: number): number }): void {
  const slots = new Set<string>();
  for (const n of notes) {
    const b = grid.beatAt(n.start) * 2;
    expect(Math.abs(b - Math.round(b))).toBeLessThan(1e-6);
    const key = `${n.lane}@${n.start.toFixed(4)}`;
    expect(slots.has(key)).toBe(false);
    slots.add(key);
  }
  for (const h of notes.filter((n) => n.kind === "hold")) {
    expect(notes.some((n) => n !== h && n.lane === h.lane && n.start >= h.start - 1e-6 && n.start <= h.end + 1e-6)).toBe(false);
  }
}

describe("autoChart", () => {
  it("puts a note on each half-beat with a drum hit, laned by the drum's band, plus holds", () => {
    const song = game.load(game.autoChart(groove()));
    expect(song.ok).toBe(true);
    expectPlayable(song.notes, song.compiled.grid!);
    const lanesOn = (part: number) => new Set(song.notes.filter((n) => n.kind === "note" && song.compiled.grid!.beatAt(n.start) % 1 === part).map((n) => n.lane));
    for (const l of lanesOn(0)) expect(["l3", "l4", "l5"]).toContain(l);
    for (const l of lanesOn(0.5)) expect(["l1", "l7"]).toContain(l);
    expect(song.notes.filter((n) => n.kind === "hold").map((n) => n.lane)).toEqual(["l2", "l6", "l2", "l6"]);
  });

  it("leaves the lead-in beats empty", () => {
    expect(Math.min(...game.load(game.autoChart(groove())).notes.map((n) => n.start))).toBeGreaterThanOrEqual(1);
  });

  it("throws for a game with no autochart settings", () => {
    expect(() => defineGame({ ...LANES, autochart: undefined }).autoChart(groove())).toThrow(/autochart/);
  });
});
