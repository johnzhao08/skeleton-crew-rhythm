import { describe, expect, test } from "vitest";
import {
  CHART_FORMAT,
  CHART_VERSION,
  compileChart,
  JudgementSession,
  judgeRun,
  targetsFromCues,
  type Chart,
  type CompiledCue,
  type Cue,
  type JudgementSessionOptions,
} from "../src/index.ts";

const cal = { inputOffsetMs: 0, visualOffsetMs: 0 };

// A hold from 1.0 to 2.0 on the default windows (onTime 50 ms, hit 150 ms).
const hold = [{ id: "t", time: 1.0, release: 2.0 }];

const press = (id: number, time: number, key = "Space") => ({ id, time, key });
const release = (id: number, time: number, key = "Space") => ({ id, time, key, type: "release" as const });

describe("judgeRun hold releases", () => {
  test("the spec example: press 1.0 and release 2.03 is an on-time press and an on-time release (30 ms)", () => {
    const { judgements, strays } = judgeRun(hold, [press(1, 1.0), release(2, 2.03)], 5);
    const j = judgements.get("t")!;
    expect(j.verdict).toBe("on-time");
    expect(j.inputId).toBe(1);
    expect(j.release).toBeDefined();
    expect(j.release!.verdict).toBe("on-time");
    expect(j.release!.errorMs).toBeCloseTo(30);
    expect(j.release!.inputId).toBe(2);
    expect(j.release!.inputTime).toBeCloseTo(2.03);
    expect(strays).toEqual([]);
  });

  test("release 2.1 is late (100 ms)", () => {
    const j = judgeRun(hold, [press(1, 1.0), release(2, 2.1)], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("late");
    expect(j.release!.errorMs).toBeCloseTo(100);
    expect(j.release!.inputId).toBe(2);
  });

  test("release 1.9 is early (-100 ms)", () => {
    const j = judgeRun(hold, [press(1, 1.0), release(2, 1.9)], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("early");
    expect(j.release!.errorMs).toBeCloseTo(-100);
  });

  test("release 1.5 is broken: the hold was let go too soon", () => {
    const j = judgeRun(hold, [press(1, 1.0), release(2, 1.5)], 5).judgements.get("t")!;
    expect(j.verdict).toBe("on-time");
    expect(j.release!.verdict).toBe("broken");
    expect(j.release!.errorMs).toBeCloseTo(-500);
    expect(j.release!.inputId).toBe(2);
    expect(j.release!.inputTime).toBeCloseTo(1.5);
  });

  test("no release and now 2.2 is held, with errorMs NaN and no input", () => {
    const j = judgeRun(hold, [press(1, 1.0)], 2.2).judgements.get("t")!;
    expect(j.release).toBeDefined();
    expect(j.release!.verdict).toBe("held");
    expect(j.release!.errorMs).toBeNaN();
    expect(j.release!.inputId).toBeNull();
    expect(j.release!.inputTime).toBeNull();
  });

  test("a release from another key is ignored; with no other release the hold is held at now 2.2", () => {
    const { judgements, strays } = judgeRun(hold, [press(1, 1.0, "Space"), release(2, 2.0, "KeyA")], 2.2);
    const j = judgements.get("t")!;
    expect(j.release!.verdict).toBe("held");
    expect(j.release!.inputId).toBeNull();
    expect(strays).toEqual([]);
  });

  test("a release from another key is skipped and the first release of the press key is used", () => {
    const j = judgeRun(hold, [press(1, 1.0, "Space"), release(2, 1.5, "KeyA"), release(3, 2.02, "Space")], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("on-time");
    expect(j.release!.inputId).toBe(3);
  });

  test("the release must use the key of the press that hit the target", () => {
    const j = judgeRun(hold, [press(1, 1.0, "KeyA"), release(2, 2.0, "Space"), release(3, 2.01, "KeyA")], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("on-time");
    expect(j.release!.inputId).toBe(3);
  });

  test("the release verdict is absent until a release input exists or the window closes", () => {
    const early = judgeRun(hold, [press(1, 1.0)], 1.5).judgements.get("t")!;
    expect(early.verdict).toBe("on-time");
    expect(early.release).toBeUndefined();
    const still = judgeRun(hold, [press(1, 1.0)], 2.1).judgements.get("t")!;
    expect(still.release).toBeUndefined();
    const closed = judgeRun(hold, [press(1, 1.0)], 2.16).judgements.get("t")!;
    expect(closed.release!.verdict).toBe("held");
  });

  test("a release input decides the verdict even before the window closes", () => {
    const j = judgeRun(hold, [press(1, 1.0), release(2, 1.5)], 1.6).judgements.get("t")!;
    expect(j.release!.verdict).toBe("broken");
  });

  test("the release verdict boundaries follow the hit window: ±150 ms are early/late, beyond is broken/held", () => {
    const at = (t: number) => judgeRun(hold, [press(1, 1.0), release(2, t)], 5).judgements.get("t")!.release!.verdict;
    expect(at(1.84)).toBe("broken");
    expect(at(1.85)).toBe("early");
    expect(at(1.95)).toBe("on-time");
    expect(at(2.05)).toBe("on-time");
    expect(at(2.15)).toBe("late");
    expect(at(2.16)).toBe("held");
  });

  test("a release more than the hit window after the end is held, not late", () => {
    const j = judgeRun(hold, [press(1, 1.0), release(2, 2.5)], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("held");
  });

  test("custom windows apply to the release", () => {
    const w = { onTime: 0.03, hit: 0.1 };
    const at = (t: number) => judgeRun(hold, [press(1, 1.0), release(2, t)], 5, w).judgements.get("t")!.release!.verdict;
    expect(at(2.02)).toBe("on-time");
    expect(at(2.09)).toBe("late");
    expect(at(2.12)).toBe("held");
    expect(at(1.89)).toBe("broken");
    expect(at(1.91)).toBe("early");
    // held for "no release" closes at release + hit under these windows
    expect(judgeRun(hold, [press(1, 1.0)], 2.12, w).judgements.get("t")!.release!.verdict).toBe("held");
    expect(judgeRun(hold, [press(1, 1.0)], 2.08, w).judgements.get("t")!.release).toBeUndefined();
  });

  test("the first release after the press is the one that counts; later releases are ignored", () => {
    const j = judgeRun(hold, [press(1, 1.0), release(2, 1.5), release(3, 2.0)], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("broken");
    expect(j.release!.inputId).toBe(2);
  });

  test("a release before the press does not count as the release", () => {
    const j = judgeRun(hold, [release(1, 0.9), press(2, 1.0), release(3, 2.0)], 5).judgements.get("t")!;
    expect(j.release!.verdict).toBe("on-time");
    expect(j.release!.inputId).toBe(3);
  });

  test("the result does not depend on the order the inputs are listed in", () => {
    const inputs = [press(1, 1.0), release(2, 2.03)];
    const a = judgeRun(hold, inputs, 5).judgements.get("t")!;
    const b = judgeRun(hold, [...inputs].reverse(), 5).judgements.get("t")!;
    expect(a.release!.verdict).toBe("on-time");
    expect(b).toEqual(a);
  });

  test("a press with type 'press' behaves like a press with no type", () => {
    const j = judgeRun(hold, [{ id: 1, time: 1.0, key: "Space", type: "press" as const }, release(2, 2.0)], 5).judgements.get("t")!;
    expect(j.verdict).toBe("on-time");
    expect(j.inputId).toBe(1);
    expect(j.release!.verdict).toBe("on-time");
  });

  test("a release never takes a press target and is never a stray", () => {
    const { judgements, strays } = judgeRun([{ id: "t", time: 1.0 }], [release(1, 1.0)], 5);
    expect(judgements.get("t")!.verdict).toBe("miss");
    expect(judgements.get("t")!.inputId).toBeNull();
    expect(strays).toEqual([]);
  });

  test("a release with no matching hold at all is not a stray", () => {
    const { judgements, strays } = judgeRun([], [release(1, 3.0)], 5);
    expect(judgements.size).toBe(0);
    expect(strays).toEqual([]);
  });

  test("a release with a lane never takes a press target", () => {
    const targets = [{ id: "p", time: 1.0, lane: "parry" }];
    const { judgements, strays } = judgeRun(targets, [{ id: 1, time: 1.0, key: "Space", type: "release" as const, lane: "parry" }], 5);
    expect(judgements.get("p")!.verdict).toBe("miss");
    expect(strays).toEqual([]);
  });

  test("a release near a hold's start does not take the press, and the press is still taken by the later press input", () => {
    const { judgements, strays } = judgeRun(hold, [release(1, 1.0), press(2, 1.04), release(3, 2.0)], 5);
    const j = judgements.get("t")!;
    expect(j.inputId).toBe(2);
    expect(j.release!.inputId).toBe(3);
    expect(strays).toEqual([]);
  });

  test("a press that is a stray is still a stray, and a hold whose press missed has no release verdict", () => {
    const { judgements, strays } = judgeRun(hold, [press(1, 0.5), release(2, 2.0)], 5);
    const j = judgements.get("t")!;
    expect(j.verdict).toBe("miss");
    expect(j.release).toBeUndefined();
    expect(strays).toEqual([1]);
  });

  test("a hold whose press missed has no release verdict even after the release window closes", () => {
    const j = judgeRun(hold, [], 9).judgements.get("t")!;
    expect(j.verdict).toBe("miss");
    expect(j.release).toBeUndefined();
  });

  test("a target without a release has no release verdict, even with release inputs present", () => {
    const j = judgeRun([{ id: "t", time: 1.0 }], [press(1, 1.0), release(2, 2.0)], 9).judgements.get("t")!;
    expect(j.verdict).toBe("on-time");
    expect(j.release).toBeUndefined();
  });

  test("two holds in a row on the same key: each press's release is the first release after that press", () => {
    const two = [
      { id: "a", time: 1.0, release: 2.0 },
      { id: "b", time: 3.0, release: 4.0 },
    ];
    const { judgements, strays } = judgeRun(two, [press(1, 1.0), release(2, 2.03), press(3, 3.0), release(4, 4.1)], 9);
    const a = judgements.get("a")!;
    const b = judgements.get("b")!;
    expect(a.inputId).toBe(1);
    expect(a.release!.verdict).toBe("on-time");
    expect(a.release!.inputId).toBe(2);
    expect(b.inputId).toBe(3);
    expect(b.release!.verdict).toBe("late");
    expect(b.release!.inputId).toBe(4);
    expect(strays).toEqual([]);
  });

  test("two holds in a row: the first broken early does not steal the second hold's release", () => {
    const two = [
      { id: "a", time: 1.0, release: 2.0 },
      { id: "b", time: 3.0, release: 4.0 },
    ];
    const { judgements } = judgeRun(two, [press(1, 1.0), release(2, 1.4), press(3, 3.0), release(4, 4.0)], 9);
    expect(judgements.get("a")!.release!.verdict).toBe("broken");
    expect(judgements.get("a")!.release!.inputId).toBe(2);
    expect(judgements.get("b")!.release!.verdict).toBe("on-time");
    expect(judgements.get("b")!.release!.inputId).toBe(4);
  });

  test("two holds in a row: when the first has no release, its first release after the press is the next hold's, which is far past its end", () => {
    const two = [
      { id: "a", time: 1.0, release: 2.0 },
      { id: "b", time: 3.0, release: 4.0 },
    ];
    const { judgements } = judgeRun(two, [press(1, 1.0), press(3, 3.0), release(4, 4.0)], 9);
    expect(judgements.get("a")!.release!.verdict).toBe("held");
    expect(judgements.get("b")!.release!.verdict).toBe("on-time");
    expect(judgements.get("b")!.release!.inputId).toBe(4);
  });

  test("a hold and a plain press target are judged side by side", () => {
    const mixed = [
      { id: "h", time: 1.0, release: 2.0 },
      { id: "p", time: 3.0 },
    ];
    const { judgements } = judgeRun(mixed, [press(1, 1.0), release(2, 2.0), press(3, 3.02)], 9);
    expect(judgements.get("h")!.release!.verdict).toBe("on-time");
    expect(judgements.get("p")!.verdict).toBe("on-time");
    expect(judgements.get("p")!.release).toBeUndefined();
  });
});

describe("JudgementSession.release", () => {
  test("records a release input and returns it with its key, timestamp, heard time, and type", () => {
    const s = new JudgementSession(hold, cal);
    const r = s.release("Space", 1234, 2.0);
    expect(r.type).toBe("release");
    expect(r.key).toBe("Space");
    expect(r.timestamp).toBe(1234);
    expect(r.heard).toBe(2.0);
    expect(typeof r.id).toBe("number");
  });

  test("a press recorded with record has no type", () => {
    const s = new JudgementSession(hold, cal);
    const p = s.record("Space", 0, 1.0);
    expect(p.type).toBeUndefined();
    expect(p).not.toHaveProperty("type");
  });

  test("a release gets its own id and is kept in inputs() with the presses", () => {
    const s = new JudgementSession(hold, cal);
    const p = s.record("Space", 0, 1.0);
    const r = s.release("Space", 1000, 2.0);
    expect(r.id).not.toBe(p.id);
    expect(s.inputs().map((i) => i.id)).toEqual([p.id, r.id]);
  });

  test("a release resolves its lane like record: the key's mapped lane, or the explicit one", () => {
    const options: JudgementSessionOptions = { keyLanes: { KeyA: "parry", KeyD: "dodge" } };
    const s = new JudgementSession(hold, cal, undefined, options);
    expect(s.release("KeyA", 0, 2.0).lane).toBe("parry");
    expect(s.release("KeyA", 0, 2.0, "dodge").lane).toBe("dodge");
    expect(s.release("KeyZ", 0, 2.0).lane).toBeUndefined();
  });

  test("a release is never a stray", () => {
    const s = new JudgementSession([{ id: "t", time: 1.0 }], cal);
    s.release("Space", 0, 5.0);
    s.release("Space", 0, 1.0);
    s.advance(6);
    expect(s.strays()).toEqual([]);
    expect(s.judgements()[0]!.verdict).toBe("miss");
  });

  test("the spec example through a session: press 1.0 then release 2.03", () => {
    const s = new JudgementSession(hold, cal);
    const p = s.record("Space", 0, 1.0);
    const r = s.release("Space", 1000, 2.03);
    s.advance(2.1);
    const j = s.judgements()[0]!;
    expect(j.verdict).toBe("on-time");
    expect(j.inputId).toBe(p.id);
    expect(j.release!.verdict).toBe("on-time");
    expect(j.release!.errorMs).toBeCloseTo(30);
    expect(j.release!.inputId).toBe(r.id);
  });

  test("release times use the same input calibration as presses", () => {
    const s = new JudgementSession(hold, { inputOffsetMs: 100, visualOffsetMs: 0 });
    s.record("Space", 0, 1.1); // song time 1.0
    const r = s.release("Space", 0, 2.13); // song time 2.03
    s.advance(2.2);
    const j = s.judgements()[0]!;
    expect(j.release!.verdict).toBe("on-time");
    expect(j.release!.errorMs).toBeCloseTo(30);
    expect(j.release!.inputId).toBe(r.id);
    expect(j.release!.inputTime).toBeCloseTo(2.03);
  });

  test("with calibration, the held verdict waits for the calibrated now to pass release + hit window", () => {
    const s = new JudgementSession(hold, { inputOffsetMs: 100, visualOffsetMs: 0 });
    s.record("Space", 0, 1.1);
    s.advance(2.24); // calibrated now 2.14
    expect(s.judgements()[0]!.release).toBeUndefined();
    s.advance(2.28); // calibrated now 2.18
    expect(s.judgements()[0]!.release!.verdict).toBe("held");
  });

  test("a release recorded before the press in call order still follows song time", () => {
    const s = new JudgementSession(hold, cal);
    s.release("Space", 0, 0.9); // before the press: ignored
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 2.0);
    s.advance(2.1);
    const j = s.judgements()[0]!;
    expect(j.release!.verdict).toBe("on-time");
  });
});

