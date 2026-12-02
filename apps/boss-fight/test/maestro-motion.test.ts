import { placeHit } from "@skeleton-crew/editor";
import { createChart, CueTimeline, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { FIGHT, type Direction } from "../src/game.ts";
import { idleFloat, IDLE_GAP, shockFronts, sineWave, STRIKE, WAVE_LIFE } from "../src/visuals.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 40 };
// Beats every 0.5 s from 0 to 30 s, so every slam gets a two-beat (1 s) warning.
const base = () =>
  createChart(rec, {
    beats: Array.from({ length: 61 }, (_, i) => beat(`b-${i}`, i * 0.5)),
    onsets: [onset("o12", 12), onset("o13", 13), onset("o15", 15), onset("o155", 15.5), onset("o19", 19)],
  });

/** Slams on the given onsets, from the given sides. */
const withSlams = (chart: Chart, slams: [string, Direction][]) =>
  slams.reduce((c, [markerId, lane]) => placeHit(c, FIGHT.plugin, { at: { type: "onset", markerId }, lane }).chart, chart);
const tl = (ids: string[]) => new CueTimeline(FIGHT.load(withSlams(base(), ids.map((id) => [id, "left"] as [string, Direction]))).compiled.cues);

const range = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let i = 0; from + i * step <= to + 1e-9; i++) out.push(from + i * step);
  return out;
};

describe("idleFloat", () => {
  it("uses a two-second threshold", () => {
    expect(IDLE_GAP).toBe(2);
    expect(STRIKE).toBe(0.3);
  });

  describe("slams one second apart", () => {
    // Busy from the first warning (11 s) to the second strike's end (13.3 s), with no gap between.
    const t = tl(["o12", "o13"]);

    it("does not float between the slams", () => {
      for (const s of range(11, 13.3, 0.05)) {
        const f = idleFloat(t, s);
        expect(f.amount, `${s}`).toBe(0);
        expect(f.x, `${s}`).toBe(0);
        expect(f.y, `${s}`).toBe(0);
      }
    });
  });

  describe("a quiet gap of 2 s or less", () => {
    // Slams at 12 s and 15 s: busy to 12.3 s, next warning at 14 s, a 1.7 s gap.
    const t = tl(["o12", "o15"]);

    it("does not float anywhere in the gap, and x and y are exactly 0", () => {
      for (const s of range(12.3, 14, 0.05)) {
        const f = idleFloat(t, s);
        expect(f.amount, `${s}`).toBe(0);
        expect(f.x, `${s}`).toBe(0);
        expect(f.y, `${s}`).toBe(0);
      }
    });
  });

  describe("a quiet gap just over 2 s", () => {
    // Slams at 12 s and 15.5 s: busy to 12.3 s, next warning at 14.5 s, a 2.2 s gap.
    const t = tl(["o12", "o155"]);

    it("floats in the middle of the gap", () => {
      expect(idleFloat(t, 13.4).amount).toBeGreaterThan(0);
    });

    it("is 0 at both edges", () => {
      expect(idleFloat(t, 12.3).amount).toBe(0);
      expect(idleFloat(t, 14.5).amount).toBe(0);
    });
  });

  describe("a long quiet gap", () => {
    // Slams at 12 s and 19 s: busy 11 to 12.3 s and 18 to 19.3 s, so the gap runs 12.3 to 18 s.
    const t = tl(["o12", "o19"]);

    it("is 0 throughout each busy span", () => {
      for (const s of [...range(11, 12.3, 0.05), ...range(18, 19.3, 0.05)]) expect(idleFloat(t, s).amount, `${s}`).toBe(0);
    });

    it("is 0 exactly at the start of the gap and rises to 1 by 0.5 s in", () => {
      expect(idleFloat(t, 12.3).amount).toBe(0);
      expect(idleFloat(t, 12.8).amount).toBeCloseTo(1, 6);
      let prev = 0;
      for (const s of range(12.3, 12.8, 0.025)) {
        const a = idleFloat(t, s).amount;
        expect(a, `${s}`).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = a;
      }
      expect(idleFloat(t, 12.55).amount).toBeGreaterThan(0);
      expect(idleFloat(t, 12.55).amount).toBeLessThan(1);
    });

    it("holds 1 in the middle of the gap", () => {
      for (const s of range(12.8, 17.5, 0.1)) expect(idleFloat(t, s).amount, `${s}`).toBeCloseTo(1, 6);
    });

    it("falls to 0 over the last 0.5 s, so the boss is in place when the next warning starts", () => {
      expect(idleFloat(t, 17.5).amount).toBeCloseTo(1, 6);
      expect(idleFloat(t, 17.75).amount).toBeGreaterThan(0);
      expect(idleFloat(t, 17.75).amount).toBeLessThan(1);
      expect(idleFloat(t, 17.95).amount).toBeLessThan(0.15);
      expect(idleFloat(t, 18).amount).toBe(0);
      let prev = 1;
      for (const s of range(17.5, 18, 0.025)) {
        const a = idleFloat(t, s).amount;
        expect(a, `${s}`).toBeLessThanOrEqual(prev + 1e-9);
        prev = a;
      }
    });

    it("counts the time before the first warning as a gap with no start", () => {
      expect(idleFloat(t, 0).amount).toBeCloseTo(1, 6);
      expect(idleFloat(t, 5).amount).toBeCloseTo(1, 6);
      expect(idleFloat(t, 10.95).amount).toBeLessThan(0.15);
      expect(idleFloat(t, 11).amount).toBe(0);
    });

    it("counts the time after the last strike as a gap with no end", () => {
      expect(idleFloat(t, 19.3).amount).toBe(0);
      expect(idleFloat(t, 19.8).amount).toBeCloseTo(1, 6);
      expect(idleFloat(t, 39).amount).toBeCloseTo(1, 6);
    });

    it("keeps amount in [0, 1] and x and y in [-1, 1], with x and y exactly 0 when amount is 0", () => {
      for (const s of range(0, 40, 0.01)) {
        const f = idleFloat(t, s);
        expect(f.amount).toBeGreaterThanOrEqual(0);
        expect(f.amount).toBeLessThanOrEqual(1);
        expect(Math.abs(f.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(f.y)).toBeLessThanOrEqual(1);
        if (f.amount === 0) {
          expect(f.x, `${s}`).toBe(0);
          expect(f.y, `${s}`).toBe(0);
        }
      }
    });

    it("drifts over four seconds of full float", () => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const s of range(13, 17, 1 / 60)) {
        const f = idleFloat(t, s);
        xs.push(f.x);
        ys.push(f.y);
      }
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(0.3);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(0.3);
    });

    it("moves smoothly, including through the ramps", () => {
      let prev = idleFloat(t, 0);
      for (let i = 1; i <= 40 * 120; i++) {
        const f = idleFloat(t, i / 120);
        expect(Math.abs(f.x - prev.x), `x at ${i / 120}`).toBeLessThan(0.05);
        expect(Math.abs(f.y - prev.y), `y at ${i / 120}`).toBeLessThan(0.05);
        prev = f;
      }
    });

    it("gives the same result for the same inputs, even after another query", () => {
      const a = idleFloat(t, 15.3);
      expect(idleFloat(t, 15.3)).toEqual(a);
      idleFloat(t, 3);
      idleFloat(t, 30);
      expect(idleFloat(t, 15.3)).toEqual(a);
    });
  });

  describe("with no timeline (the menu)", () => {
    it("floats at full amount", () => {
      for (const s of [0, 1.7, 50, 1234.5]) expect(idleFloat(null, s).amount, `${s}`).toBe(1);
    });

    it("drifts over four seconds", () => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const s of range(0, 4, 1 / 60)) {
        const f = idleFloat(null, s);
        xs.push(f.x);
        ys.push(f.y);
      }
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(0.3);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(0.3);
    });

    it("stays within [-1, 1] and moves smoothly", () => {
      let prev = idleFloat(null, 0);
      for (let i = 1; i <= 60 * 120; i++) {
        const f = idleFloat(null, i / 120);
        expect(Math.abs(f.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(f.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(f.x - prev.x), `x at ${i / 120}`).toBeLessThan(0.05);
        expect(Math.abs(f.y - prev.y), `y at ${i / 120}`).toBeLessThan(0.05);
        prev = f;
      }
    });

    it("gives the same result for the same inputs", () => {
      const a = idleFloat(null, 7.7);
      expect(idleFloat(null, 7.7)).toEqual(a);
      idleFloat(null, 2);
      expect(idleFloat(null, 7.7)).toEqual(a);
    });
  });
});

describe("sineWave", () => {
  const n = 40;
  const u = (i: number, count = n) => (i + 0.5) / count;

  it("returns n samples", () => {
    expect(sineWave(0.2, 40, 0.5)).toHaveLength(40);
    expect(sineWave(0.2, 7, 0.3)).toHaveLength(7);
  });

  it("is all 0 before the wave starts and once it has finished", () => {
    for (const age of [-1, -0.001, WAVE_LIFE, WAVE_LIFE + 0.001, WAVE_LIFE + 5]) {
      const w = sineWave(age, n, 0.5);
      expect(w, `${age}`).toHaveLength(n);
      expect(w.every((v) => v === 0), `${age}`).toBe(true);
    }
  });

  it("stays within [-1.3, 1.3] at every age", () => {
    for (const origin of [0, 0.5, 1]) {
      for (const age of range(0, WAVE_LIFE, WAVE_LIFE / 100)) {
        for (const v of sineWave(age, n, origin)) {
          expect(Math.abs(v), `age ${age} origin ${origin}`).toBeLessThanOrEqual(1.3);
        }
      }
    }
  });

  it("starts away from the boss and converges on it", () => {
    const w = sineWave(0.05, n, 0.5);
    const near = w.filter((_, i) => Math.abs(u(i) - 0.5) <= 0.05);
    const far = w.filter((_, i) => Math.abs(u(i) - 0.5) > 0.4);
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((v) => v === 0)).toBe(true);
    expect(far.some((v) => v !== 0)).toBe(true);
  });

  it("reaches the boss's position with real height later on", () => {
    const w = sineWave(0.4, n, 0.5);
    const near = w.filter((_, i) => Math.abs(u(i) - 0.5) <= 0.05);
    expect(near.length).toBeGreaterThan(0);
    expect(Math.max(...near.map(Math.abs))).toBeGreaterThan(0.3);
  });

  it("grows toward the boss", () => {
    const w = sineWave(0.45, n, 0.5);
    const near = Math.max(...w.filter((_, i) => Math.abs(u(i) - 0.5) < 0.15).map(Math.abs));
    const far = Math.max(...w.filter((_, i) => Math.abs(u(i) - 0.5) > 0.35).map(Math.abs));
    expect(near).toBeGreaterThan(far);
  });

  it("is a smooth sine with crests and troughs, not blocks", () => {
    const w = sineWave(0.3, 80, 0.5);
    expect(Math.max(...w)).toBeGreaterThan(0.1);
    expect(Math.min(...w)).toBeLessThan(-0.1);
  });

  it("converges from the far end when the boss is at one edge", () => {
    const w = sineWave(0.05, n, 0);
    expect(w[0]).toBe(0);
    expect(w[n - 1]).not.toBe(0);
  });

  it("gives the same result for the same inputs", () => {
    expect(sineWave(0.33, n, 0.4)).toEqual(sineWave(0.33, n, 0.4));
  });
});

describe("shockFronts", () => {
  it("returns three arcs by default and the requested count otherwise", () => {
    expect(shockFronts(0.5)).toHaveLength(3);
    expect(shockFronts(0.5, 5)).toHaveLength(5);
    expect(shockFronts(0.5, 1)).toHaveLength(1);
  });

  it("puts the lead arc at f, clamped to 0..1", () => {
    expect(shockFronts(0.4)[0]).toBeCloseTo(0.4, 9);
    expect(shockFronts(0.75)[0]).toBeCloseTo(0.75, 9);
    expect(shockFronts(-0.3)[0]).toBe(0);
    expect(shockFronts(1.7)[0]).toBe(1);
  });

  it("keeps every arc in [0, 1]", () => {
    for (const f of [-1, 0, 0.02, 0.3, 0.9, 1, 2]) {
      for (const v of shockFronts(f, 5)) {
        expect(v, `${f}`).toBeGreaterThanOrEqual(0);
        expect(v, `${f}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("trails each arc behind the one before, strictly while above 0", () => {
    for (const f of [0.1, 0.3, 0.5, 0.9, 1]) {
      const a = shockFronts(f, 5);
      for (let i = 1; i < a.length; i++) {
        expect(a[i]!, `f ${f} arc ${i}`).toBeLessThanOrEqual(a[i - 1]!);
        if (a[i]! > 0) expect(a[i]!, `f ${f} arc ${i}`).toBeLessThan(a[i - 1]!);
      }
    }
  });

  it("spaces the trailing arcs evenly, between 0.06 and 0.2 behind", () => {
    const a = shockFronts(0.9);
    const gap1 = a[0]! - a[1]!;
    const gap2 = a[1]! - a[2]!;
    expect(gap1).toBeCloseTo(gap2, 9);
    expect(gap1).toBeGreaterThanOrEqual(0.06);
    expect(gap1).toBeLessThanOrEqual(0.2);
  });

  it("keeps trailing arcs at the thrower until the lead has moved a full spacing", () => {
    const a = shockFronts(0.05);
    expect(a[0]).toBeCloseTo(0.05, 9);
    expect(a[1]).toBe(0);
    expect(a[2]).toBe(0);
  });

  it("is all 0 at f = 0 and has the lead arc at the player at f = 1", () => {
    expect(shockFronts(0)).toEqual([0, 0, 0]);
    expect(shockFronts(1)[0]).toBe(1);
    expect(shockFronts(1)[1]!).toBeLessThan(1);
  });
});
