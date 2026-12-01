import { placeHit } from "@skeleton-crew/editor";
import { createChart, CueTimeline, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { FIGHT, type Direction } from "../src/game.ts";
import type { Score } from "@skeleton-crew/game";
import { attacksAt, beatPulse, damageTaken, fightGrade, OUTRO_MS, outroProgress, shards } from "../src/visuals.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 };
const base = () =>
  createChart(rec, { beats: Array.from({ length: 13 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)), onsets: [onset("o1", 12), onset("o2", 12.5)] });

/** Slams on the given onsets, from the given sides. */
const withSlams = (chart: Chart, slams: [string, Direction][]) =>
  slams.reduce((c, [markerId, lane]) => placeHit(c, FIGHT.plugin, { at: { type: "onset", markerId }, lane }).chart, chart);

describe("attacksAt", () => {
  // Two snares one beat apart, each with a two-beat windup, so the windups overlap from 11.5 s to 12 s.
  const enc = FIGHT.load(withSlams(base(), [["o1", "left"], ["o2", "right"]]));
  const tl = new CueTimeline(enc.compiled.cues);

  it("lists every attack winding up at once, in slam order, with its direction and progress", () => {
    const a = attacksAt(tl, 11.75);
    expect(a.map((x) => [x.id, x.direction, x.state])).toEqual([
      ["slam1", "left", "windup"],
      ["slam2", "right", "windup"],
    ]);
    expect(a[0]!.progress).toBeCloseTo(0.75, 6);
    expect(a[1]!.progress).toBeCloseTo(0.25, 6);
  });

  it("strikes for 300 ms after each slam while the next one still winds up", () => {
    const a = attacksAt(tl, 12.15);
    expect(a.map((x) => [x.id, x.state])).toEqual([["slam1", "strike"], ["slam2", "windup"]]);
    expect(a[0]!.progress).toBeCloseTo(0.5, 6);
  });

  it("is empty before any windup and after the last strike, and the same after a seek", () => {
    expect(attacksAt(tl, 10.5)).toEqual([]);
    expect(attacksAt(tl, 13)).toEqual([]);
    const at = attacksAt(tl, 11.8);
    attacksAt(tl, 25);
    expect(attacksAt(tl, 11.8)).toEqual(at);
  });
});

describe("beatPulse", () => {
  const grid = FIGHT.load(base()).compiled.grid!;

  it("is 1 on a beat and decays to 0 before the next one", () => {
    expect(beatPulse(grid, 11)).toBeCloseTo(1, 6);
    expect(beatPulse(grid, 11.25)).toBeLessThan(0.2);
    expect(beatPulse(grid, 11.25)).toBeGreaterThanOrEqual(0);
    expect(beatPulse(grid, 11.05)).toBeGreaterThan(beatPulse(grid, 11.2));
  });

  it("is 0 with no beat map", () => {
    expect(beatPulse(null, 11)).toBe(0);
  });
});

describe("outroProgress", () => {
  it("runs from 0 to 1 over the outro and holds at 1 after it", () => {
    expect(outroProgress(1000, 1000)).toBe(0);
    expect(outroProgress(1000, 1000 + OUTRO_MS / 2)).toBeCloseTo(0.5, 6);
    expect(outroProgress(1000, 1000 + OUTRO_MS * 3)).toBe(1);
    expect(outroProgress(1000, 900)).toBe(0);
  });
});

describe("shards", () => {
  it("breaks a block into the same pieces every time, flying outward from its centre", () => {
    const a = shards(5);
    expect(a).toEqual(shards(5));
    expect(a.length).toBe(16);
    for (const p of a) expect(Math.hypot(p.vx, p.vy)).toBeGreaterThan(0);
  });
});

describe("damage taken and the fight grade", () => {
  /** A finished fight where the boss took `dealt` of `max` damage. */
  const fight = (dealt: number, outcome: Score["outcome"], max = 1000): Score => ({
    ...FIGHT.newScore([max]),
    foe: { hp: max - dealt, max },
    outcome,
  });

  it("counts the damage the boss has taken so far", () => {
    expect(damageTaken(fight(0, "playing"))).toBe(0);
    expect(damageTaken(fight(372, "playing"))).toBe(372);
  });

  it("grades a win by the share of the most damage the boss could take", () => {
    const cases: [number, string][] = [
      [1000, "S"], [950, "S"], [949, "A+"], [900, "A+"], [850, "A"], [800, "A-"],
      [750, "B+"], [700, "B"], [650, "B-"], [649, "C+"],
    ];
    for (const [dealt, letter] of cases) expect(fightGrade(fight(dealt, "won")), `${dealt}`).toBe(letter);
  });

  it("gives every win at least a C+, even one that barely scratched the boss", () => {
    expect(fightGrade(fight(0, "won"))).toBe("C+");
  });

  it("gives no letter when the player falls, or before the fight is won", () => {
    expect(fightGrade(fight(1000, "lost"))).toBeNull();
    expect(fightGrade(fight(1000, "playing"))).toBeNull();
  });
});
