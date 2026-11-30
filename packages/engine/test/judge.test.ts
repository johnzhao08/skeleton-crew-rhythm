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

describe("judgeRun target choice", () => {
  const pair = [
    { id: "a", time: 1.0 },
    { id: "b", time: 1.12 },
  ];

  test("an input judges the nearest target, and the earlier target stays open until its window closes", () => {
    const open = judgeRun(pair, [{ id: 1, time: 1.12 }], 1.15);
    expect(open.judgements.get("b")!.verdict).toBe("on-time");
    expect(open.judgements.get("b")!.errorMs).toBeCloseTo(0);
    expect(open.judgements.has("a")).toBe(false); // a's window is open until 1.15
    expect(open.strays).toEqual([]);
    const closed = judgeRun(pair, [{ id: 1, time: 1.12 }], 5);
    expect(closed.judgements.get("b")!.verdict).toBe("on-time");
    expect(closed.judgements.get("a")!.verdict).toBe("miss");
  });

  test("two inputs, one per target, judge both on-time", () => {
    const { judgements } = judgeRun(pair, [{ id: 1, time: 1.0 }, { id: 2, time: 1.12 }], 5);
    expect(judgements.get("a")!.verdict).toBe("on-time");
    expect(judgements.get("b")!.verdict).toBe("on-time");
    expect(judgements.get("a")!.inputId).toBe(1);
    expect(judgements.get("b")!.inputId).toBe(2);
  });

  test("an input equidistant from two targets judges the earlier one", () => {
    const { judgements } = judgeRun(pair, [{ id: 1, time: 1.06 }], 5);
    const a = judgements.get("a")!;
    expect(a.verdict).toBe("late");
    expect(a.errorMs).toBeCloseTo(60);
    expect(a.inputId).toBe(1);
    expect(judgements.get("b")!.verdict).toBe("miss");
  });

  test("an input nearer to the earlier target judges it", () => {
    const { judgements } = judgeRun(pair, [{ id: 1, time: 1.05 }], 5);
    expect(judgements.get("a")!.verdict).toBe("on-time");
    expect(judgements.get("a")!.inputId).toBe(1);
    expect(judgements.get("b")!.verdict).toBe("miss");
  });

  test("targets at the same time are ordered by plain code-unit id order", () => {
    const same = [
      { id: "a", time: 1.0 },
      { id: "B", time: 1.0 },
    ];
    const { judgements } = judgeRun(same, [{ id: 1, time: 1.0 }], 5);
    expect(judgements.get("B")!.verdict).toBe("on-time"); // "B" (66) < "a" (97)
    expect(judgements.get("B")!.inputId).toBe(1);
    expect(judgements.get("a")!.verdict).toBe("miss");
  });

  test("a JudgementSession judges a press at 1.120 as the nearer target b, not a", () => {
    const s = new JudgementSession(pair, { inputOffsetMs: 0, visualOffsetMs: 0 });
    s.record("Space", 0, 1.12);
    s.advance(5);
    const byId = new Map(s.judgements().map((j) => [j.targetId, j]));
    expect(byId.get("b")!.verdict).toBe("on-time");
    expect(byId.get("b")!.inputId).not.toBeNull();
    expect(byId.get("a")!.verdict).toBe("miss");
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
    // Judgements now become final 50 ms after the window by default; keep this miss
    // provisional so the late delivery can still revise it.
    const s = new JudgementSession(targets, { inputOffsetMs: 0, visualOffsetMs: 0 }, undefined, { finalizeAfter: Infinity });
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

  test("measures taps 320 ms late on a 600 ms click interval", () => {
    const clicks = clickTrack(100, 16, 1);
    expect(Math.abs(analyzeTaps(clicks, clicks.map((c) => c + 0.32)).suggestedInputOffsetMs - 320)).toBeLessThanOrEqual(1);
  });

  test("measures taps 440 ms late, near the interval minus 150 ms limit", () => {
    const clicks = clickTrack(100, 16, 1);
    expect(Math.abs(analyzeTaps(clicks, clicks.map((c) => c + 0.44)).suggestedInputOffsetMs - 440)).toBeLessThanOrEqual(1);
  });

  test("measures early taps down to the 150 ms early limit", () => {
    const clicks = clickTrack(100, 16, 1);
    expect(Math.abs(analyzeTaps(clicks, clicks.map((c) => c - 0.1)).suggestedInputOffsetMs + 100)).toBeLessThanOrEqual(1);
  });

  test("the default early limit is 150 ms, so a tap 250 ms early belongs to the previous click", () => {
    const clicks = clickTrack(100, 16, 1);
    const a = analyzeTaps(clicks, clicks.map((c) => c - 0.25));
    expect(Math.abs(a.suggestedInputOffsetMs - 350)).toBeLessThanOrEqual(1);
  });

  test("earlyLimitMs widens the early side of the window", () => {
    const clicks = clickTrack(100, 16, 1);
    const a = analyzeTaps(clicks, clicks.map((c) => c - 0.25), { earlyLimitMs: 300 });
    expect(Math.abs(a.suggestedInputOffsetMs + 250)).toBeLessThanOrEqual(1);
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

describe("window edge tolerance", () => {
  test("classify allows 1 ns of float error at the on-time edge", () => {
    expect(classify(0.05 + 5e-10)).toBe("on-time");
    expect(classify(0.05 + 1e-6)).toBe("late");
    expect(classify(-(0.05 + 1e-6))).toBe("early");
  });

  test("classify allows 1 ns of float error at the hit edge", () => {
    expect(classify(0.15 + 5e-10)).toBe("late");
    expect(classify(0.15 + 1e-6)).toBeNull();
  });

  test("an input 0.5 ns past the hit window still hits", () => {
    const { judgements, strays } = judgeRun([{ id: "t", time: 1 }], [{ id: 1, time: 1.15 + 5e-10 }], 5);
    expect(judgements.get("t")!.verdict).toBe("late");
    expect(judgements.get("t")!.inputId).toBe(1);
    expect(strays).toEqual([]);
  });

  test("an input 1 microsecond past the hit window is a stray and the target is a miss", () => {
    const { judgements, strays } = judgeRun([{ id: "t", time: 1 }], [{ id: 1, time: 1.15 + 1e-6 }], 5);
    expect(judgements.get("t")!.verdict).toBe("miss");
    expect(strays).toEqual([1]);
  });

  test("a target with no input is not a miss until 1 ns after its window closes", () => {
    const t = [{ id: "t", time: 1 }];
    expect(judgeRun(t, [], 1.15 + 5e-10).judgements.has("t")).toBe(false);
    expect(judgeRun(t, [], 1.15 + 1e-6).judgements.get("t")!.verdict).toBe("miss");
  });

  test("an input within 1 ns of equidistant judges the earlier target", () => {
    const two = [
      { id: "a", time: 1.0 },
      { id: "b", time: 1.2 },
    ];
    const tied = judgeRun(two, [{ id: 1, time: 1.1 + 4e-10 }], 5);
    expect(tied.judgements.get("a")!.inputId).toBe(1);
    expect(tied.judgements.get("b")!.verdict).toBe("miss");
  });

  test("an input nearer to the later target by more than 1 ns judges the later target", () => {
    const two = [
      { id: "a", time: 1.0 },
      { id: "b", time: 1.2 },
    ];
    const nearer = judgeRun(two, [{ id: 1, time: 1.1 + 1e-6 }], 5);
    expect(nearer.judgements.get("b")!.inputId).toBe(1);
    expect(nearer.judgements.get("a")!.verdict).toBe("miss");
  });
});

describe("tap calibration window edges", () => {
  test("taps exactly 150 ms before each click pair with that click", () => {
    const clicks = clickTrack(100, 16, 1);
    const a = analyzeTaps(clicks, clicks.map((c) => c - 0.15));
    expect(a.pairs.length).toBe(16);
    expect(Math.abs(a.suggestedInputOffsetMs + 150)).toBeLessThanOrEqual(1);
  });

  test("taps exactly 450 ms after each click belong to the next click, and the last tap is ignored", () => {
    const clicks = clickTrack(100, 16, 1);
    const a = analyzeTaps(clicks, clicks.map((c) => c + 0.45));
    expect(a.pairs.length).toBe(15);
    expect(Math.abs(a.suggestedInputOffsetMs + 150)).toBeLessThanOrEqual(1);
  });
});
