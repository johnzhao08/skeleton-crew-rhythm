import { placeHit } from "@skeleton-crew/editor";
import { createChart, CueTimeline, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { FIGHT, type Direction } from "../src/game.ts";
import type { Score } from "@skeleton-crew/game";
import bundled from "../src/encounter.chart.json" with { type: "json" };
import { attacksAt, beatPulse, bossClock, bossMoves, bossPlace, bossSplits, damageTaken, edgeWave, fightGrade, launchAt, MERGE, OUTRO_MS, outroProgress, piecesAt, shards, splitFor, spring, WAVE_LIFE, wavesAt } from "../src/visuals.ts";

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

// Beats every 0.5 s from 10 s; a slam's warning starts two beats (1 s) before it.
const moveChart = () =>
  createChart(rec, {
    beats: Array.from({ length: 13 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)),
    onsets: [onset("o1", 12), onset("o2", 12.5), onset("o3", 13.5), onset("o4", 14)],
  });
const tl = (slams: [string, Direction][]) => new CueTimeline(FIGHT.load(withSlams(moveChart(), slams)).compiled.cues);
/** Slams at 12 s left, 12.5 s right, 13.5 s right, 14 s up. */
const fight = tl([["o1", "left"], ["o2", "right"], ["o3", "right"], ["o4", "up"]]);

describe("boss movement", () => {

  it("moves only when the next slam comes from a different side, starting from the top", () => {
    const moves = bossMoves(fight);
    expect(moves.map((m) => [m.from, m.to])).toEqual([["up", "left"], ["left", "right"], ["right", "up"]]);
  });

  it("leaves when that slam's warning starts, but not before the slam it is still throwing has struck", () => {
    const [toLeft, toRight, toUp] = bossMoves(fight);
    expect(toLeft!.at).toBeCloseTo(11, 6); // warning for 12 s starts at 11 s
    expect(toRight!.at).toBeCloseTo(12, 6); // warning starts 11.5 s, but the left slam strikes at 12 s
    expect(toUp!.at).toBeCloseTo(13.5, 6); // warning starts 13 s, the right slam strikes at 13.5 s
  });

  it("lands every move before the slam it moved for", () => {
    const moves = bossMoves(fight);
    const targets = [12, 12.5, 14];
    moves.forEach((m, i) => {
      expect(m.dur).toBeGreaterThan(0);
      expect(m.at + m.dur).toBeLessThan(targets[i]!);
    });
  });

  it("does not move for a slam on the side it already holds", () => {
    expect(bossMoves(tl([["o1", "up"], ["o2", "up"]]))).toEqual([]);
  });

  it("never makes a zero-length hop for two slams at once on different sides", () => {
    for (const m of bossMoves(tl([["o1", "left"], ["o1", "right"], ["o3", "down"]]))) expect(m.dur).toBeGreaterThan(0.05);
  });

  it("places the boss from song time alone: resting, mid-hop, then landed, the same after a seek", () => {
    const moves = bossMoves(fight);
    expect(bossPlace(moves, 10.5)).toEqual({ from: "up", to: "up", k: 1, landedAt: null });
    const mid = bossPlace(moves, 11 + moves[0]!.dur / 2);
    expect([mid.from, mid.to]).toEqual(["up", "left"]);
    expect(mid.k).toBeGreaterThan(0);
    expect(mid.k).toBeLessThan(1);
    const landed = bossPlace(moves, 11.9);
    expect(landed).toEqual({ from: "up", to: "left", k: 1, landedAt: 11 + moves[0]!.dur });
    bossPlace(moves, 20);
    expect(bossPlace(moves, 11.9)).toEqual(landed);
    expect(bossPlace(moves, 20).to).toBe("up");
  });
});

describe("spring", () => {
  it("starts at 0, overshoots past 1 on the way, and settles exactly on 1", () => {
    expect(spring(-1)).toBe(0);
    expect(spring(0)).toBeCloseTo(0, 9);
    expect(spring(1)).toBe(1);
    expect(spring(3)).toBe(1);
    const peak = Math.max(...Array.from({ length: 99 }, (_, i) => spring((i + 1) / 100)));
    expect(peak).toBeGreaterThan(1.05);
  });
});

describe("edge waves", () => {
  it("are flat before the landing and after the wave ends", () => {
    expect(edgeWave(-0.01, 12, 0.5).every((x) => x === 0)).toBe(true);
    expect(edgeWave(WAVE_LIFE, 12, 0.5).every((x) => x === 0)).toBe(true);
    expect(edgeWave(WAVE_LIFE, 12, 0.5).length).toBe(12);
  });

  it("start next to the boss and spread outward along the edge", () => {
    const early = edgeWave(0.05, 12, 0.5);
    expect(early[5]!).toBeGreaterThan(0);
    expect(early[0]).toBe(0);
    expect(early[11]).toBe(0);
    const sideways = edgeWave(0.05, 12, 0);
    expect(sideways[0]!).toBeGreaterThan(0);
    expect(sideways[11]).toBe(0);
  });

  it("bounce: some block springs out past its full length", () => {
    let peak = 0;
    for (let a = 0; a < WAVE_LIFE; a += 0.005) peak = Math.max(peak, ...edgeWave(a, 12, 0.5));
    expect(peak).toBeGreaterThan(1.05);
  });

  it("are sent once per attack the boss throws, starting as that attack leaves it", () => {
    const moves = bossMoves(fight);
    const land = moves[0]!.at + moves[0]!.dur;
    // The left slam leaves the boss as it lands on the left.
    expect(wavesAt(fight, moves, land - 0.01).map((w) => w.side)).not.toContain("left");
    expect(wavesAt(fight, moves, land + 0.1)).toContainEqual({ side: "left", age: expect.closeTo(0.1, 6) });
    expect(wavesAt(fight, moves, land + WAVE_LIFE + 0.01).map((w) => w.side)).not.toContain("left");
  });

  it("send two waves for two attacks from the same side, one as each attack leaves", () => {
    const moves = bossMoves(fight);
    // Right slams at 12.5 s (leaves when the boss lands on the right) and 13.5 s (leaves at its warning, 12.5 s).
    const land = moves[1]!.at + moves[1]!.dur;
    const right = (t: number) => wavesAt(fight, moves, t).filter((w) => w.side === "right").map((w) => w.age);
    expect(right(land + 0.05)).toEqual([expect.closeTo(0.05, 6)]);
    expect(right(12.6)).toEqual([expect.closeTo(12.6 - land, 6), expect.closeTo(0.1, 6)]);
    expect(right(12.5 + WAVE_LIFE + 0.01)).toEqual([]);
  });

  it("send no wave for an attack that comes in from the screen edge", () => {
    // Two slams at once: the boss stands on one side; the other attack is not thrown by it.
    const both = tl([["o1", "left"], ["o1", "right"]]);
    const moves = bossMoves(both);
    const sides = new Set<string>();
    for (let t = 10; t < 14; t += 0.02) for (const w of wavesAt(both, moves, t)) sides.add(w.side);
    expect(sides.size).toBe(1);
    expect(sides.has(bossPlace(moves, 12).to)).toBe(true);
  });
});

describe("attacks launch from the boss", () => {
  const moves = bossMoves(fight);
  const windupOf = (t: number, id: string) => attacksAt(fight, t).find((a) => a.id === id)!;

  it("give each attack its slam time and warning start", () => {
    const a = windupOf(11.75, "slam2");
    expect(a.at).toBeCloseTo(12.5, 6);
    expect(a.from).toBeCloseTo(11.5, 6);
  });

  it("start the moment the boss has landed on that side, when it arrives after the warning starts", () => {
    // The right slam's warning starts at 11.5 s, but the boss only leaves the left side at 12 s.
    const toRight = moves[1]!;
    expect(launchAt(moves, windupOf(11.75, "slam2"))).toBeCloseTo(toRight.at + toRight.dur, 6);
  });

  it("count the boss as on the slam's side even when it hops away the instant the slam strikes", () => {
    // The left slam (12 s) leaves as the boss lands on the left; the boss leaves for the right at 12 s.
    const toLeft = moves[0]!;
    expect(launchAt(moves, windupOf(11.75, "slam1"))).toBeCloseTo(toLeft.at + toLeft.dur, 6);
  });

  it("start with the warning when the boss is already on that side", () => {
    // The second right slam (13.5 s) warns from 12.5 s; the boss has stood on the right since about 12.3 s.
    expect(launchAt(moves, windupOf(13, "slam3"))).toBeCloseTo(12.5, 6);
  });

  it("always launch before the slam, so the attack still reaches the player on the beat", () => {
    for (const t of [11.2, 11.75, 12.9, 13.6]) for (const a of attacksAt(fight, t)) expect(launchAt(moves, a)).toBeLessThan(a.at);
  });
});

describe("the boss splits to warn in time", () => {
  const moves = bossMoves(fight);
  const windupOf = (t: number, id: string) => attacksAt(fight, t).find((a) => a.id === id)!;

  it("sends a piece the moment the warning starts when the boss would land too late to give a fair warning", () => {
    // The right slam (12.5 s) warns from 11.5 s, but the boss only lands on the right at about 12.3 s.
    const split = splitFor(moves, windupOf(11.75, "slam2"))!;
    expect(split.side).toBe("right");
    expect(split.leaveAt).toBeCloseTo(11.5, 6);
    expect(split.landAt).toBeCloseTo(11.75, 6); // a quarter of the 1 s windup
    expect(split.slamAt).toBeCloseTo(12.5, 6);
    // It rejoins the boss when the boss itself lands on the right, before the slam.
    const toRight = moves[1]!;
    expect(split.mergeAt).toBeCloseTo(toRight.at + toRight.dur, 6);
    expect(split.mergeAt).toBeGreaterThan(split.landAt);
    expect(split.mergeAt).toBeLessThan(split.slamAt);
  });

  it("does not split when the boss is already there or its own hop leaves a fair warning", () => {
    expect(splitFor(moves, windupOf(13, "slam3"))).toBeNull(); // the boss stands on the right
    expect(splitFor(moves, windupOf(11.75, "slam1"))).toBeNull(); // the boss hops left as the warning starts
  });

  it("does not split for an attack that comes in from the screen edge", () => {
    const both = tl([["o1", "left"], ["o1", "right"]]);
    expect(bossSplits(both, bossMoves(both))).toEqual([]);
  });

  it("lists every split in slam order", () => {
    // The up slam (14 s) warns from 13 s, but the boss only leaves the right when its slam strikes at 13.5 s.
    expect(bossSplits(fight, moves).map((s) => [s.side, s.slamAt])).toEqual([
      ["right", expect.closeTo(12.5, 6)],
      ["up", expect.closeTo(14, 6)],
    ]);
  });

  it("places each piece from song time alone: flying out, resting, merging, then gone", () => {
    const splits = bossSplits(fight, moves);
    const s = splits[0]!;
    expect(piecesAt(splits, s.leaveAt - 0.01)).toEqual([]);
    const fly = piecesAt(splits, (s.leaveAt + s.landAt) / 2)[0]!;
    expect(fly.state).toBe("fly");
    expect(fly.k).toBeCloseTo(0.5, 6);
    expect(piecesAt(splits, s.landAt + 0.05)[0]).toMatchObject({ side: "right", state: "rest" });
    const merge = piecesAt(splits, s.mergeAt + MERGE / 2)[0]!;
    expect(merge.state).toBe("merge");
    expect(merge.k).toBeCloseTo(0.5, 6);
    expect(piecesAt(splits, s.mergeAt + MERGE + 0.01)).toEqual([]);
    piecesAt(splits, 20);
    expect(piecesAt(splits, (s.leaveAt + s.landAt) / 2)[0]).toEqual(fly);
  });

  it("launches a split attack from the piece once it lands, and sends its edge wave then", () => {
    const a = windupOf(11.75, "slam2");
    const split = splitFor(moves, a)!;
    expect(launchAt(moves, a, true)).toBeCloseTo(split.landAt, 6);
    // Without splitting the boss throws it, as before.
    expect(launchAt(moves, a)).toBeCloseTo(split.mergeAt, 6);
    const right = (t: number) => wavesAt(fight, moves, t, true).filter((w) => w.side === "right").map((w) => w.age);
    expect(right(split.landAt + 0.05)).toEqual([expect.closeTo(0.05, 6)]);
  });

  it("gives every attack in the bundled encounter at least 60% of its windup to travel to the player", () => {
    const enc = FIGHT.load(bundled as Chart);
    const timeline = new CueTimeline(enc.compiled.cues);
    const m = bossMoves(timeline);
    let checked = 0;
    for (const slam of timeline.cues.filter((c) => c.kind === "slam")) {
      const a = attacksAt(timeline, slam.start - 1e-6).find((x) => x.id === slam.id)!;
      expect(a.at - launchAt(m, a, true)).toBeGreaterThanOrEqual(0.6 * (a.at - a.from) - 1e-9);
      checked++;
    }
    expect(checked).toBe(88);
  });
});

describe("bossClock", () => {
  const tl = new CueTimeline(FIGHT.load(withSlams(base(), [["o1", "left"]])).compiled.cues);

  it("runs on song time during a fight or take, whatever the wall clock says", () => {
    expect(bossClock(tl, 12.3, 900)).toBe(12.3);
  });

  it("runs on the wall clock on the menu and title, where song time stands still", () => {
    expect(bossClock(null, 4, 900)).toBe(900);
    expect(bossClock(null, 4, 901.5)).toBe(901.5);
  });

  it("falls back to song time when no wall clock is given", () => {
    expect(bossClock(null, 4)).toBe(4);
  });
});
