import { describe, expect, test } from "vitest";
import { analyzeTaps, clickTrack } from "../src/calibration/tapTest.ts";
import { CalibrationStore, lockCalibration, type KeyValueStorage } from "../src/calibration/profile.ts";
import { classify, JudgementSession, judgeRun } from "../src/input/judge.ts";
import { judgeAtFrameTime, makeFrames, replayWithFrames } from "../src/input/replay.ts";

const targets = [
  { id: "t1", time: 1 },
  { id: "t2", time: 2 },
  { id: "t3", time: 3 },
  { id: "t4", time: 4 },
];

describe("classify", () => {
  test("returns early, on-time, late or null", () => {
    expect(classify(-0.08)).toBe("early");
    expect(classify(0.02)).toBe("on-time");
    expect(classify(0.1)).toBe("late");
    expect(classify(0.2)).toBeNull();
  });
});

describe("judgeRun", () => {
  test("matches inputs to targets and marks misses only once the window closes", () => {
    const { judgements, strays } = judgeRun(targets, [{ id: 1, time: 0.97 }, { id: 2, time: 2.09 }, { id: 3, time: 2.6 }], 3.1);
    expect(judgements.get("t1")!.verdict).toBe("on-time");
    expect(judgements.get("t1")!.errorMs).toBeCloseTo(-30);
    expect(judgements.get("t2")!.verdict).toBe("late");
    expect(judgements.has("t3")).toBe(false); // window still open at 3.1
    expect(strays).toEqual([3]);
    expect(judgeRun(targets, [], 3.2).judgements.get("t3")!.verdict).toBe("miss");
  });
});

describe("JudgementSession", () => {
  test("calibration shifts input time, never target time, and is locked", () => {
    const cal = { inputOffsetMs: 40, visualOffsetMs: 0 };
    const s = new JudgementSession(targets, cal);
    cal.inputOffsetMs = 999; // mutating the source must not affect the run
    s.record("Space", 0, 1.04); // heard 40 ms late; this setup taps 40 ms late
    s.advance(1.2);
    const j = s.judgements()[0]!;
    expect(j.targetTime).toBe(1);
    expect(j.errorMs).toBeCloseTo(0);
    expect(s.calibration.inputOffsetMs).toBe(40);
    expect(Object.isFrozen(s.calibration)).toBe(true);
    expect(s.inputs()[0]!.heard).toBe(1.04); // raw timing kept
  });

  test("an input delivered after its target was provisionally missed revises the miss", () => {
    const s = new JudgementSession(targets, { inputOffsetMs: 0, visualOffsetMs: 0 });
    expect(s.advance(1.5).added[0]!.verdict).toBe("miss");
    s.record("Space", 0, 1.01);
    const u = s.advance(1.5);
    expect(u.revised.map((j) => j.verdict)).toEqual(["on-time"]);
  });
});

describe("render hitch replay", () => {
  // Song time is perf time in seconds for this test.
  const heardAt = (ms: number) => ms / 1000;
  const inputs = [
    { key: "Space", timestamp: 1005 },
    { key: "Space", timestamp: 1960 },
    { key: "Space", timestamp: 3020 },
    { key: "Space", timestamp: 4110 },
  ];
  const cal = { inputOffsetMs: 0, visualOffsetMs: 0 };
  const smooth = makeFrames(0, 5000);
  const hitched = makeFrames(0, 5000, { hitch: { atMs: 1900, durationMs: 250 } });

  test("timestamped judgement is identical with and without a hitch", () => {
    const a = replayWithFrames(targets, inputs, smooth, heardAt, cal);
    const b = replayWithFrames(targets, inputs, hitched, heardAt, cal);
    expect(b).toEqual(a);
    expect(a.map((j) => j.verdict)).toEqual(["on-time", "on-time", "on-time", "late"]);
  });

  test("frame-time judgement is corrupted by the hitch", () => {
    const b = judgeAtFrameTime(targets, inputs, hitched, heardAt, cal);
    expect(b[1]!.verdict).toBe("late");
  });
});

describe("tap calibration", () => {
  test("estimates the bias with the median and rejects strays", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = clicks.map((c, i) => c + 0.045 + (i % 2 ? 0.01 : -0.01));
    taps[7] = clicks[7]! + 0.25; // a stray tap
    const a = analyzeTaps(clicks, taps);
    expect(a.suggestedInputOffsetMs).toBeGreaterThanOrEqual(35);
    expect(a.suggestedInputOffsetMs).toBeLessThanOrEqual(55);
    expect(a.pairs.find((p) => p.click === clicks[7])!.rejected).toBe(true);
    expect(a.quality).toBe("good");
  });

  test("profiles persist per setup and lock is a frozen copy", () => {
    const mem = new Map<string, string>();
    const storage: KeyValueStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    const store = new CalibrationStore(storage);
    expect(store.load("headset").inputOffsetMs).toBe(0);
    store.save({ ...store.load("headset"), inputOffsetMs: 42, visualOffsetMs: -10 });
    const again = new CalibrationStore(storage).load("headset");
    expect([again.inputOffsetMs, again.visualOffsetMs]).toEqual([42, -10]);
    expect(store.list()).toEqual(["headset"]);
    expect(Object.isFrozen(lockCalibration(again))).toBe(true);
  });
});
