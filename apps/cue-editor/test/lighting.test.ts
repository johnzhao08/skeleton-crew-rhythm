import { compileChart, createChart, CueTimeline, type Cue } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { lightingAt } from "../src/lighting.ts";

function timeline(cues: Cue[]): CueTimeline {
  const chart = createChart({ name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 }, { cues });
  return new CueTimeline(compileChart(chart).cues);
}

const fadeUp: Cue = { id: "up", kind: "fade", at: { type: "time", time: 4 }, length: { seconds: 2 }, data: { from: 0, to: 1 } };
const fadeDown: Cue = { id: "down", kind: "fade", at: { type: "time", time: 8 }, length: { seconds: 4 }, data: { from: 1, to: 0.2 } };

describe("lightingAt", () => {
  it("is dark before the first fade", () => {
    expect(lightingAt(timeline([fadeUp]), 1).level).toBe(0);
  });

  it("shows the halfway level when seeking into the middle of a fade", () => {
    expect(lightingAt(timeline([fadeUp]), 5).level).toBeCloseTo(0.5, 9);
  });

  it("holds the last fade's end level after it finishes", () => {
    expect(lightingAt(timeline([fadeUp, fadeDown]), 7).level).toBeCloseTo(1, 9);
    expect(lightingAt(timeline([fadeUp, fadeDown]), 20).level).toBeCloseTo(0.2, 9);
  });

  it("ramps a fade down from its own from level", () => {
    expect(lightingAt(timeline([fadeUp, fadeDown]), 10).level).toBeCloseTo(0.6, 9);
  });

  it("defaults a fade to 0 → 1 when it has no levels", () => {
    const plain: Cue = { id: "p", kind: "fade", at: { type: "time", time: 0 }, length: { seconds: 4 } };
    expect(lightingAt(timeline([plain]), 1).level).toBeCloseTo(0.25, 9);
  });

  it("is a pure function of song time, whatever time was asked before", () => {
    const tl = timeline([fadeUp, fadeDown]);
    const direct = lightingAt(tl, 9);
    lightingAt(tl, 25);
    lightingAt(tl, 0);
    expect(lightingAt(tl, 9)).toEqual(direct);
  });

  it("reports an active warning's progress and nothing outside it", () => {
    const warn: Cue = { id: "w", kind: "warning", at: { type: "time", time: 2 }, length: { seconds: 1 } };
    expect(lightingAt(timeline([warn]), 2.25).warning).toBeCloseTo(0.25, 9);
    expect(lightingAt(timeline([warn]), 3.5).warning).toBeNull();
  });

  it("bursts on a slam or flash and decays over 250 ms", () => {
    const flash: Cue = { id: "f", kind: "flash", at: { type: "time", time: 3 } };
    const tl = timeline([flash]);
    expect(lightingAt(tl, 2.99).burst).toBe(0);
    expect(lightingAt(tl, 3).burst).toBeCloseTo(1, 9);
    expect(lightingAt(tl, 3.125).burst).toBeCloseTo(0.5, 9);
    expect(lightingAt(tl, 3.25).burst).toBe(0);
  });
});
