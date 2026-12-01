import { describe, expect, it } from "vitest";
import { defineGame } from "../src/index.ts";
import { FIGHT, judged, LANES } from "./helpers.ts";

const fight = defineGame(FIGHT);
const lanes = defineGame(LANES);

describe("grades", () => {
  it("grades a press by the first window its timing error fits, and a missed note by the miss grade", () => {
    expect([0, -25, 40, 75, -150].map((e) => lanes.grade(judged(e)).name)).toEqual(["perfect", "perfect", "great", "good", "bad"]);
    expect(lanes.grade(judged(NaN)).name).toBe("miss");
    expect([20, -120].map((e) => fight.grade(judged(e)).name)).toEqual(["parry", "glance"]);
  });

  it("grades a hold by the worse of its press and its release", () => {
    expect(["on-time", "late", "held", "broken"].map((r) => lanes.grade(judged(5, r as never)).name)).toEqual(["perfect", "great", "good", "bad"]);
    expect(lanes.grade(judged(80, "on-time")).name).toBe("good");
  });
});

describe("points and combo", () => {
  const play = (names: number[]) => names.reduce((s, e, i) => lanes.apply(s, judged(e, undefined, `n${i}`), 0).score, lanes.newScore([0, 0, 0, 0]));

  it("adds each grade's points and counts grades", () => {
    const s = play([0, 40, 80]);
    expect(s.points).toBe(2300);
    expect(s.counts).toMatchObject({ perfect: 1, great: 1, good: 1, bad: 0, miss: 0 });
  });

  it("builds combo and breaks it on a grade that does not keep combo", () => {
    const s = play([0, 80, 40, 140]);
    expect([s.combo, s.maxCombo]).toEqual([0, 3]);
  });

  it("ranks by the share of the best score, with a full-combo mark once every note is graded", () => {
    expect(lanes.rank(play([0, 0, 40, 0]))).toEqual({ letter: "S", share: 0.95, fullCombo: true });
    expect(lanes.rank(play([0, 40, 40, NaN])).letter).toBe("C");
    expect(lanes.rank(play([0])).fullCombo).toBe(false);
  });

  it("a note is scored only once", () => {
    const once = lanes.apply(lanes.newScore([0]), judged(0), 0).score;
    expect(lanes.apply(once, judged(0), 0).score.points).toBe(1000);
  });
});

describe("health", () => {
  it("gives the foe the sum of the notes' damage and the player the set health", () => {
    const s = fight.newScore([15, 15, 10]);
    expect([s.foe, s.player, s.outcome]).toEqual([{ hp: 40, max: 40 }, { hp: 100, max: 100 }, "playing"]);
  });

  it("deals each grade's share of the note's damage to the foe or the player", () => {
    let s = fight.newScore([20, 20, 20]);
    const r1 = fight.apply(s, judged(10, undefined, "a"), 20);
    expect(r1.event).toEqual({ grade: "parry", foeDamage: 20, playerDamage: 0 });
    s = fight.apply(r1.score, judged(100, undefined, "b"), 20).score;
    s = fight.apply(s, judged(NaN, undefined, "c"), 20).score;
    expect([s.foe!.hp, s.player!.hp]).toEqual([30, 80]);
  });

  it("is lost the moment the player's health is gone, and won if the player stands when the song ends", () => {
    const many = Array.from({ length: 8 }, () => 15);
    let s = fight.newScore(many);
    for (let i = 0; i < 7; i++) s = fight.apply(s, judged(NaN, undefined, `n${i}`), 15).score;
    expect([s.player!.hp, s.outcome]).toEqual([0, "lost"]);
    expect(fight.apply(s, judged(0, undefined, "n7"), 15).event).toMatchObject({ foeDamage: 0 });
    expect(fight.finish(s).outcome).toBe("lost");
    expect(fight.finish(fight.newScore(many)).outcome).toBe("won");
  });

  it("finishes a points game as cleared", () => {
    expect(lanes.finish(lanes.newScore([0])).outcome).toBe("cleared");
  });
});
