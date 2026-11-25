import { describe, expect, test } from "vitest";
import { analyzeRecording } from "../src/analysis/analyze.ts";
import { matchEvents } from "../src/analysis/evaluate.ts";
import { fft } from "../src/analysis/fft.ts";
import { generateDemoTrack, mulberry32 } from "../src/fixtures/index.ts";
import { analyzeRecording as analyzeViaIndex, matchEvents as matchViaIndex } from "../src/index.ts";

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

type Segment = { start: number; end: number; bpm: number; steady: boolean };

describe("tempo segments on the demo track", () => {
  const track = generateDemoTrack();
  const result = analyzeViaIndex(track.samples, track.sampleRate);
  const segments = (result.tempo as { segments?: Segment[] }).segments;
  const steady = (segments ?? []).filter((s) => s.steady);

  test("exposes tempo.segments next to the per-window tempo curve", () => {
    expect(Array.isArray(segments)).toBe(true);
    expect(result.tempo.times.length).toBeGreaterThan(0);
    expect(result.tempo.bpm.length).toBe(result.tempo.times.length);
  });

  test("segments are in time order and cover every tracked beat", () => {
    expect(segments?.length ?? 0).toBeGreaterThan(0);
    for (let i = 1; i < segments!.length; i++) expect(segments![i]!.start).toBeGreaterThanOrEqual(segments![i - 1]!.start);
    for (const s of segments!) expect(s.end).toBeGreaterThanOrEqual(s.start);
    for (const b of result.beats) {
      expect(segments!.some((s) => b.time >= s.start - 1e-3 && b.time <= s.end + 1e-3)).toBe(true);
    }
  });

  test("finds exactly two steady segments, at 100 and 128 BPM", () => {
    expect(steady).toHaveLength(2);
    expect(Math.abs(steady[0]!.bpm - 100)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(steady[1]!.bpm - 128)).toBeLessThanOrEqual(0.5);
  });

  test("the 128 BPM segment starts within 0.6 s of the change at 10.04 s", () => {
    expect(steady).toHaveLength(2);
    expect(Math.abs(steady[1]!.start - 10.04)).toBeLessThanOrEqual(0.6);
  });
});

/** A 60 s, 44.1 kHz, exactly 150 BPM track with kicks, hats, snares and flams. */
function steadyFlamTrack() {
  const sampleRate = 44100;
  const period = 0.4;
  const first = 0.4;
  const samples = new Float32Array(sampleRate * 60);
  const rand = mulberry32(1234);
  const add = (start: number, length: number, f: (t: number, i: number) => number) => {
    const s0 = Math.round(start * sampleRate);
    for (let i = 0; i < length && s0 + i < samples.length; i++) samples[s0 + i]! += f(i / sampleRate, i);
  };
  const noise = () => rand() * 2 - 1;
  const kickTimes: number[] = [];
  for (let i = 0; first + i * period + 0.2 < 60; i++) {
    const t = first + i * period;
    kickTimes.push(t);
    // low decaying sine, ~90 Hz, ~150 ms
    add(t, Math.round(0.15 * sampleRate), (tt) => 0.8 * Math.min(1, tt * 1000) * Math.exp(-tt / 0.05) * Math.sin(2 * Math.PI * 90 * tt));
    // noise snare on beats 2 and 4
    if (i % 4 === 1 || i % 4 === 3) add(t, Math.round(0.12 * sampleRate), (tt) => 0.35 * Math.exp(-tt / 0.04) * noise());
    // flam: an extra short burst 20 ms after every third beat
    if (i % 3 === 0) add(t + 0.02, Math.round(0.012 * sampleRate), (tt) => 0.3 * Math.exp(-tt / 0.004) * noise());
  }
  // hats on every eighth note, high-passed by differencing the noise
  for (let j = 0; first + j * (period / 2) + 0.1 < 60; j++) {
    let prev = 0;
    add(first + j * (period / 2), Math.round(0.015 * sampleRate), (tt) => {
      const n = noise();
      const v = 0.08 * Math.exp(-tt / 0.004) * (n - prev);
      prev = n;
      return v;
    });
  }
  return { samples, sampleRate, kickTimes };
}

describe("a steady 150 BPM track with flams", () => {
  const track = steadyFlamTrack();
  const result = analyzeViaIndex(track.samples, track.sampleRate);
  const beatTimes = result.beats.map((b) => b.time);

  test("every beat-to-beat interval is within 1% of 0.4 s", () => {
    expect(beatTimes.length).toBeGreaterThan(100);
    const bad: string[] = [];
    for (let i = 1; i < beatTimes.length; i++) {
      const d = beatTimes[i]! - beatTimes[i - 1]!;
      if (Math.abs(d - 0.4) > 0.004) bad.push(`#${i} at ${beatTimes[i]!.toFixed(3)}s: ${(d * 1000).toFixed(1)} ms`);
    }
    expect(bad.slice(0, 8)).toEqual([]);
  });

  test("every reported tempo value is between 149.5 and 150.5 BPM", () => {
    expect(result.tempo.bpm.length).toBeGreaterThan(0);
    const bad = result.tempo.bpm.filter((b) => !(b >= 149.5 && b <= 150.5));
    expect(bad.slice(0, 8)).toEqual([]);
  });

  test("has exactly one steady segment, at 150 BPM +/- 0.3", () => {
    const segments = (result.tempo as { segments?: Segment[] }).segments ?? [];
    const steady = segments.filter((s) => s.steady);
    expect(steady).toHaveLength(1);
    expect(Math.abs(steady[0]!.bpm - 150)).toBeLessThanOrEqual(0.3);
  });

  test("beats line up with the kicks", () => {
    const report = matchViaIndex(beatTimes, track.kickTimes, 0.03);
    console.info("flam track beats", { detected: beatTimes.length, truth: track.kickTimes.length, f1: report.f1, meanAbsError: report.meanAbsError });
    expect(report.f1).toBeGreaterThan(0.95);
  });
});

describe("long recordings", () => {
  test("a recording with at least 150,000 spectral frames does not crash", { timeout: 120_000 }, () => {
    // 8 kHz with hop 32 reaches 150,000 frames in ~10 minutes of audio, using far less memory
    // than 13 minutes at 44.1 kHz with the default hop of 256.
    const sampleRate = 8000;
    const hop = 32;
    const seconds = 620;
    const samples = new Float32Array(sampleRate * seconds);
    expect(Math.ceil(samples.length / hop)).toBeGreaterThanOrEqual(150_000);
    const rand = mulberry32(99);
    for (let i = 0; i < samples.length; i++) samples[i] = (rand() * 2 - 1) * 0.005;
    const clickLength = Math.round(0.01 * sampleRate);
    for (let t = 0.5; t < seconds - 0.1; t += 0.5) {
      const s0 = Math.round(t * sampleRate);
      for (let i = 0; i < clickLength; i++) samples[s0 + i]! += 0.6 * Math.exp(-i / (0.002 * sampleRate)) * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
    }
    const result = analyzeViaIndex(samples, sampleRate, { spectral: { hop } });
    expect(result.duration).toBeCloseTo(seconds, 0);
    expect(Array.isArray(result.beats)).toBe(true);
  });
});

interface ClickTrackOptions {
  /** Beat times in seconds. A kick is placed on each one. */
  beatTimes: readonly number[];
  seconds: number;
  seed?: number;
  /** Noise snare on beats 2 and 4 (index % 4 is 1 or 3). */
  snare?: boolean;
  /** Eighth-note hats, as a fraction of the kick amplitude (0.8). Omit for none. */
  hatLevel?: number;
  /** A short noise transient this many seconds before every beat, at 0.25 of the kick amplitude. */
  preTransient?: number;
}

/** A 44.1 kHz synthetic track: decaying low sine kicks on the given beats, plus optional snares, hats and pre-beat transients. */
function clickTrack(options: ClickTrackOptions) {
  const sampleRate = 44100;
  const samples = new Float32Array(Math.round(options.seconds * sampleRate));
  const rand = mulberry32(options.seed ?? 7);
  const noise = () => rand() * 2 - 1;
  const add = (start: number, length: number, f: (t: number) => number) => {
    const s0 = Math.round(start * sampleRate);
    for (let i = 0; i < length && s0 + i < samples.length; i++) if (s0 + i >= 0) samples[s0 + i]! += f(i / sampleRate);
  };
  const kickAmp = 0.8;
  options.beatTimes.forEach((t, i) => {
    add(t, Math.round(0.15 * sampleRate), (tt) => kickAmp * Math.min(1, tt * 1000) * Math.exp(-tt / 0.05) * Math.sin(2 * Math.PI * 90 * tt));
    if (options.snare && (i % 4 === 1 || i % 4 === 3)) add(t, Math.round(0.12 * sampleRate), (tt) => 0.35 * Math.exp(-tt / 0.04) * noise());
    if (options.preTransient !== undefined) add(t - options.preTransient, Math.round(0.01 * sampleRate), (tt) => kickAmp * 0.25 * Math.exp(-tt / 0.003) * noise());
    if (options.hatLevel !== undefined) {
      const next = options.beatTimes[i + 1] ?? t + (t - (options.beatTimes[i - 1] ?? t - 0.5));
      add((t + next) / 2, Math.round(0.03 * sampleRate), (tt) => kickAmp * options.hatLevel! * Math.exp(-tt / 0.01) * noise());
    }
  });
  return { samples, sampleRate, duration: samples.length / sampleRate };
}

/** Beats at a fixed BPM from `first` until `seconds - tail`. */
function steadyBeats(bpm: number, seconds: number, first = 0.5, tail = 0.3) {
  const period = 60 / bpm;
  const times: number[] = [];
  for (let t = first; t + tail < seconds; t += period) times.push(t);
  return times;
}

function segmentsOf(result: ReturnType<typeof analyzeRecording>): Segment[] {
  return (result.tempo as { segments?: Segment[] }).segments ?? [];
}

describe("fast steady tempos keep the beat level", () => {
  for (const bpm of [170, 180]) {
    describe(`${bpm} BPM`, () => {
      const beatTimes = steadyBeats(bpm, 40);
      const track = clickTrack({ beatTimes, seconds: 40, snare: true });
      const result = analyzeViaIndex(track.samples, track.sampleRate);
      const steady = segmentsOf(result).filter((s) => s.steady);

      test(`has exactly one steady segment at ${bpm} BPM +/- 0.5`, () => {
        console.info(`${bpm} bpm segments`, segmentsOf(result));
        expect(steady).toHaveLength(1);
        expect(Math.abs(steady[0]!.bpm - bpm)).toBeLessThanOrEqual(0.5);
      });

      test("reports about one beat per kick, not half or double", () => {
        const played = beatTimes[beatTimes.length - 1]! - beatTimes[0]!;
        const expected = Math.round((played * bpm) / 60) + 1;
        console.info(`${bpm} bpm beats`, { detected: result.beats.length, expected });
        expect(Math.abs(result.beats.length - expected)).toBeLessThanOrEqual(3);
      });
    });
  }
});

describe("a slow tempo with quieter subdivisions is not doubled", () => {
  const beatTimes = steadyBeats(90, 40);
  const track = clickTrack({ beatTimes, seconds: 40, snare: true, hatLevel: 0.25 });
  const result = analyzeViaIndex(track.samples, track.sampleRate);

  test("has exactly one steady segment at 90 BPM +/- 0.5", () => {
    const steady = segmentsOf(result).filter((s) => s.steady);
    console.info("90 bpm segments", segmentsOf(result));
    expect(steady).toHaveLength(1);
    expect(Math.abs(steady[0]!.bpm - 90)).toBeLessThanOrEqual(0.5);
  });
});

describe("silence and degenerate input", () => {
  const quietNoise = (seconds: number) => {
    const rand = mulberry32(5);
    const samples = new Float32Array(Math.round(seconds * 44100));
    for (let i = 0; i < samples.length; i++) samples[i] = (rand() * 2 - 1) * 1e-4;
    return samples;
  };
  const inputs: [string, () => Float32Array][] = [
    ["an empty buffer", () => new Float32Array(0)],
    ["10 s of zeros", () => new Float32Array(44100 * 10)],
    ["0.05 s of zeros", () => new Float32Array(Math.round(44100 * 0.05))],
    ["10 s of very quiet white noise", () => quietNoise(10)],
  ];
  for (const [name, make] of inputs) {
    test(`${name}: no beats, no segments, no throw`, () => {
      const samples = make();
      let result: ReturnType<typeof analyzeRecording> | undefined;
      expect(() => {
        result = analyzeViaIndex(samples, 44100);
      }).not.toThrow();
      expect(result!.beats).toEqual([]);
      const segments = (result!.tempo as { segments?: Segment[] }).segments;
      expect(Array.isArray(segments)).toBe(true);
      expect(segments).toEqual([]);
    });
  }
});

describe("beats and segments stay inside the recording", () => {
  /** 60 s accelerando from 100 to 130 BPM: bpm(t) = 100 + t/2, beat n where (100 t + t^2 / 4) / 60 = n. */
  const accelBeats: number[] = [];
  for (let n = 0; ; n++) {
    const t = 2 * (-100 + Math.sqrt(10000 + 60 * n));
    if (t + 0.3 >= 60) break;
    if (t >= 0.5) accelBeats.push(t);
  }
  const demo = generateDemoTrack();
  const flam = steadyFlamTrack();
  const accel = clickTrack({ beatTimes: accelBeats, seconds: 60 });
  const cases: [string, Float32Array, number][] = [
    ["the demo track", demo.samples, demo.sampleRate],
    ["the steady flam track", flam.samples, flam.sampleRate],
    ["a 100 to 130 BPM accelerando", accel.samples, accel.sampleRate],
  ];
  for (const [name, samples, sampleRate] of cases) {
    test(`${name}: every beat and segment lies within [0, duration)`, () => {
      const result = analyzeViaIndex(samples, sampleRate);
      const duration = samples.length / sampleRate;
      expect(result.beats.length).toBeGreaterThan(0);
      const outside: string[] = [];
      for (const b of result.beats) if (!(b.time >= 0 && b.time < duration)) outside.push(`beat ${b.time}`);
      for (const s of segmentsOf(result)) {
        if (!(s.start >= 0 && s.start < duration)) outside.push(`segment start ${s.start}`);
        if (!(s.end >= 0 && s.end < duration)) outside.push(`segment end ${s.end}`);
      }
      expect(outside.slice(0, 8)).toEqual([]);
    });
  }
});

describe("beat phase follows the nearest onset", () => {
  // The kick sits exactly on each beat. The onset list (normally from detectOnsets)
  // also holds a competing transient 20 ms before every beat, so the phase step must
  // pick the on-beat onset, not the first one inside its 30 ms search window.
  // (Rendering the early transient as audio cannot test this: it then dominates the
  // spectral flux and becomes the only detected onset.)
  const beatTimes = steadyBeats(120, 40);
  const track = clickTrack({ beatTimes, seconds: 40 });
  const onsets = beatTimes.flatMap((t) => [t - 0.02, t]);
  const result = analyzeViaIndex(track.samples, track.sampleRate, { beats: { onsets } });

  test("the grid is not pulled toward a competing onset 20 ms before each beat", () => {
    const report = matchViaIndex(result.beats.map((b) => b.time), beatTimes, 0.03);
    console.info("pre-transient beats", { detected: result.beats.length, truth: beatTimes.length, matched: report.matched, meanError: report.meanError });
    expect(report.matched).toBeGreaterThan(beatTimes.length * 0.9);
    expect(Math.abs(report.meanError)).toBeLessThanOrEqual(0.005);
  });
});

/**
 * A 40 s, 44.1 kHz, 90 BPM rhythm with no kick: differenced-noise hats on every beat and
 * snares on beats 2 and 4, over a quiet low-passed noise bed (RMS 0.01) that has no rhythm.
 */
function highOnlyTrack(seed: number) {
  const sampleRate = 44100;
  const seconds = 40;
  const samples = new Float32Array(sampleRate * seconds);
  const rand = mulberry32(seed);
  const noise = () => rand() * 2 - 1;
  const add = (start: number, length: number, amp: number, decay: number) => {
    const s0 = Math.round(start * sampleRate);
    let prev = 0;
    for (let i = 0; i < length && s0 + i < samples.length; i++) {
      const n = noise();
      samples[s0 + i]! += amp * Math.exp(-i / sampleRate / decay) * (n - prev);
      prev = n;
    }
  };
  const beatTimes = steadyBeats(90, seconds);
  beatTimes.forEach((t, i) => {
    add(t, Math.round(0.03 * sampleRate), 0.2, 0.01);
    if (i % 4 === 1 || i % 4 === 3) add(t, Math.round(0.12 * sampleRate), 0.35, 0.04);
  });
  // One-pole low-pass (~140 Hz) noise bed, scaled to RMS 0.01.
  const bed = new Float64Array(samples.length);
  let y = 0;
  for (let i = 0; i < bed.length; i++) {
    y += 0.02 * (noise() - y);
    bed[i] = y;
  }
  let sq = 0;
  for (const v of bed) sq += v * v;
  const scale = 0.01 / Math.sqrt(sq / bed.length);
  for (let i = 0; i < samples.length; i++) samples[i]! += bed[i]! * scale;
  return { samples, sampleRate };
}

describe("a quiet unrhythmic low band does not double the tempo", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    test(`seed ${seed}: one steady segment at 90 BPM +/- 0.5`, () => {
      const track = highOnlyTrack(seed);
      const result = analyzeViaIndex(track.samples, track.sampleRate);
      const steady = segmentsOf(result).filter((s) => s.steady);
      console.info(`high-only 90 bpm seed ${seed} segments`, segmentsOf(result));
      expect(steady).toHaveLength(1);
      expect(Math.abs(steady[0]!.bpm - 90)).toBeLessThanOrEqual(0.5);
    });
  }
});

describe("a short steady segment is phase aligned to the onsets", () => {
  // Six kicks at 120 BPM between 4 s and 6.5 s of a 10 s recording, silence around them.
  // The onset list puts each onset 15 ms after its kick, so aligned beats sit at kick + 15 ms.
  const kicks = [4, 4.5, 5, 5.5, 6, 6.5];
  const track = clickTrack({ beatTimes: kicks, seconds: 10 });
  const onsets = kicks.map((t) => t + 0.015);
  const result = analyzeViaIndex(track.samples, track.sampleRate, { beats: { onsets } });

  test("the six beats form one steady segment at 120 BPM", () => {
    console.info("short segment", { beats: result.beats.map((b) => b.time), segments: segmentsOf(result) });
    const steady = segmentsOf(result).filter((s) => s.steady);
    expect(steady).toHaveLength(1);
    expect(Math.abs(steady[0]!.bpm - 120)).toBeLessThanOrEqual(0.5);
  });

  test("every beat lands within 3 ms of kick + 15 ms", () => {
    expect(result.beats).toHaveLength(kicks.length);
    const far = result.beats.filter((b) => !onsets.some((o) => Math.abs(b.time - o) <= 0.003)).map((b) => b.time);
    expect(far).toEqual([]);
    for (const o of onsets) expect(result.beats.some((b) => Math.abs(b.time - o) <= 0.003)).toBe(true);
  });
});

describe("beatSnap sets the steady-segment phase radius", () => {
  // A steady 120 BPM kick track. The onset list puts each onset 15 ms after its kick,
  // so phase alignment within the radius moves beats to kick + 15 ms.
  const kicks = steadyBeats(120, 20);
  const track = clickTrack({ beatTimes: kicks, seconds: 20 });
  const onsets = kicks.map((t) => t + 0.015);
  const run = (beatSnap?: number) =>
    analyzeViaIndex(track.samples, track.sampleRate, { beats: { onsets }, ...(beatSnap === undefined ? {} : { beatSnap }) });
  const farFrom = (beats: { time: number }[], targets: number[], tolerance = 0.003) =>
    beats.filter((b) => !targets.some((t) => Math.abs(b.time - t) <= tolerance)).map((b) => b.time);
  // Without alignment, beats stay on the grid fitted to spectral frames (5.8 ms apart),
  // so allow one frame from the kick, and require them to be clearly off kick + 15 ms.
  const nearOnset = (beats: { time: number }[]) => beats.filter((b) => onsets.some((t) => Math.abs(b.time - t) <= 0.009)).map((b) => b.time);

  test("beatSnap 0 leaves every beat on the fitted grid, within one frame of a kick", () => {
    const result = run(0);
    expect(result.beats.length).toBeGreaterThan(kicks.length * 0.9);
    expect(farFrom(result.beats, kicks, 0.006).slice(0, 8)).toEqual([]);
    expect(nearOnset(result.beats).slice(0, 8)).toEqual([]);
  });

  test("beatSnap 0.01 leaves every beat within one frame of a kick, as 15 ms is outside it", () => {
    const result = run(0.01);
    expect(result.beats.length).toBeGreaterThan(kicks.length * 0.9);
    expect(farFrom(result.beats, kicks, 0.006).slice(0, 8)).toEqual([]);
    expect(nearOnset(result.beats).slice(0, 8)).toEqual([]);
  });

  test("the default beatSnap moves every beat to within 3 ms of kick + 15 ms", () => {
    const result = run();
    expect(result.beats.length).toBeGreaterThan(kicks.length * 0.9);
    expect(farFrom(result.beats, onsets).slice(0, 8)).toEqual([]);
  });
});

test("beats.duration cannot override the recording length in analyzeRecording", () => {
  const track = generateDemoTrack();
  const plain = analyzeViaIndex(track.samples, track.sampleRate);
  const overridden = analyzeViaIndex(track.samples, track.sampleRate, { beats: { duration: 1 } });
  expect(overridden.beats).toEqual(plain.beats);
});
