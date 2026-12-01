import { BeatGrid } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import {
  accuracyText, beamAlpha, burstsAt, comboView, countdownAt, errorTicks, judgementPop, punch, rollingScore, scoreDigits,
  songProgress, type Grade,
} from "../src/visuals.ts";

const grid120 = () => new BeatGrid([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);

describe("punch", () => {
  it("starts at the default peak 1.35 and settles to exactly 1 at 0.12 s", () => {
    expect(punch(0)).toBeCloseTo(1.35, 9);
    expect(punch(0.12)).toBe(1);
    expect(punch(0.5)).toBe(1);
    expect(punch(10)).toBe(1);
  });

  it("is 1 before the punch starts", () => {
    expect(punch(-0.01)).toBe(1);
    expect(punch(-5)).toBe(1);
  });

  it("decreases strictly while it settles", () => {
    let prev = punch(0);
    // Whole-hundredth steps: a float sum like 0.01 * 12 lands at 0.11999…, which is settle in all but name.
    for (let k = 1; k <= 11; k++) {
      const now = punch(k / 100);
      expect(now).toBeLessThan(prev);
      expect(now).toBeGreaterThan(1);
      prev = now;
    }
  });

  it("eases into 1 without a jump at settle", () => {
    expect(punch(0.1199)).toBeLessThan(1.001);
  });

  it("honours a custom peak and settle time", () => {
    expect(punch(0, 2, 0.5)).toBeCloseTo(2, 9);
    expect(punch(0.3, 2, 0.5)).toBeGreaterThan(1);
    expect(punch(0.5, 2, 0.5)).toBe(1);
  });
});

describe("beamAlpha", () => {
  it("is 0 for a lane never pressed", () => {
    expect(beamAlpha({ downAt: null, upAt: null }, 3)).toBe(0);
  });

  it("is 1 while the key is held", () => {
    expect(beamAlpha({ downAt: 1, upAt: null }, 1)).toBe(1);
    expect(beamAlpha({ downAt: 1, upAt: null }, 9)).toBe(1);
  });

  it("is 1 when pressed again after an earlier release", () => {
    expect(beamAlpha({ downAt: 2, upAt: 1.5 }, 2.5)).toBe(1);
  });

  it("fades out over 0.18 s after release", () => {
    const lane = { downAt: 0.5, upAt: 1 };
    expect(beamAlpha(lane, 1)).toBeCloseTo(1, 9);
    expect(beamAlpha(lane, 1.09)).toBeCloseTo(0.5, 9);
    expect(beamAlpha(lane, 1.18)).toBeCloseTo(0, 9);
    expect(beamAlpha(lane, 2)).toBe(0);
  });
});

describe("burstsAt", () => {
  it("never makes a burst for a miss", () => {
    expect(burstsAt([{ lane: "l1", at: 1, grade: "miss" }], 1.1)).toEqual([]);
  });

  it("ignores hits after t", () => {
    expect(burstsAt([{ lane: "l1", at: 2, grade: "perfect" }], 1.9)).toEqual([]);
  });

  it("keeps a burst alive while its age is under 0.32 s, with progress = age / 0.32", () => {
    const hits = [{ lane: "l2", at: 0, grade: "great" as Grade }];
    const start = burstsAt(hits, 0);
    expect(start).toHaveLength(1);
    expect(start[0]).toMatchObject({ lane: "l2", grade: "great" });
    expect(start[0]!.progress).toBeCloseTo(0, 9);
    expect(burstsAt(hits, 0.16)[0]!.progress).toBeCloseTo(0.5, 9);
    expect(burstsAt(hits, 0.32)).toEqual([]);
    expect(burstsAt(hits, 1)).toEqual([]);
  });

  it("lists bursts oldest first even when given out of order", () => {
    const hits = [
      { lane: "l3", at: 1.2, grade: "good" as Grade },
      { lane: "l1", at: 1.0, grade: "perfect" as Grade },
      { lane: "l2", at: 1.1, grade: "bad" as Grade },
    ];
    expect(burstsAt(hits, 1.25).map((b) => b.lane)).toEqual(["l1", "l2", "l3"]);
  });
});

describe("judgementPop", () => {
  const flash = (errorMs: number, grade: Grade = "great") => ({ grade, at: 1, errorMs });

  it("is null with no flash, before it shows, and from 0.6 s on", () => {
    expect(judgementPop(null, 1)).toBeNull();
    expect(judgementPop(flash(0), 0.99)).toBeNull();
    expect(judgementPop(flash(0), 1.6)).toBeNull();
    expect(judgementPop(flash(0), 3)).toBeNull();
  });

  it("pops from scale 1.4 to 1 over 0.1 s", () => {
    expect(judgementPop(flash(0), 1)!.scale).toBeCloseTo(1.4, 9);
    expect(judgementPop(flash(0), 1.1)!.scale).toBe(1);
    expect(judgementPop(flash(0), 1.3)!.scale).toBe(1);
  });

  it("holds full alpha until 0.35 s, then fades linearly to 0 at 0.6 s", () => {
    expect(judgementPop(flash(0), 1)!.alpha).toBe(1);
    expect(judgementPop(flash(0), 1.35)!.alpha).toBeCloseTo(1, 9);
    expect(judgementPop(flash(0), 1.475)!.alpha).toBeCloseTo(0.5, 9);
    expect(judgementPop(flash(0), 1.59)!.alpha).toBeLessThan(0.05);
  });

  it("marks FAST and SLOW outside the 25 ms PERFECT window", () => {
    expect(judgementPop(flash(-26), 1.1)!.timing).toBe("FAST");
    expect(judgementPop(flash(26), 1.1)!.timing).toBe("SLOW");
    expect(judgementPop(flash(-25), 1.1)!.timing).toBeNull();
    expect(judgementPop(flash(25), 1.1)!.timing).toBeNull();
    expect(judgementPop(flash(0), 1.1)!.timing).toBeNull();
  });

  it("never marks timing on a miss", () => {
    expect(judgementPop(flash(NaN, "miss"), 1.1)!.timing).toBeNull();
    expect(judgementPop(flash(120, "miss"), 1.1)!.timing).toBeNull();
    expect(judgementPop(flash(-120, "miss"), 1.1)).toMatchObject({ grade: "miss", timing: null });
  });

  it("honours a custom window", () => {
    expect(judgementPop(flash(15), 1.1, 10)!.timing).toBe("SLOW");
    expect(judgementPop(flash(-15), 1.1, 10)!.timing).toBe("FAST");
    expect(judgementPop(flash(15), 1.1, 20)!.timing).toBeNull();
  });
});

describe("comboView", () => {
  it("is hidden below a combo of 2", () => {
    expect(comboView(0, 1, 1.05)).toBeNull();
    expect(comboView(1, 1, 1.05)).toBeNull();
    expect(comboView(2, 1, 1.05)).not.toBeNull();
  });

  it("punches to 1.25 on each increment and settles at 0.1 s", () => {
    expect(comboView(7, 1, 1)!.scale).toBeCloseTo(1.25, 9);
    expect(comboView(7, 1, 1.1)!.scale).toBe(1);
    expect(comboView(7, 1, 2)).toMatchObject({ combo: 7, scale: 1 });
  });

  it("flags a milestone for 0.4 s after reaching a multiple of 50", () => {
    expect(comboView(50, 1, 1.39)!.milestone).toBe(true);
    expect(comboView(50, 1, 1.41)!.milestone).toBe(false);
    expect(comboView(100, 1, 1.39)!.milestone).toBe(true);
    expect(comboView(100, 1, 1.41)!.milestone).toBe(false);
    expect(comboView(49, 1, 1.1)!.milestone).toBe(false);
  });
});

describe("rollingScore", () => {
  it("shows the old score before the change", () => {
    expect(rollingScore(100, 600, 1, 0.9)).toBe(100);
  });

  it("lands exactly on the new score at 0.25 s and stays there", () => {
    expect(rollingScore(100, 600, 1, 1.25)).toBe(600);
    expect(rollingScore(100, 600, 1, 5)).toBe(600);
  });

  it("rolls through whole numbers within range, never going backwards", () => {
    let prev = rollingScore(100, 600, 1, 1);
    for (let t = 1.01; t < 1.25; t += 0.01) {
      const now = rollingScore(100, 600, 1, t);
      expect(Number.isInteger(now)).toBe(true);
      expect(now).toBeGreaterThanOrEqual(100);
      expect(now).toBeLessThanOrEqual(600);
      expect(now).toBeGreaterThanOrEqual(prev);
      prev = now;
    }
  });
});

describe("scoreDigits", () => {
  it("pads to seven digits and prints larger scores in full", () => {
    expect(scoreDigits(0)).toBe("0000000");
    expect(scoreDigits(1234)).toBe("0001234");
    expect(scoreDigits(12345678)).toBe("12345678");
  });
});

describe("errorTicks", () => {
  it("leaves out misses and hits after t", () => {
    const ticks = errorTicks([{ at: 1, errorMs: NaN }, { at: 1.5, errorMs: 30 }, { at: 3, errorMs: 10 }], 2);
    expect(ticks).toHaveLength(1);
    expect(ticks[0]!.x).toBeCloseTo(0.2, 9);
  });

  it("drops hits aged 4 s or more, then keeps the latest 24, newest last", () => {
    const old = Array.from({ length: 10 }, (_, i) => ({ at: i * 0.1, errorMs: -1 }));
    const young = Array.from({ length: 30 }, (_, i) => ({ at: 10 + i * 0.1, errorMs: i }));
    const ticks = errorTicks([...old, ...young], 13);
    expect(ticks).toHaveLength(24);
    expect(ticks.map((k) => Math.round(k.x * 150))).toEqual(Array.from({ length: 24 }, (_, i) => i + 6));
  });

  it("drops a hit once it is 4 s old", () => {
    expect(errorTicks([{ at: 1, errorMs: 0 }], 5)).toEqual([]);
    expect(errorTicks([{ at: 1, errorMs: 0 }], 9)).toEqual([]);
  });

  it("places ticks at errorMs / 150 clamped to [-1, 1]", () => {
    const ticks = errorTicks([{ at: 1, errorMs: 75 }, { at: 1.1, errorMs: -300 }], 1.2);
    expect(ticks[0]!.x).toBeCloseTo(0.5, 9);
    expect(ticks[1]!.x).toBe(-1);
  });

  it("fades each tick over 4 s", () => {
    expect(errorTicks([{ at: 1, errorMs: 0 }], 1)[0]!.alpha).toBe(1);
    expect(errorTicks([{ at: 1, errorMs: 0 }], 3)[0]!.alpha).toBeCloseTo(0.5, 9);
  });

  it("honours a custom limit", () => {
    expect(errorTicks([{ at: 1, errorMs: 25 }], 1, 50)[0]!.x).toBeCloseTo(0.5, 9);
    expect(errorTicks([{ at: 1, errorMs: 80 }], 1, 50)[0]!.x).toBe(1);
  });
});

describe("countdownAt", () => {
  it("counts 3, 2, 1 on the three beats before go, then GO", () => {
    const grid = grid120();
    expect(countdownAt(grid, 2, 0.5)).toMatchObject({ label: "3" });
    expect(countdownAt(grid, 2, 1.0)).toMatchObject({ label: "2" });
    expect(countdownAt(grid, 2, 1.5)).toMatchObject({ label: "1" });
    expect(countdownAt(grid, 2, 2.0)).toMatchObject({ label: "GO" });
  });

  it("shows nothing before the first count", () => {
    expect(countdownAt(grid120(), 2, 0.49)).toBeNull();
    expect(countdownAt(grid120(), 2, 0)).toBeNull();
  });

  it("reports the latest label with its age", () => {
    const view = countdownAt(grid120(), 2, 1.2)!;
    expect(view.label).toBe("2");
    expect(view.age).toBeCloseTo(0.2, 9);
  });

  it("shows GO for 0.6 s", () => {
    expect(countdownAt(grid120(), 2, 2.59)).toMatchObject({ label: "GO" });
    expect(countdownAt(grid120(), 2, 2.61)).toBeNull();
  });

  it("keeps each number up until the next label when go is off the beat", () => {
    const grid = grid120();
    expect(countdownAt(grid, 2.1, 0.5)).toMatchObject({ label: "3" });
    expect(countdownAt(grid, 2.1, 1.0)).toMatchObject({ label: "2" });
    expect(countdownAt(grid, 2.1, 1.5)).toMatchObject({ label: "1" });
    expect(countdownAt(grid, 2.1, 2.05)).toMatchObject({ label: "1" });
    expect(countdownAt(grid, 2.1, 2.1)).toMatchObject({ label: "GO" });
  });

  it("counts one second apart without a grid", () => {
    expect(countdownAt(null, 5, 1.9)).toBeNull();
    expect(countdownAt(null, 5, 2)).toMatchObject({ label: "3" });
    expect(countdownAt(null, 5, 3)).toMatchObject({ label: "2" });
    expect(countdownAt(null, 5, 4)).toMatchObject({ label: "1" });
    expect(countdownAt(null, 5, 5)).toMatchObject({ label: "GO" });
  });
});

describe("songProgress", () => {
  it("runs from 0 to 1 between start and end, clamped", () => {
    expect(songProgress(0, 2, 12)).toBe(0);
    expect(songProgress(7, 2, 12)).toBeCloseTo(0.5, 9);
    expect(songProgress(20, 2, 12)).toBe(1);
  });

  it("jumps from 0 to 1 at end when the range is empty", () => {
    expect(songProgress(4, 5, 5)).toBe(0);
    expect(songProgress(5, 5, 5)).toBe(1);
    expect(songProgress(2, 5, 3)).toBe(0);
    expect(songProgress(4, 5, 3)).toBe(1);
  });
});

describe("accuracyText", () => {
  it("prints a percentage with two decimals", () => {
    expect(accuracyText(0.98765)).toBe("98.77%");
    expect(accuracyText(1)).toBe("100.00%");
    expect(accuracyText(0)).toBe("0.00%");
  });
});
