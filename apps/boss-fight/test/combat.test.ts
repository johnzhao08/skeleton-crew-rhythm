import type { Judgement } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { applyJudgement, feedbackText, finishCombat, newCombat } from "../src/combat.ts";

const j = (verdict: Judgement["verdict"], errorMs = 0): Judgement => ({
  targetId: "slam1",
  targetTime: 12.384,
  verdict,
  errorMs: verdict === "miss" ? NaN : errorMs,
  inputId: verdict === "miss" ? null : 1,
  inputTime: verdict === "miss" ? null : 12.384 + errorMs / 1000,
});

describe("newCombat", () => {
  it("gives the boss the total damage of every slam, so its bar can only empty on the song's last slam, and the player 100 health", () => {
    const c = newCombat([10, 10, 20]);
    expect(c.bossMax).toBe(40);
    expect(c.bossHp).toBe(40);
    expect(c.playerHp).toBe(100);
    expect(c.outcome).toBe("fighting");
  });
});

describe("applyJudgement", () => {
  it("turns an on-time parry fully back on the boss", () => {
    const { state, event } = applyJudgement(newCombat([20, 20]), j("on-time", 12), 20);
    expect(event).toEqual({ kind: "parry", bossDamage: 20, playerDamage: 0 });
    expect(state.bossHp).toBe(20);
    expect(state.playerHp).toBe(100);
    expect(state.streak).toBe(1);
  });

  it("deflects half the damage on an early or late parry and resets the streak", () => {
    const after = applyJudgement(newCombat([20, 20]), j("on-time"), 20).state;
    const { state, event } = applyJudgement(after, j("late", 90), 20);
    expect(event).toEqual({ kind: "glance", bossDamage: 10, playerDamage: 0 });
    expect(state.bossHp).toBe(10);
    expect(state.streak).toBe(0);
    expect(applyJudgement(newCombat([20]), j("early", -90), 20).event.kind).toBe("glance");
  });

  it("lands the full slam on the player on a miss", () => {
    const { state, event } = applyJudgement(newCombat([30]), j("miss"), 30);
    expect(event).toEqual({ kind: "hit", bossDamage: 0, playerDamage: 30 });
    expect(state.playerHp).toBe(70);
    expect(state.bossHp).toBe(30);
  });

  it("never drops health below zero", () => {
    let s = newCombat([10]);
    for (let i = 0; i < 3; i++) s = applyJudgement(s, j("on-time"), 10).state;
    expect(s.bossHp).toBe(0);
  });

  it("keeps fighting when the boss's health reaches zero; only the end of the song beats the boss", () => {
    const s = applyJudgement(newCombat([10]), j("on-time"), 10).state;
    expect(s.bossHp).toBe(0);
    expect(s.outcome).toBe("fighting");
  });

  it("ends the fight as lost the moment the player's health reaches zero", () => {
    expect(applyJudgement(newCombat([10]), j("miss"), 100).state.outcome).toBe("lost");
  });

  it("changes nothing once the fight is lost", () => {
    const lost = applyJudgement(newCombat([10]), j("miss"), 100).state;
    const { state, event } = applyJudgement(lost, j("miss"), 50);
    expect(state).toEqual(lost);
    expect(event).toEqual({ kind: "hit", bossDamage: 0, playerDamage: 0 });
  });

  it("does not mutate the state it is given", () => {
    const s = newCombat([10]);
    applyJudgement(s, j("miss"), 10);
    expect(s.playerHp).toBe(100);
  });
});

describe("finishCombat", () => {
  it("beats the boss when the song ends with the player standing, however much health the boss has left", () => {
    expect(finishCombat(newCombat([10])).outcome).toBe("won");
    const glanced = applyJudgement(newCombat([20]), j("late", 90), 20).state;
    expect(finishCombat(glanced).outcome).toBe("won");
  });

  it("keeps a lost fight lost", () => {
    const lost = applyJudgement(newCombat([10]), j("miss"), 100).state;
    expect(finishCombat(lost).outcome).toBe("lost");
  });
});

describe("feedbackText", () => {
  it("shows the verdict with the signed timing error", () => {
    expect(feedbackText(j("on-time", 3.4))).toBe("ON TIME +3 ms");
    expect(feedbackText(j("early", -62.2))).toBe("EARLY −62 ms");
    expect(feedbackText(j("late", 80))).toBe("LATE +80 ms");
    expect(feedbackText(j("miss"))).toBe("MISS");
  });
});
