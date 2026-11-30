import { describe, expect, test } from "vitest";
import { mulberry32 } from "../src/fixtures/index.ts";
import { analyzeRecording, segmentAt, tempoAt, type TempoSegment } from "../src/index.ts";

const SAMPLE_RATE = 44100;

/** A 44.1 kHz mono track: a ~90 Hz, ~150 ms decaying sine kick on every beat and a short noise snare on beats 2 and 4. */
function drumTrack(beatTimes: readonly number[], seconds: number, seed = 7) {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  const rand = mulberry32(seed);
  const noise = () => rand() * 2 - 1;
  const add = (start: number, length: number, f: (t: number) => number) => {
    const s0 = Math.round(start * SAMPLE_RATE);
    for (let i = 0; i < length && s0 + i < samples.length; i++) samples[s0 + i]! += f(i / SAMPLE_RATE);
  };
  beatTimes.forEach((t, i) => {
    add(t, Math.round(0.15 * SAMPLE_RATE), (tt) => 0.8 * Math.min(1, tt * 1000) * Math.exp(-tt / 0.05) * Math.sin(2 * Math.PI * 90 * tt));
    if (i % 4 === 1 || i % 4 === 3) add(t, Math.round(0.12 * SAMPLE_RATE), (tt) => 0.35 * Math.exp(-tt / 0.04) * noise());
  });
  return samples;
}

/** Constant-tempo beat times starting at `first`, stopping before `seconds - tail`. */
function steadyBeats(bpm: number, seconds: number, first = 0.5, tail = 0.3) {
  const times: number[] = [];
  for (let k = 0; first + (k * 60) / bpm + tail < seconds; k++) times.push(first + (k * 60) / bpm);
  return times;
}

function intervals(times: readonly number[]) {
  return times.slice(1).map((t, i) => t - times[i]!);
}

/** Largest relative deviation of any beat-to-beat interval from `expected` seconds. */
function worstIntervalError(times: readonly number[], expected: number) {
  return Math.max(...intervals(times).map((d) => Math.abs(d - expected) / expected));
}

const BPM_150 = steadyBeats(150, 40);
const SAMPLES_150 = drumTrack(BPM_150, 40);

describe("tempoHint on a 40 s exactly-150 BPM track", () => {
  const cases = [
    { hint: 75, tol: 0.3, interval: 0.8 },
    { hint: 150, tol: 0.3, interval: 0.4 },
    { hint: 300, tol: 0.6, interval: 0.2 },
  ];
  for (const { hint, tol, interval } of cases) {
    describe(`tempoHint ${hint}`, () => {
      const result = analyzeRecording(SAMPLES_150, SAMPLE_RATE, { tempoHint: hint });
      const steady = result.tempo.segments.filter((s) => s.steady);
      console.info(`tempoHint ${hint}`, {
        segments: result.tempo.segments.map((s) => ({ start: +s.start.toFixed(2), end: +s.end.toFixed(2), bpm: +s.bpm.toFixed(2), steady: s.steady })),
        beats: result.beats.length,
        worstIntervalErrorPct: result.beats.length > 1 ? +(worstIntervalError(result.beats.map((b) => b.time), interval) * 100).toFixed(2) : null,
      });

      test(`has exactly one steady segment at ${hint} +/- ${tol} BPM`, () => {
        expect(steady.length).toBe(1);
        expect(Math.abs(steady[0]!.bpm - hint)).toBeLessThanOrEqual(tol);
      });

      test(`beat-to-beat intervals are within 1% of ${interval} s`, () => {
        const times = result.beats.map((b) => b.time);
        expect(times.length).toBeGreaterThan(10);
        expect(worstIntervalError(times, interval)).toBeLessThanOrEqual(0.01);
      });
    });
  }

  test("tempoHint may lie outside an explicit [minBpm, maxBpm] range", () => {
    const result = analyzeRecording(SAMPLES_150, SAMPLE_RATE, { tempoHint: 75, beats: { minBpm: 100, maxBpm: 200 } });
    const steady = result.tempo.segments.filter((s) => s.steady);
    console.info("tempoHint 75 with range [100, 200]", { segments: result.tempo.segments.map((s) => +s.bpm.toFixed(2)) });
    expect(steady.length).toBe(1);
    expect(Math.abs(steady[0]!.bpm - 75)).toBeLessThanOrEqual(0.3);
  });
});

describe("tempo candidates", () => {
  const result = analyzeRecording(SAMPLES_150, SAMPLE_RATE);
  const candidates = result.tempo.candidates;
  console.info("candidates (no hint)", candidates);

  test("the first candidate is the chosen global tempo, 150 +/- 0.5 BPM, with score 1", () => {
    expect(Array.isArray(candidates)).toBe(true);
    expect(candidates.length).toBeGreaterThan(0);
    expect(Math.abs(candidates[0]!.bpm - 150)).toBeLessThanOrEqual(0.5);
    expect(candidates[0]!.score).toBe(1);
  });

  test("the half tempo, 75 +/- 0.5 BPM, is among the candidates", () => {
    expect(candidates.some((c) => Math.abs(c.bpm - 75) <= 0.5)).toBe(true);
  });

  test("there are at most 5 candidates, scores lie in (0, 1] and are non-increasing, BPMs are distinct", () => {
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.length).toBeLessThanOrEqual(5);
    for (const c of candidates) {
      expect(c.score).toBeGreaterThan(0);
      expect(c.score).toBeLessThanOrEqual(1);
    }
    for (let i = 1; i < candidates.length; i++) expect(candidates[i]!.score).toBeLessThanOrEqual(candidates[i - 1]!.score);
    expect(new Set(candidates.map((c) => c.bpm.toFixed(1))).size).toBe(candidates.length);
  });

  test("silence has no candidates and no beats", () => {
    const silent = analyzeRecording(new Float32Array(5 * SAMPLE_RATE), SAMPLE_RATE);
    expect(silent.beats).toEqual([]);
    expect(silent.tempo.candidates).toEqual([]);
  });

  describe("with a tempo hint of 75", () => {
    const hinted = analyzeRecording(SAMPLES_150, SAMPLE_RATE, { tempoHint: 75 });
    const hc = hinted.tempo.candidates;
    console.info("candidates (hint 75)", hc);

    test("the first candidate is the hinted tempo, 75 +/- 0.3 BPM, with score 1", () => {
      expect(hc.length).toBeGreaterThan(0);
      expect(Math.abs(hc[0]!.bpm - 75)).toBeLessThanOrEqual(0.3);
      expect(hc[0]!.score).toBe(1);
    });

    test("the double tempo, 150 +/- 0.6 BPM, is among the candidates", () => {
      expect(hc.some((c) => Math.abs(c.bpm - 150) <= 0.6)).toBe(true);
    });
  });

  describe("with a tempo hint of 300", () => {
    const hinted = analyzeRecording(SAMPLES_150, SAMPLE_RATE, { tempoHint: 300 });
    const hc = hinted.tempo.candidates;
    console.info("candidates (hint 300)", hc);

    test("the first candidate is 300 +/- 0.6 BPM and the half, 150 +/- 0.6 BPM, is among the candidates", () => {
      expect(hc.length).toBeGreaterThan(0);
      expect(Math.abs(hc[0]!.bpm - 300)).toBeLessThanOrEqual(0.6);
      expect(hc.some((c) => Math.abs(c.bpm - 150) <= 0.6)).toBe(true);
    });
  });
});

describe("per-beat snap inside steady segments (beatSnapSteady)", () => {
  // 120 BPM kicks every 0.5 s from 0.5 s; kick #20 (0-based) is displaced +6 ms.
  const kicks = steadyBeats(120, 40);
  const DISPLACED = 20;
  kicks[DISPLACED] = kicks[DISPLACED]! + 0.006;
  const samples = drumTrack(kicks, 40);
  const options = { beats: { onsets: kicks } };

  const nearestKickError = (t: number) => Math.min(...kicks.map((k) => Math.abs(k - t)));
  /** The detected beat closest to the displaced kick. */
  const beatNear = (times: readonly number[]) => times.reduce((best, t) => (Math.abs(t - kicks[DISPLACED]!) < Math.abs(best - kicks[DISPLACED]!) ? t : best));

  const plain = analyzeRecording(samples, SAMPLE_RATE, options);
  const snapped = analyzeRecording(samples, SAMPLE_RATE, { ...options, beatSnapSteady: 0.01 });
  const plainTimes = plain.beats.map((b) => b.time);
  const snappedTimes = snapped.beats.map((b) => b.time);
  console.info("beatSnapSteady", {
    kick20: +kicks[DISPLACED]!.toFixed(4),
    defaultBeat: +beatNear(plainTimes).toFixed(4),
    defaultErrMs: +(Math.abs(beatNear(plainTimes) - kicks[DISPLACED]!) * 1000).toFixed(2),
    snappedBeat: +beatNear(snappedTimes).toFixed(4),
    snappedErrMs: +(Math.abs(beatNear(snappedTimes) - kicks[DISPLACED]!) * 1000).toFixed(2),
    snappedWorstOtherMs: +(Math.max(...snappedTimes.filter((t) => Math.abs(t - kicks[DISPLACED]!) > 0.1).map(nearestKickError)) * 1000).toFixed(2),
    plain: plainTimes.length,
    snapped: snappedTimes.length,
  });

  test("by default the beat near kick #20 stays on the grid, at least 5 ms from the displaced kick", () => {
    expect(plainTimes.length).toBeGreaterThan(20);
    expect(Math.abs(beatNear(plainTimes) - kicks[DISPLACED]!)).toBeGreaterThanOrEqual(0.005);
  });

  test("beatSnapSteady 0.01 moves that beat to within 1 ms of the displaced kick", () => {
    expect(snappedTimes.length).toBeGreaterThan(20);
    expect(Math.abs(beatNear(snappedTimes) - kicks[DISPLACED]!)).toBeLessThanOrEqual(0.001);
  });

  test("beatSnapSteady 0.01 leaves every other beat within 1 ms of its kick", () => {
    const others = snappedTimes.filter((t) => Math.abs(t - kicks[DISPLACED]!) > 0.1);
    expect(others.length).toBeGreaterThan(20);
    for (const t of others) expect(nearestKickError(t)).toBeLessThanOrEqual(0.001);
  });

  test("snapped beats stay in order and keep origin \"detected\"", () => {
    for (let i = 1; i < snappedTimes.length; i++) expect(snappedTimes[i]!).toBeGreaterThan(snappedTimes[i - 1]!);
    expect(snapped.beats.length).toBeGreaterThan(0);
    for (const b of snapped.beats) expect((b as { origin?: string }).origin).toBe("detected");
  });

  test("a snap radius smaller than the displacement (2 ms) leaves the beat on the grid", () => {
    const tight = analyzeRecording(samples, SAMPLE_RATE, { ...options, beatSnapSteady: 0.002 });
    const times = tight.beats.map((b) => b.time);
    expect(times.length).toBeGreaterThan(20);
    expect(Math.abs(beatNear(times) - kicks[DISPLACED]!)).toBeGreaterThanOrEqual(0.005);
  });
});

describe("segmentAt and tempoAt", () => {
  const a: TempoSegment = { start: 0, end: 10, bpm: 120, steady: true };
  const b: TempoSegment = { start: 10, end: 20, bpm: 100, bpmEnd: 140, steady: true };
  const c: TempoSegment = { start: 25, end: 30, bpm: 90, steady: false };
  const segments = [a, b, c];

  test("segmentAt finds the segment containing t, ends inclusive", () => {
    expect(segmentAt(segments, 5)).toBe(a);
    expect(segmentAt(segments, 0)).toBe(a);
    expect(segmentAt(segments, 15)).toBe(b);
    expect(segmentAt(segments, 20)).toBe(b);
    expect(segmentAt(segments, 25)).toBe(c);
    expect(segmentAt(segments, 30)).toBe(c);
  });

  test("segmentAt returns the first segment on a shared boundary", () => {
    expect(segmentAt(segments, 10)).toBe(a);
    expect(segmentAt(segments, 10.0001)).toBe(b);
  });

  test("segmentAt returns undefined in gaps, before the first segment, after the last, and for no segments", () => {
    expect(segmentAt(segments, 22)).toBeUndefined();
    expect(segmentAt(segments, -0.001)).toBeUndefined();
    expect(segmentAt(segments, 30.001)).toBeUndefined();
    expect(segmentAt([], 5)).toBeUndefined();
  });

  test("tempoAt returns the segment bpm and steady flag when there is no bpmEnd", () => {
    expect(tempoAt(segments, 5)).toEqual({ bpm: 120, steady: true });
    expect(tempoAt(segments, 27)).toEqual({ bpm: 90, steady: false });
  });

  test("tempoAt interpolates bpm linearly by time between bpm and bpmEnd", () => {
    expect(tempoAt(segments, 10.0001)!.bpm).toBeCloseTo(100, 2);
    expect(tempoAt(segments, 12.5)!.bpm).toBeCloseTo(110, 6);
    expect(tempoAt(segments, 15)!.bpm).toBeCloseTo(120, 6);
    expect(tempoAt(segments, 17.5)!.bpm).toBeCloseTo(130, 6);
    expect(tempoAt(segments, 20)!.bpm).toBeCloseTo(140, 6);
    expect(tempoAt(segments, 15)!.steady).toBe(true);
  });

  test("tempoAt uses the first segment on a shared boundary", () => {
    expect(tempoAt(segments, 10)).toEqual({ bpm: 120, steady: true });
  });

  test("tempoAt returns undefined in gaps and outside the segments", () => {
    expect(tempoAt(segments, 22)).toBeUndefined();
    expect(tempoAt(segments, -1)).toBeUndefined();
    expect(tempoAt(segments, 31)).toBeUndefined();
    expect(tempoAt([], 5)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Related hints on a track with several tempo segments (120 BPM, then 100 BPM,
// then an accelerando 100 -> 130 BPM). The hinted result must be the unhinted
// grid scaled coherently: one subdivision phase for the whole track, no
// duplicate or out-of-order beats at segment boundaries, and endpoint tempos
// that match the beats actually kept.
function multiSegmentBeats() {
  const beats: number[] = [];
  let t = 0.5;
  while (t < 20) {
    beats.push(t);
    t += 0.5;
  }
  while (t < 40) {
    beats.push(t);
    t += 0.6;
  }
  while (t < 59.5) {
    beats.push(t);
    const bpm = 100 + (30 * (t - 40)) / 20;
    t += 60 / bpm;
  }
  return beats;
}

describe("related tempo hints on a multi-segment track", () => {
  const beats = multiSegmentBeats();
  const samples = drumTrack(beats, 60);
  const plain = analyzeRecording(samples, SAMPLE_RATE);
  const global = plain.tempo.candidates[0]!.bpm;
  const plainTimes = plain.beats.map((b) => b.time);
  const near = (a: number, list: readonly number[], tol = 0.002) => list.some((b) => Math.abs(a - b) <= tol);

  test.each([
    { factor: 0.5, label: "half" },
    { factor: 1 / 3, label: "third" },
    { factor: 2, label: "double" },
    { factor: 3, label: "triple" },
  ])("$label: beats are ordered, inside the recording, and scale the unhinted grid coherently", ({ factor }) => {
    const hinted = analyzeRecording(samples, SAMPLE_RATE, { tempoHint: global * factor });
    const times = hinted.beats.map((b) => b.time);
    for (let i = 1; i < times.length; i++) expect(times[i]!).toBeGreaterThan(times[i - 1]!);
    for (const x of times) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(60);
    }
    if (factor < 1) {
      const m = Math.round(1 / factor);
      // Every kept beat is an unhinted beat, and consecutive kept beats are exactly m unhinted beats apart.
      const idx = times.map((x) => plainTimes.findIndex((p) => Math.abs(p - x) <= 0.002));
      expect(idx.every((i) => i >= 0)).toBe(true);
      for (let i = 1; i < idx.length; i++) expect(idx[i]! - idx[i - 1]!).toBe(m);
    } else {
      // Every unhinted beat is kept, and between consecutive unhinted beats there are exactly factor - 1 new beats.
      for (const p of plainTimes) expect(near(p, times)).toBe(true);
      const firstP = plainTimes[0]!;
      const lastP = plainTimes[plainTimes.length - 1]!;
      const inside = times.filter((x) => x >= firstP - 0.002 && x <= lastP + 0.002);
      expect(inside.length).toBe((plainTimes.length - 1) * factor + 1);
    }
  });

  test.each([0.5, 2])("factor %s: segment endpoint tempos match tempoAt of the unhinted result at the kept endpoints", (factor) => {
    const hinted = analyzeRecording(samples, SAMPLE_RATE, { tempoHint: global * factor });
    for (const s of hinted.tempo.segments.filter((x) => x.steady && x.bpmEnd !== undefined)) {
      const atStart = tempoAt(plain.tempo.segments, s.start);
      const atEnd = tempoAt(plain.tempo.segments, s.end);
      if (atStart) expect(s.bpm).toBeCloseTo(atStart.bpm * factor, 0);
      if (atEnd) expect(s.bpmEnd!).toBeCloseTo(atEnd.bpm * factor, 0);
    }
  });

  test("an unrelated hint uses the hinted search", () => {
    const hinted = analyzeRecording(samples, SAMPLE_RATE, { tempoHint: global * 0.8 });
    expect(Math.abs(hinted.tempo.candidates[0]!.bpm / (global * 0.8) - 1)).toBeLessThanOrEqual(0.06);
  });
});

describe("related hints: every steady segment's beats agree with its reported tempo", () => {
  const beats = multiSegmentBeats();
  const samples = drumTrack(beats, 60);
  const global = analyzeRecording(samples, SAMPLE_RATE).tempo.candidates[0]!.bpm;

  test.each([0.5, 1 / 3, 2, 3])("factor %s", (factor) => {
    const hinted = analyzeRecording(samples, SAMPLE_RATE, { tempoHint: global * factor });
    const times = hinted.beats.map((b) => b.time);
    const steady = hinted.tempo.segments.filter((s) => s.steady);
    expect(steady.length).toBeGreaterThan(0);
    for (const s of steady) {
      const inside = times.filter((t) => t >= s.start - 1e-6 && t <= s.end + 1e-6);
      expect(inside.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < inside.length; i++) {
        const mid = (inside[i]! + inside[i - 1]!) / 2;
        const reported = tempoAt([s], mid)!.bpm;
        expect(Math.abs(60 / (inside[i]! - inside[i - 1]!) / reported - 1)).toBeLessThan(0.01);
      }
      // Endpoint tempos match the first and last intervals of the segment. bpm is the tempo AT the
      // first beat while an interval measures the tempo half an interval later, so on a changing
      // tempo allow the change over that half interval on top of 1%.
      const first = 60 / (inside[1]! - inside[0]!);
      const last = 60 / (inside[inside.length - 1]! - inside[inside.length - 2]!);
      const span = s.end - s.start;
      const drift = (gap: number) => (s.bpmEnd === undefined ? 0 : (Math.abs(s.bpmEnd - s.bpm) / s.bpm) * (gap / span));
      expect(Math.abs(first / s.bpm - 1)).toBeLessThan(0.01 + drift(inside[1]! - inside[0]!));
      expect(Math.abs(last / (s.bpmEnd ?? s.bpm) - 1)).toBeLessThan(0.01 + drift(inside[inside.length - 1]! - inside[inside.length - 2]!));
    }
  });
});
