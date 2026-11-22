import { describe, expect, test } from "vitest";
import { BeatGrid } from "../src/tempo/beatGrid.ts";

describe("BeatGrid", () => {
  const grid = BeatGrid.fromTempo([{ startTime: 0, bpm: 120 }, { startTime: 4, bpm: 60 }], 10);

  test("converts both ways across a tempo change", () => {
    expect(grid.timeAt(8)).toBeCloseTo(4);
    expect(grid.timeAt(9)).toBeCloseTo(5);
    expect(grid.beatAt(4.5)).toBeCloseTo(8.5);
    for (const t of [0.1, 2.25, 3.99, 4.01, 7.3]) expect(grid.timeAt(grid.beatAt(t))).toBeCloseTo(t, 9);
  });

  test("beat intervals follow the local tempo", () => {
    expect(grid.shift(3, -2)).toBeCloseTo(2); // 120 BPM: two beats = 1 s
    expect(grid.shift(7, -2)).toBeCloseTo(5); // 60 BPM: two beats = 2 s
    expect(grid.shift(4.5, -2)).toBeCloseTo(3.25); // half a beat at 60 BPM, then 1.5 at 120 BPM
  });

  test("extrapolates before the first and after the last beat", () => {
    expect(grid.timeAt(-1)).toBeCloseTo(-0.5);
    expect(grid.beatAt(-0.5)).toBeCloseTo(-1);
    expect(grid.covers(-0.5)).toBe(false);
  });

  test("snaps to subdivisions and reports tempo", () => {
    expect(grid.snap(1.13).time).toBeCloseTo(1);
    expect(grid.snap(1.13, 4).time).toBeCloseTo(1.125);
    expect(grid.bpmAt(1)).toBeCloseTo(120);
    expect(grid.bpmAt(6)).toBeCloseTo(60);
  });

  test("rejects unordered beats", () => {
    expect(() => new BeatGrid([0, 1, 1])).toThrow();
    expect(() => new BeatGrid([0])).toThrow();
  });
});
