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

describe("JudgementSession hold updates", () => {
  test("the press judgement is added with no release; the release then arrives in revised", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    const u1 = s.advance(1.5);
    expect(u1.added.map((j) => [j.targetId, j.verdict])).toEqual([["t", "on-time"]]);
    expect(u1.added[0]!.release).toBeUndefined();
    expect(u1.revised).toEqual([]);

    s.release("Space", 0, 2.03);
    const u2 = s.advance(2.05);
    expect(u2.added).toEqual([]);
    expect(u2.revised.map((j) => [j.targetId, j.release?.verdict])).toEqual([["t", "on-time"]]);
  });

  test("a hold whose press and release are both delivered before the first advance appears in added with its release", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 2.0);
    const u = s.advance(2.05);
    expect(u.added.map((j) => [j.targetId, j.release?.verdict])).toEqual([["t", "on-time"]]);
    expect(u.revised).toEqual([]);
  });

  test("an unanswered release window appears in revised as held when it closes", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    s.advance(1.5);
    const u1 = s.advance(2.1);
    expect(u1.revised).toEqual([]);
    const u2 = s.advance(2.2);
    expect(u2.revised.map((j) => [j.targetId, j.release?.verdict])).toEqual([["t", "held"]]);
    expect(u2.revised[0]!.release!.errorMs).toBeNaN();
    expect(u2.revised[0]!.release!.inputId).toBeNull();
  });

  test("an advance with nothing new does not repeat the target in revised", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 2.0);
    s.advance(2.05);
    const u = s.advance(2.06);
    expect(u.added).toEqual([]);
    expect(u.revised).toEqual([]);
  });

  test("a hold whose press was recorded and judged, then released broken, shows broken in revised", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    s.advance(1.2);
    s.release("Space", 0, 1.5);
    const u = s.advance(1.6);
    expect(u.revised.map((j) => j.release?.verdict)).toEqual(["broken"]);
  });

  test("a hold target is not final at the press, nor at the press's usual final point", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    expect(s.advance(1.05).final).toEqual([]);
    expect(s.advance(1.3).final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);
  });

  test("a hold target becomes final once now passes release + hit window + finalizeAfter (2.2)", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 2.0);
    expect(s.advance(2.15).final).toEqual([]);
    expect(s.advance(2.19).final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);
    const u = s.advance(2.21);
    expect(u.final.map((j) => [j.targetId, j.verdict, j.release?.verdict])).toEqual([["t", "on-time", "on-time"]]);
    expect(s.isFinal("t")).toBe(true);
    expect(s.finalJudgements().map((j) => j.targetId)).toEqual(["t"]);
  });

  test("a hold with no release becomes final with a held release at the same point", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    expect(s.advance(2.19).final).toEqual([]);
    const u = s.advance(2.21);
    expect(u.final.map((j) => [j.targetId, j.release?.verdict])).toEqual([["t", "held"]]);
  });

  test("hold finality follows finalizeAfter and the session windows", () => {
    const a = new JudgementSession(hold, cal, undefined, { finalizeAfter: 0.5 });
    a.record("Space", 0, 1.0);
    expect(a.advance(2.6).final).toEqual([]);
    expect(a.advance(2.7).final.map((j) => j.targetId)).toEqual(["t"]);

    const b = new JudgementSession(hold, cal, { onTime: 0.03, hit: 0.1 });
    b.record("Space", 0, 1.0);
    expect(b.advance(2.14).final).toEqual([]);
    expect(b.advance(2.16).final.map((j) => j.targetId)).toEqual(["t"]);
  });

  test("hold finality uses the calibrated now", () => {
    const s = new JudgementSession(hold, { inputOffsetMs: 100, visualOffsetMs: 0 });
    s.record("Space", 0, 1.1);
    expect(s.advance(2.28).final).toEqual([]); // calibrated now 2.18
    expect(s.advance(2.32).final.map((j) => j.targetId)).toEqual(["t"]); // calibrated now 2.22
  });

  test("a hold whose press is a miss becomes final like any other target, at target time + hit + finalizeAfter", () => {
    const s = new JudgementSession(hold, cal);
    const u1 = s.advance(1.19);
    expect(u1.added.map((j) => j.verdict)).toEqual(["miss"]);
    expect(u1.final).toEqual([]);
    const u2 = s.advance(1.21);
    expect(u2.final.map((j) => [j.targetId, j.verdict, j.release])).toEqual([["t", "miss", undefined]]);
    expect(s.isFinal("t")).toBe(true);
  });

  test("a hold with a missed press has no release verdict even when a release input arrives", () => {
    const s = new JudgementSession(hold, cal);
    s.advance(1.3);
    s.release("Space", 0, 2.0);
    const u = s.advance(2.5);
    expect(u.revised).toEqual([]);
    expect(s.judgements()[0]!.release).toBeUndefined();
  });

  test("before finality a late-delivered release still changes the release verdict", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    const u1 = s.advance(2.17);
    expect(u1.added.map((j) => j.release?.verdict)).toEqual(["held"]);
    expect(s.isFinal("t")).toBe(false);

    const late = s.release("Space", 0, 2.1); // heard at 2.1, delivered after the window closed
    const u2 = s.advance(2.18);
    expect(u2.revised.map((j) => j.release?.verdict)).toEqual(["late"]);
    expect(u2.revised[0]!.release!.inputId).toBe(late.id);
    expect(s.isFinal("t")).toBe(false);
  });

  test("a late release can replace a broken verdict with the earlier release when it is first in time", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 2.0);
    s.advance(2.1);
    expect(s.judgements()[0]!.release!.verdict).toBe("on-time");
    const earlier = s.release("Space", 0, 1.5); // delivered late; first release after the press in time order
    const u = s.advance(2.12);
    expect(u.revised.map((j) => j.release?.verdict)).toEqual(["broken"]);
    expect(u.revised[0]!.release!.inputId).toBe(earlier.id);
  });

  test("a release delivered after finality changes nothing and is not a stray", () => {
    const s = new JudgementSession(hold, cal);
    s.record("Space", 0, 1.0);
    const u1 = s.advance(2.21);
    expect(u1.final.map((j) => j.release?.verdict)).toEqual(["held"]);
    s.release("Space", 0, 2.0);
    const u2 = s.advance(2.3);
    expect(u2.revised).toEqual([]);
    expect(u2.added).toEqual([]);
    expect(u2.final).toEqual([]);
    expect(s.strays()).toEqual([]);
    const j = s.judgements()[0]!;
    expect(j.release!.verdict).toBe("held");
    expect(j.release!.inputId).toBeNull();
  });

  test("a final hold judgement never changes, press and release", () => {
    const s = new JudgementSession(hold, cal);
    const p = s.record("Space", 0, 1.05);
    const r = s.release("Space", 0, 2.02);
    s.advance(2.3);
    expect(s.isFinal("t")).toBe(true);
    const before = structuredClone(s.judgements()[0]!);
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 1.9);
    const u = s.advance(3);
    expect(u.revised).toEqual([]);
    expect(u.final).toEqual([]);
    const after = s.judgements()[0]!;
    expect(after).toEqual(before);
    expect(after.inputId).toBe(p.id);
    expect(after.release!.inputId).toBe(r.id);
  });

  test("each hold target appears in final exactly once, mixed with plain targets and missed holds", () => {
    const targets = [
      { id: "h1", time: 1, release: 2 },
      { id: "p", time: 3 },
      { id: "h2", time: 4, release: 5 },
    ];
    const s = new JudgementSession(targets, cal);
    s.record("Space", 0, 1.0);
    s.release("Space", 0, 2.0);
    s.record("Space", 0, 3.0);
    const seen: string[] = [];
    for (const now of [0.5, 1.1, 1.21, 2.1, 2.21, 2.5, 3.21, 4.1, 4.21, 5.1, 5.21, 5.3, 9]) {
      seen.push(...s.advance(now).final.map((j) => j.targetId));
    }
    expect(seen).toEqual(["h1", "p", "h2"]);
    expect(s.finalJudgements().map((j) => j.targetId)).toEqual(["h1", "p", "h2"]);
  });

  test("two holds in a row on the same key through a session", () => {
    const two = [
      { id: "a", time: 1.0, release: 2.0 },
      { id: "b", time: 3.0, release: 4.0 },
    ];
    const s = new JudgementSession(two, cal);
    s.record("Space", 0, 1.0);
    const r1 = s.release("Space", 0, 2.03);
    s.record("Space", 0, 3.0);
    const r2 = s.release("Space", 0, 4.1);
    s.advance(5);
    const [a, b] = s.judgements();
    expect(a!.release!.verdict).toBe("on-time");
    expect(a!.release!.inputId).toBe(r1.id);
    expect(b!.release!.verdict).toBe("late");
    expect(b!.release!.inputId).toBe(r2.id);
  });
});

// Charts as the editor produces them, with time anchors so no beat grid is needed.
function chartOf(cues: unknown[]): Chart {
  return {
    format: CHART_FORMAT,
    version: CHART_VERSION,
    recording: { name: "demo.wav", sha256: "abc", byteLength: 1, duration: 30 },
    beats: [],
    onsets: [],
    cues: cues as Cue[],
  };
}

describe("hold cues in charts", () => {
  const holdCue = { id: "h", kind: "hold", at: { type: "time", time: 4 }, length: { seconds: 2 }, judged: true, hold: true };

  test("a hold cue compiles with hold true and keeps its start and end", () => {
    const c = compileChart(chartOf([holdCue]));
    expect(c.ok).toBe(true);
    const cue = c.byId.get("h")!;
    expect(cue.hold).toBe(true);
    expect(cue.judged).toBe(true);
    expect(cue.start).toBe(4);
    expect(cue.end).toBe(6);
    expect(cue.instant).toBe(false);
  });

  test("a cue without hold compiles with no hold property", () => {
    const c = compileChart(chartOf([{ id: "slam", kind: "slam", at: { type: "time", time: 4 }, judged: true }]));
    expect(c.ok).toBe(true);
    expect(c.byId.get("slam")!.hold).toBeUndefined();
    expect(c.byId.get("slam")!).not.toHaveProperty("hold");
  });

  test("hold false compiles with no hold property", () => {
    const c = compileChart(chartOf([{ id: "slam", kind: "slam", at: { type: "time", time: 4 }, judged: true, hold: false }]));
    expect(c.ok).toBe(true);
    expect(c.byId.get("slam")!).not.toHaveProperty("hold");
  });

  test("hold false on a cue that is not judged and has no length is allowed", () => {
    const c = compileChart(chartOf([{ id: "fx", kind: "flash", at: { type: "time", time: 4 }, hold: false }]));
    expect(c.ok).toBe(true);
    expect(c.byId.has("fx")).toBe(true);
  });

  const badHolds: Array<[string, Record<string, unknown>]> = [
    ["no length", { length: undefined }],
    ["judged missing", { judged: undefined }],
    ["judged false", { judged: false }],
  ];

  test.each(badHolds)("a hold cue with %s is invalid-hold with its cueId and the cue is excluded", (_name, override) => {
    const good = { id: "good", kind: "flash", at: { type: "time", time: 20 } };
    const bad = { ...holdCue, id: "bad", ...override };
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chartOf([good, bad]));
    }).not.toThrow();
    expect(result.ok).toBe(false);
    const issue = result.issues.find((i) => i.severity === "error" && i.code === "invalid-hold" && i.cueId === "bad");
    expect(issue).toBeDefined();
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
    expect(result.byId.has("bad")).toBe(false);
  });

  const badTypes: Array<[string, unknown]> = [
    ["a string", "true"],
    ["a number", 1],
    ["an object", {}],
    ["an array", [true]],
  ];

  test.each(badTypes)("a hold that is %s is reported as invalid-cue and the cue is excluded", (_name, value) => {
    const good = { id: "good", kind: "flash", at: { type: "time", time: 20 } };
    const bad = { id: "bad", kind: "flash", at: { type: "time", time: 21 }, hold: value };
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chartOf([good, bad]));
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-cue" && i.cueId === "bad")).toBe(true);
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
    expect(result.byId.has("bad")).toBe(false);
  });
});

describe("targetsFromCues holds", () => {
  const cue = (id: string, start: number, end: number, extra: Partial<CompiledCue> = {}): CompiledCue => ({
    id,
    kind: "hold",
    track: "main",
    start,
    end,
    instant: start === end,
    judged: true,
    beat: 0,
    data: {},
    ...extra,
  });

  test("a hold cue makes a target with release at the cue end", () => {
    const targets = targetsFromCues([cue("h", 1, 2.5, { hold: true })]);
    expect(targets).toStrictEqual([{ id: "h", time: 1, release: 2.5 }]);
  });

  test("a hold cue keeps its lane next to the release", () => {
    const targets = targetsFromCues([cue("h", 1, 2.5, { hold: true, lane: "parry" })]);
    expect(targets).toStrictEqual([{ id: "h", time: 1, lane: "parry", release: 2.5 }]);
  });

  test("a judged cue with a length but no hold flag has no release", () => {
    const targets = targetsFromCues([cue("p", 1, 2.5)]);
    expect(targets).toStrictEqual([{ id: "p", time: 1 }]);
    expect(targets[0]).not.toHaveProperty("release");
  });

  test("works on the cues of a compiled chart, mixing holds and plain cues", () => {
    const c = compileChart(
      chartOf([
        { id: "hold", kind: "hold", at: { type: "time", time: 4 }, length: { seconds: 2 }, judged: true, hold: true },
        { id: "tap", kind: "tap", at: { type: "time", time: 8 }, judged: true },
      ]),
    );
    expect(targetsFromCues(c.cues)).toStrictEqual([
      { id: "hold", time: 4, release: 6 },
      { id: "tap", time: 8 },
    ]);
  });
});

describe("overlapping holds on one key", () => {
  test("a release shared by two holds stays available after the first hold is final", () => {
    const targets = [
      { id: "a", time: 1.0, release: 2.0 },
      { id: "b", time: 1.5, release: 3.0 },
    ];
    const s = new JudgementSession(targets, cal);
    s.record("Space", 0, 1.0);
    s.record("Space", 0, 1.5);
    const up = s.release("Space", 0, 2.03);
    s.advance(2.25);
    expect(s.isFinal("a")).toBe(true);
    const verdictB = () => s.judgements().find((j) => j.targetId === "b")!.release;
    expect(verdictB()?.verdict).toBe("broken");
    s.advance(2.5);
    expect(verdictB()?.verdict).toBe("broken");
    expect(verdictB()?.inputId).toBe(up.id);
    s.advance(3.5);
    expect(s.isFinal("b")).toBe(true);
    expect(verdictB()?.verdict).toBe("broken");
  });
});
