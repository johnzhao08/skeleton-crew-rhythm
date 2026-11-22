import { describe, expect, test } from "vitest";
import { analyzeRecording } from "../src/analysis/analyze.ts";
import { matchEvents } from "../src/analysis/evaluate.ts";
import { fft } from "../src/analysis/fft.ts";
import { generateDemoTrack } from "../src/fixtures/index.ts";

describe("fft", () => {
  test("matches a naive DFT", () => {
    const n = 16;
    const x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + 0.3 * Math.cos(i * 2.1));
    const re = Float64Array.from(x);
    const im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0;
      let m = 0;
      for (let t = 0; t < n; t++) {
        r += x[t]! * Math.cos((-2 * Math.PI * k * t) / n);
        m += x[t]! * Math.sin((-2 * Math.PI * k * t) / n);
      }
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(m, 9);
    }
  });
});

describe("analysis on the demo track", () => {
  const track = generateDemoTrack();
  const result = analyzeRecording(track.samples, track.sampleRate);
  const loud = [...new Set(track.hits.filter((h) => h.instrument !== "hat").map((h) => h.time))];

  test("finds kick, snare and stab onsets within 10 ms", () => {
    const report = matchEvents(result.onsets.map((o) => o.time), loud, 0.01);
    console.info("onsets", { detected: result.onsets.length, ...report, missed: report.missed.length, extra: report.extra.length });
    expect(report.recall).toBeGreaterThan(0.95);
    expect(report.meanAbsError).toBeLessThan(0.004);
  });

  test("tracks beats through the tempo change", () => {
    const report = matchEvents(result.beats.map((b) => b.time), track.beats, 0.05);
    console.info("beats", { detected: result.beats.length, truth: track.beats.length, ...report });
    console.info("tempo", result.tempo.bpm.map((b) => b.toFixed(1)).join(" "));
    expect(report.f1).toBeGreaterThan(0.9);
    expect(report.meanAbsError).toBeLessThan(0.01);
  });

  test("labels kicks low and snares mid", () => {
    const at = (t: number) => result.onsets.find((o) => Math.abs(o.time - t) < 0.01);
    const kick = track.hits.find((h) => h.instrument === "kick" && !track.hits.some((o) => o !== h && o.instrument === "snare" && Math.abs(o.time - h.time) < 0.01))!;
    const snare = track.hits.find((h) => h.instrument === "snare")!;
    expect(at(kick.time)?.band).toBe("low");
    expect(at(snare.time)?.band).toBe("mid");
    const hat = track.hits.find((h) => h.instrument === "hat" && !track.hits.some((o) => o !== h && o.instrument !== "hat" && Math.abs(o.time - h.time) < 0.02))!;
    expect(at(hat.time)?.band).toBe("high");
  });
});

test("the demo track has a snare at 12.384 s, as in the brief", () => {
  const track = generateDemoTrack();
  expect(track.hits.some((h) => h.instrument === "snare" && Math.abs(h.time - 12.384) < 1e-9)).toBe(true);
});
