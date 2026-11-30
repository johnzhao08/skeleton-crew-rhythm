import { describe, expect, test } from "vitest";
import { mulberry32 } from "../src/fixtures/index.ts";
import { analyzeRecording, matchEvents } from "../src/index.ts";

type Segment = { start: number; end: number; bpm: number; bpmEnd?: number; steady: boolean };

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

/** Beat times from integrating a tempo curve: t_{k+1} = t_k + 60 / bpm(t_k). Beats start at `first` and stop before `seconds - tail`. */
function integrateBeats(bpmAt: (t: number) => number, seconds: number, first = 0.5, tail = 0.3) {
  const times: number[] = [];
  for (let t = first; t + tail < seconds; t += 60 / bpmAt(t)) times.push(t);
  return times;
}

/** True beats from 1 s after the first beat to 1 s before the last. */
function playedSpan(beats: readonly number[]) {
  const lo = beats[0]! + 1;
  const hi = beats[beats.length - 1]! - 1;
  return { lo, hi, inSpan: beats.filter((t) => t >= lo && t <= hi) };
}

function segmentsOf(result: ReturnType<typeof analyzeRecording>): Segment[] {
  return (result.tempo as { segments?: Segment[] }).segments ?? [];
}

/** Worst distance from a detected beat inside the span to its nearest true beat, in seconds. */
function worstBeatError(detected: readonly number[], truth: readonly number[]) {
  let worst = 0;
  let at = 0;
  for (const d of detected) {
    let nearest = Infinity;
    for (const t of truth) nearest = Math.min(nearest, Math.abs(d - t));
    if (nearest > worst) {
      worst = nearest;
      at = d;
    }
  }
  return { worst, at };
}

/** Shared acceptance check: every detected beat in the played span is within 15 ms of a true beat, and recall at 30 ms is at least 0.95. */
function describeTracking(name: string, beats: number[], result: ReturnType<typeof analyzeRecording>) {
  const { lo, hi, inSpan } = playedSpan(beats);
  const detected = result.beats.map((b) => b.time).filter((t) => t >= lo && t <= hi);
  const report = matchEvents(detected, inSpan, 0.03);
  const worst = worstBeatError(detected, beats);
  console.info(`${name} beats`, {
    trueInSpan: inSpan.length,
    detectedInSpan: detected.length,
    worstErrorMs: +(worst.worst * 1000).toFixed(1),
    worstAt: +worst.at.toFixed(2),
    recall: +report.recall.toFixed(3),
    segments: segmentsOf(result).map((s) => ({ start: +s.start.toFixed(2), end: +s.end.toFixed(2), bpm: +s.bpm.toFixed(2), bpmEnd: s.bpmEnd === undefined ? undefined : +s.bpmEnd.toFixed(2), steady: s.steady })),
  });

  test("every detected beat in the played span is within 15 ms of a true beat", () => {
    expect(detected.length).toBeGreaterThan(0);
    // "some true beat": any true beat, so a detected beat at the span edge may match one just outside it.
    const far = detected.filter((d) => !beats.some((t) => Math.abs(d - t) <= 0.015)).map((d) => +d.toFixed(3));
    expect(far.slice(0, 8)).toEqual([]);
  });

  test("recall at 30 ms over the played span is at least 0.95", () => {
    expect(report.recall).toBeGreaterThanOrEqual(0.95);
  });
}

describe("a 60 s accelerando from 100 to 130 BPM", () => {
  // bpm(t) rises linearly: 100 at t = 0, 130 at t = 60.
  const bpmAt = (t: number) => 100 + (30 * t) / 60;
  const beats = integrateBeats(bpmAt, 60);
  const samples = drumTrack(beats, 60);
  const result = analyzeRecording(samples, SAMPLE_RATE);
  const segments = segmentsOf(result);

  describeTracking("accelerando", beats, result);

  test("at least 90% of beats lie in segments that have bpmEnd", () => {
    const withEnd = segments.filter((s) => s.bpmEnd !== undefined);
    const covered = result.beats.filter((b) => withEnd.some((s) => b.time >= s.start - 1e-3 && b.time <= s.end + 1e-3)).length;
    console.info("accelerando bpmEnd coverage", { covered, total: result.beats.length, fraction: +(covered / Math.max(1, result.beats.length)).toFixed(3) });
    expect(result.beats.length).toBeGreaterThan(0);
    expect(covered / result.beats.length).toBeGreaterThanOrEqual(0.9);
  });

  test("every segment with bpmEnd is steady, has bpm and bpmEnd within [98, 132], and bpmEnd > bpm", () => {
    const withEnd = segments.filter((s) => s.bpmEnd !== undefined);
    expect(withEnd.length).toBeGreaterThan(0);
    for (const s of withEnd) {
      expect(s.steady).toBe(true);
      expect(s.bpm).toBeGreaterThanOrEqual(98);
      expect(s.bpm).toBeLessThanOrEqual(132);
      expect(s.bpmEnd!).toBeGreaterThanOrEqual(98);
      expect(s.bpmEnd!).toBeLessThanOrEqual(132);
      expect(s.bpmEnd!).toBeGreaterThan(s.bpm);
    }
  });
});

describe("a 60 s drifting tempo, 120 BPM +/- 2% with a 30 s period", () => {
  const bpmAt = (t: number) => 120 * (1 + 0.02 * Math.sin((2 * Math.PI * t) / 30));
  const beats = integrateBeats(bpmAt, 60);
  const samples = drumTrack(beats, 60);
  const result = analyzeRecording(samples, SAMPLE_RATE);

  describeTracking("drift", beats, result);
});

describe("a short tempo change: 120 BPM, 8 beats at 100 BPM, then 120 BPM until 40 s", () => {
  // Beats at 120 BPM until 20 s. The first beat at or after 20 s is the first slow beat;
  // the 8 slow beats are 0.6 s apart. After the eighth slow beat, 120 BPM resumes.
  const beats: number[] = [];
  let t = 0.5;
  while (t < 20) {
    beats.push(t);
    t += 0.5;
  }
  const slow: number[] = [];
  for (let j = 0; j < 8; j++) slow.push(t + 0.6 * j);
  beats.push(...slow);
  for (let u = slow[7]! + 0.6; u + 0.3 < 40; u += 0.5) beats.push(u);
  const samples = drumTrack(beats, 40);
  const result = analyzeRecording(samples, SAMPLE_RATE);
  const segments = segmentsOf(result);

  describeTracking("short change", beats, result);

  test("a segment at 100 +/- 2 BPM covers at least 6 of the 8 slow beats", () => {
    const candidates = segments.filter((s) => Math.abs(s.bpm - 100) <= 2 && (s.bpmEnd === undefined || Math.abs(s.bpmEnd - 100) <= 2));
    const coverage = candidates.map((s) => slow.filter((b) => b >= s.start - 1e-3 && b <= s.end + 1e-3).length);
    console.info("short change slow beats", { slow: slow.map((b) => +b.toFixed(2)), coverage });
    expect(candidates.length).toBeGreaterThan(0);
    expect(Math.max(...coverage)).toBeGreaterThanOrEqual(6);
  });
});

describe("a constant 128 BPM track keeps one straight steady segment", () => {
  const period = 60 / 128;
  const beats = integrateBeats(() => 128, 40);
  const samples = drumTrack(beats, 40);
  const result = analyzeRecording(samples, SAMPLE_RATE);
  const segments = segmentsOf(result);
  const steady = segments.filter((s) => s.steady);
  const times = result.beats.map((b) => b.time);
  console.info("constant 128 segments", segments);

  test("has exactly one steady segment, with no bpmEnd, at 128 BPM +/- 0.3", () => {
    expect(steady).toHaveLength(1);
    expect(steady[0]!.bpmEnd).toBeUndefined();
    expect(Math.abs(steady[0]!.bpm - 128)).toBeLessThanOrEqual(0.3);
  });

  test("every beat-to-beat interval is within 0.5% of 60/128 s", () => {
    expect(times.length).toBeGreaterThan(60);
    const bad: string[] = [];
    for (let i = 1; i < times.length; i++) {
      const d = times[i]! - times[i - 1]!;
      if (Math.abs(d - period) > period * 0.005) bad.push(`#${i} at ${times[i]!.toFixed(3)}s: ${(d * 1000).toFixed(1)} ms`);
    }
    expect(bad.slice(0, 8)).toEqual([]);
  });
});

// The short change must not depend on which accent the slow section starts on.
describe.each([0.25, 0.375])("the same short tempo change with the first beat at %s s", (firstBeat) => {
  const beats: number[] = [];
  let t = firstBeat;
  while (t < 20) {
    beats.push(t);
    t += 0.5;
  }
  const slow: number[] = [];
  for (let j = 0; j < 8; j++) slow.push(t + 0.6 * j);
  beats.push(...slow);
  for (let u = slow[7]! + 0.6; u + 0.3 < 40; u += 0.5) beats.push(u);
  const result = analyzeRecording(drumTrack(beats, 40), SAMPLE_RATE);
  const segments = segmentsOf(result);
  describeTracking(`short change @${firstBeat}`, beats, result);
  test("a segment at 100 +/- 2 BPM covers at least 6 of the 8 slow beats", () => {
    const candidates = segments.filter((s) => Math.abs(s.bpm - 100) <= 2 && (s.bpmEnd === undefined || Math.abs(s.bpmEnd - 100) <= 2));
    const coverage = candidates.map((s) => slow.filter((b) => b >= s.start - 1e-3 && b <= s.end + 1e-3).length);
    expect(candidates.length).toBeGreaterThan(0);
    expect(Math.max(0, ...coverage)).toBeGreaterThanOrEqual(6);
  });
});

/** Beats at `fast` BPM, then `count` beats at `slow` BPM from about 20 s, then `fast` again until 40 s. */
function shortChange(firstBeat: number, fast: number, slow: number, count: number) {
  const beats: number[] = [];
  let t = firstBeat;
  while (t < 20) {
    beats.push(t);
    t += 60 / fast;
  }
  const slowBeats: number[] = [];
  for (let j = 0; j < count; j++) slowBeats.push(t + (60 / slow) * j);
  beats.push(...slowBeats);
  for (let u = slowBeats[count - 1]! + 60 / slow; u + 0.3 < 40; u += 60 / fast) beats.push(u);
  return { beats, slowBeats };
}

// Other short changes: fewer beats, and other tempi.
describe.each([
  { fast: 120, slow: 100, count: 6, firstBeat: 0.5 },
  { fast: 120, slow: 100, count: 6, firstBeat: 0.25 },
  { fast: 140, slow: 110, count: 8, firstBeat: 0.5 },
  { fast: 140, slow: 110, count: 8, firstBeat: 0.3 },
])("a short change of $count beats from $fast to $slow BPM (first beat $firstBeat s)", ({ fast, slow, count, firstBeat }) => {
  const { beats, slowBeats } = shortChange(firstBeat, fast, slow, count);
  const result = analyzeRecording(drumTrack(beats, 40), SAMPLE_RATE);
  describeTracking(`short change ${fast}->${slow} x${count} @${firstBeat}`, beats, result);
  test("the slow beats are found within 15 ms", () => {
    for (const b of slowBeats) {
      const nearest = result.beats.reduce((best, m) => Math.min(best, Math.abs(m.time - b)), Infinity);
      expect(nearest).toBeLessThanOrEqual(0.015);
    }
  });
});
