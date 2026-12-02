import { BeatGrid } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { countdownAt, damageChips, earliestSlam, damageTop, damageCounter, fadeAfter, healthGhost, punch, songProgress } from "../src/visuals.ts";

describe("punch", () => {
  it("is at its peak at age 0 and exactly 1 at settle and after", () => {
    expect(punch(0)).toBeCloseTo(1.45, 6);
    expect(punch(0.16)).toBe(1);
    expect(punch(0.5)).toBe(1);
    expect(punch(10)).toBe(1);
  });

  it("is 1 for a negative age", () => {
    expect(punch(-0.01)).toBe(1);
    expect(punch(-5)).toBe(1);
  });

  it("decreases strictly while settling", () => {
    const ages = [0, 0.02, 0.05, 0.08, 0.11, 0.14, 0.159];
    const values = ages.map((a) => punch(a));
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeLessThan(values[i - 1]!);
    for (const v of values) expect(v).toBeGreaterThan(1);
  });

  it("uses a custom peak and settle time", () => {
    expect(punch(0, 2, 0.5)).toBeCloseTo(2, 6);
    expect(punch(0.3, 2, 0.5)).toBeGreaterThan(1);
    expect(punch(0.3, 2, 0.5)).toBeLessThan(2);
    expect(punch(0.5, 2, 0.5)).toBe(1);
  });
});

describe("fadeAfter", () => {
  const f = (age: number) => fadeAfter(age, 0.6, 2.4, 0.35);

  it("is at the floor for a negative age", () => {
    expect(f(-0.1)).toBeCloseTo(0.35, 6);
  });

  it("holds at 1 through the hold time", () => {
    expect(f(0)).toBeCloseTo(1, 6);
    expect(f(0.3)).toBeCloseTo(1, 6);
    expect(f(0.6)).toBeCloseTo(1, 6);
  });

  it("reaches the floor at hold + fade and stays there", () => {
    expect(f(3)).toBeCloseTo(0.35, 6);
    expect(f(4)).toBeCloseTo(0.35, 6);
    expect(f(100)).toBeCloseTo(0.35, 6);
  });

  it("never rises with age and sits strictly between 1 and the floor during the fade", () => {
    const ages = Array.from({ length: 41 }, (_, i) => i * 0.1);
    for (let i = 1; i < ages.length; i++) expect(f(ages[i]!)).toBeLessThanOrEqual(f(ages[i - 1]!) + 1e-12);
    for (const a of [0.8, 1.2, 1.8, 2.4, 2.9]) {
      expect(f(a)).toBeLessThan(1);
      expect(f(a)).toBeGreaterThan(0.35);
    }
  });
});

describe("damageCounter", () => {
  it("is zero, unscaled, dim and unflashed with no hits", () => {
    expect(damageCounter([], 5)).toEqual({ value: 0, scale: 1, alpha: 0.35, flash: 0 });
  });

  it("sums only the hits at or before t, ignoring future hits", () => {
    const hits = [
      { at: 1, amount: 10 },
      { at: 2, amount: 5 },
      { at: 3, amount: 7 },
    ];
    expect(damageCounter(hits, 2).value).toBe(15);
    expect(damageCounter(hits, 2.5).value).toBe(15);
    expect(damageCounter(hits, 0.5).value).toBe(0);
    expect(damageCounter(hits, 3).value).toBe(22);
  });

  it("treats the hit with the latest time as the latest, whatever its place in the array", () => {
    const hits = [
      { at: 2, amount: 5 },
      { at: 1, amount: 10 },
    ];
    // At 2.0 the latest hit (at 2) has just landed, so the counter is at its punch peak and fully flashed.
    const c = damageCounter(hits, 2);
    expect(c.value).toBe(15);
    expect(c.scale).toBeCloseTo(1.45, 6);
    expect(c.flash).toBeCloseTo(1, 6);
    // Judged by the earlier hit instead, it would have settled long ago.
    expect(damageCounter(hits, 2.1).scale).toBeGreaterThan(1);
  });

  it("is fully opaque just after a hit, dims to 0.35 by 3 s after, and is in between during the fade", () => {
    const hits = [{ at: 1, amount: 4 }];
    expect(damageCounter(hits, 1.01).alpha).toBeCloseTo(1, 6);
    expect(damageCounter(hits, 4).alpha).toBeCloseTo(0.35, 6);
    expect(damageCounter(hits, 6).alpha).toBeCloseTo(0.35, 6);
    const mid = damageCounter(hits, 2.5).alpha;
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(0.35);
  });

  it("flashes fully at the hit and stops flashing 0.25 s later", () => {
    const hits = [{ at: 1, amount: 4 }];
    expect(damageCounter(hits, 1).flash).toBeCloseTo(1, 6);
    expect(damageCounter(hits, 1.125).flash).toBeCloseTo(0.5, 6);
    expect(damageCounter(hits, 1.25).flash).toBeCloseTo(0, 6);
    expect(damageCounter(hits, 2).flash).toBe(0);
  });

  it("punches to 1.45 at the hit and settles to 1 after 0.16 s", () => {
    const hits = [{ at: 1, amount: 4 }];
    expect(damageCounter(hits, 1).scale).toBeCloseTo(1.45, 6);
    expect(damageCounter(hits, 1.17).scale).toBe(1);
  });
});

describe("damageChips", () => {
  it("shows only hits at or before t that are younger than 1.4 s, oldest first", () => {
    const hits = [
      { at: 3, amount: 3 },
      { at: 0.5, amount: 9 },
      { at: 2.5, amount: 2 },
      { at: 5, amount: 1 },
    ];
    const chips = damageChips(hits, 3);
    expect(chips.map((c) => c.amount)).toEqual([2, 3]);
    expect(chips[0]!.age).toBeCloseTo(0.5, 6);
    expect(chips[1]!.age).toBeCloseTo(0, 6);
    expect(damageChips(hits, 4.5)).toEqual([]);
  });

  it("rises from 0 at age 0, higher with age, staying below 1", () => {
    const hits = [{ at: 1, amount: 5 }];
    const rises = [0, 0.2, 0.5, 0.9, 1.3, 1.39].map((a) => damageChips(hits, 1 + a)[0]!.rise);
    expect(rises[0]).toBeCloseTo(0, 6);
    for (let i = 1; i < rises.length; i++) expect(rises[i]!).toBeGreaterThan(rises[i - 1]!);
    for (const r of rises) expect(r).toBeLessThan(1);
  });

  it("starts fully opaque and fades toward 0 with age", () => {
    const hits = [{ at: 1, amount: 5 }];
    const alphas = [0, 0.2, 0.5, 0.9, 1.3, 1.39].map((a) => damageChips(hits, 1 + a)[0]!.alpha);
    expect(alphas[0]).toBeCloseTo(1, 6);
    for (let i = 1; i < alphas.length; i++) expect(alphas[i]!).toBeLessThan(alphas[i - 1]!);
    expect(alphas[alphas.length - 1]!).toBeLessThan(0.05);
    expect(alphas[alphas.length - 1]!).toBeGreaterThanOrEqual(0);
  });

  it("uses a custom life", () => {
    const hits = [{ at: 1, amount: 5 }];
    expect(damageChips(hits, 1.5, 0.5)).toEqual([]);
    expect(damageChips(hits, 1.25, 0.5)).toHaveLength(1);
    expect(damageChips(hits, 1.25, 0.5)[0]!.alpha).toBeCloseTo(0.75, 6);
  });
});

describe("healthGhost", () => {
  it("is at full health with no events", () => {
    expect(healthGhost(100, [], 3)).toEqual({ hp: 100, ghost: 100 });
  });

  it("holds the ghost at the previous health for 0.35 s, eases down, and meets hp at 0.9 s", () => {
    const ev = [{ at: 1, hp: 80 }];
    expect(healthGhost(100, ev, 1)).toEqual({ hp: 80, ghost: 100 });
    expect(healthGhost(100, ev, 1.2).ghost).toBeCloseTo(100, 6);
    expect(healthGhost(100, ev, 1.34).ghost).toBeCloseTo(100, 6);
    for (const t of [1.45, 1.6, 1.8]) {
      const g = healthGhost(100, ev, t);
      expect(g.hp).toBe(80);
      expect(g.ghost).toBeLessThan(100);
      expect(g.ghost).toBeGreaterThan(80);
    }
    expect(healthGhost(100, ev, 1.9).ghost).toBeCloseTo(80, 6);
    expect(healthGhost(100, ev, 3)).toEqual({ hp: 80, ghost: 80 });
  });

  it("never shows the ghost below hp", () => {
    const ev = [
      { at: 1, hp: 80 },
      { at: 1.5, hp: 60 },
    ];
    for (let t = 0; t <= 4; t += 0.05) {
      const g = healthGhost(100, ev, t);
      expect(g.ghost).toBeGreaterThanOrEqual(g.hp);
    }
  });

  it("uses the first hit's hp as the health before the second hit", () => {
    const ev = [
      { at: 1, hp: 80 },
      { at: 3, hp: 50 },
    ];
    expect(healthGhost(100, ev, 3.1)).toEqual({ hp: 50, ghost: 80 });
  });

  it("ignores future events and accepts events out of order", () => {
    const ev = [
      { at: 3, hp: 50 },
      { at: 1, hp: 80 },
    ];
    expect(healthGhost(100, ev, 2)).toEqual({ hp: 80, ghost: 80 });
    expect(healthGhost(100, ev, 0.5)).toEqual({ hp: 100, ghost: 100 });
    expect(healthGhost(100, ev, 3.1)).toEqual({ hp: 50, ghost: 80 });
  });
});

describe("countdownAt", () => {
  // 120 BPM: a beat every 0.5 s.
  const grid = new BeatGrid([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);

  it("counts 3, 2, 1 on the three beats before go, then FIGHT at go", () => {
    expect(countdownAt(grid, 2, 0.5)).toEqual({ label: "3", age: 0 });
    expect(countdownAt(grid, 2, 1)).toEqual({ label: "2", age: 0 });
    expect(countdownAt(grid, 2, 1.5)).toEqual({ label: "1", age: 0 });
    expect(countdownAt(grid, 2, 2)).toEqual({ label: "FIGHT", age: 0 });
  });

  it("shows nothing before the 3", () => {
    expect(countdownAt(grid, 2, 0)).toBeNull();
    expect(countdownAt(grid, 2, 0.49)).toBeNull();
  });

  it("gives the current label and its age between beats", () => {
    const c = countdownAt(grid, 2, 1.2)!;
    expect(c.label).toBe("2");
    expect(c.age).toBeCloseTo(0.2, 6);
  });

  it("shows a different last label, such as START, for the same time", () => {
    expect(countdownAt(grid, 2, 1.5, "START")).toEqual({ label: "1", age: 0 });
    expect(countdownAt(grid, 2, 2.2, "START")).toEqual({ label: "START", age: expect.closeTo(0.2, 6) });
  });

  it("shows FIGHT for 0.7 s", () => {
    expect(countdownAt(grid, 2, 2.69)?.label).toBe("FIGHT");
    expect(countdownAt(grid, 2, 2.71)).toBeNull();
  });

  it("keeps each number up until the next label when go is off the beat", () => {
    // go = 2.1 is nearest beat 2.0, so the numbers land on 0.5, 1.0 and 1.5 and FIGHT on 2.1.
    expect(countdownAt(grid, 2.1, 0.5)?.label).toBe("3");
    expect(countdownAt(grid, 2.1, 1)?.label).toBe("2");
    expect(countdownAt(grid, 2.1, 1.5)?.label).toBe("1");
    const one = countdownAt(grid, 2.1, 2.05)!;
    expect(one.label).toBe("1");
    expect(one.age).toBeCloseTo(0.55, 6);
    expect(countdownAt(grid, 2.1, 2.1)).toEqual({ label: "FIGHT", age: 0 });
  });

  it("counts one second apart ending at go without a beat map", () => {
    expect(countdownAt(null, 5, 1.9)).toBeNull();
    expect(countdownAt(null, 5, 2)).toEqual({ label: "3", age: 0 });
    expect(countdownAt(null, 5, 3)).toEqual({ label: "2", age: 0 });
    expect(countdownAt(null, 5, 4)).toEqual({ label: "1", age: 0 });
    expect(countdownAt(null, 5, 4.9)?.label).toBe("1");
    expect(countdownAt(null, 5, 5)).toEqual({ label: "FIGHT", age: 0 });
    expect(countdownAt(null, 5, 5.71)).toBeNull();
  });
});

describe("songProgress", () => {
  it("runs from 0 to 1 between start and end, clamped", () => {
    expect(songProgress(0, 10, 20)).toBe(0);
    expect(songProgress(5, 10, 20)).toBe(0);
    expect(songProgress(15, 10, 20)).toBeCloseTo(0.5, 6);
    expect(songProgress(20, 10, 20)).toBe(1);
    expect(songProgress(30, 10, 20)).toBe(1);
  });

  it("jumps from 0 to 1 at end when end is not after start", () => {
    expect(songProgress(4, 5, 5)).toBe(0);
    expect(songProgress(5, 5, 5)).toBe(1);
    expect(songProgress(2, 8, 3)).toBe(0);
    expect(songProgress(3, 8, 3)).toBe(1);
  });
});

describe("damageTop", () => {
  // The Stop fight and Setup buttons sit 64 CSS px down and are about 35 CSS px tall.
  it("starts the counter below the top-right buttons, in device pixels", () => {
    expect(damageTop(1, 1)).toBeGreaterThanOrEqual(108);
    expect(damageTop(2, 2)).toBeGreaterThanOrEqual(216);
    expect(damageTop(2, 2)).toBe(damageTop(1, 1) * 2);
  });

  it("keeps its scaled position when that is already lower than the buttons", () => {
    expect(damageTop(10, 1)).toBe(340);
  });
});

describe("earliestSlam", () => {
  it("is the first time whose windup, that many beats earlier, starts at or after 0 s", () => {
    // A beat every 0.5 s from 0.25 s: 0 s is beat -0.5, so two beats later is 0.75 s past the first marker.
    const grid = new BeatGrid([0.25, 0.75, 1.25, 1.75, 2.25]);
    const t = earliestSlam(grid, 2);
    expect(t).toBeGreaterThan(1);
    expect(t).toBeLessThan(1.01);
    expect(grid.timeAt(grid.beatAt(t) - 2)).toBeGreaterThanOrEqual(0);
  });

  it("is 0 with no beat grid or no windup", () => {
    expect(earliestSlam(null, 2)).toBe(0);
    expect(earliestSlam(new BeatGrid([0.25, 0.75, 1.25]), 0)).toBe(0);
  });
});
