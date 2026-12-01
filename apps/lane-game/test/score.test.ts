import type { Judgement, ReleaseJudgement } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { applyGrade, grade, newScore, rank } from "../src/score.ts";

const j = (errorMs: number, release?: ReleaseJudgement["verdict"]): Judgement => ({
  targetId: "n",
  targetTime: 1,
  verdict: Number.isNaN(errorMs) ? "miss" : Math.abs(errorMs) <= 50 ? "on-time" : errorMs < 0 ? "early" : "late",
  errorMs,
  inputId: Number.isNaN(errorMs) ? null : 1,
  inputTime: Number.isNaN(errorMs) ? null : 1 + errorMs / 1000,
  ...(release ? { release: { verdict: release, errorMs: 0, inputId: 2, inputTime: 2 } } : {}),
});

describe("grade", () => {
  it("grades a press by its timing error from the event timestamp", () => {
    expect([0, -25, 25, 40, -50, 75, -100, 120, -150].map((e) => grade(j(e)))).toEqual([
      "perfect", "perfect", "perfect", "great", "great", "good", "good", "bad", "bad",
    ]);
    expect(grade(j(NaN))).toBe("miss");
  });

  it("grades a hold by the worse of its press and its release", () => {
    expect(grade(j(5, "on-time"))).toBe("perfect");
    expect(grade(j(5, "late"))).toBe("great");
    expect(grade(j(5, "held"))).toBe("good");
    expect(grade(j(5, "broken"))).toBe("bad");
    expect(grade(j(80, "on-time"))).toBe("good");
  });
});

describe("score", () => {
  it("adds points per grade and counts each grade", () => {
    let s = newScore(3);
    for (const g of ["perfect", "great", "good"] as const) s = applyGrade(s, g);
    expect(s.points).toBe(1000 + 800 + 500);
    expect(s.counts).toEqual({ perfect: 1, great: 1, good: 1, bad: 0, miss: 0 });
  });

  it("builds combo on perfect, great and good, and breaks it on bad or miss", () => {
    let s = newScore(6);
    for (const g of ["perfect", "good", "great", "bad", "perfect", "miss"] as const) s = applyGrade(s, g);
    expect(s.combo).toBe(0);
    expect(s.maxCombo).toBe(3);
  });

  it("ranks by the share of the best possible score and marks a full combo", () => {
    const run = (grades: ("perfect" | "great" | "good" | "bad" | "miss")[]) => rank(grades.reduce(applyGrade, newScore(grades.length)));
    expect(run(["perfect", "perfect", "great", "perfect"])).toEqual({ letter: "S", share: 0.95, fullCombo: true });
    expect(run(["perfect", "great", "great", "miss"]).letter).toBe("C");
    expect(run(["perfect", "great", "great", "miss"]).fullCombo).toBe(false);
    expect(run(["great", "great", "great", "great"]).letter).toBe("A");
    expect(run(["good", "good", "good", "good"]).letter).toBe("C");
    expect(run(["bad", "bad", "miss", "miss"]).letter).toBe("D");
  });

  it("is not a full combo until every note is graded", () => {
    expect(rank(applyGrade(newScore(2), "perfect")).fullCombo).toBe(false);
  });
});
