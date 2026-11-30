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

const laned = [
  { id: "p", time: 1.0, lane: "parry" },
  { id: "d", time: 1.08, lane: "dodge" },
];

describe("judgeRun lanes", () => {
  test("an input in lane dodge at 1.00 takes d as early (-80 ms); p stays open until its window closes, then misses", () => {
    const early = judgeRun(laned, [{ id: 1, time: 1.0, lane: "dodge" }], 1.1);
    const d = early.judgements.get("d")!;
    expect(d.verdict).toBe("early");
    expect(d.errorMs).toBeCloseTo(-80);
    expect(d.inputId).toBe(1);
    expect(early.judgements.has("p")).toBe(false);
    expect(early.strays).toEqual([]);
    const closed = judgeRun(laned, [{ id: 1, time: 1.0, lane: "dodge" }], 5);
    expect(closed.judgements.get("p")!.verdict).toBe("miss");
    expect(closed.judgements.get("d")!.verdict).toBe("early");
  });

  test("an input in lane parry at 1.06 takes p as late (60 ms) even though d is nearer", () => {
    const { judgements, strays } = judgeRun(laned, [{ id: 1, time: 1.06, lane: "parry" }], 5);
    const p = judgements.get("p")!;
    expect(p.verdict).toBe("late");
    expect(p.errorMs).toBeCloseTo(60);
    expect(p.inputId).toBe(1);
    expect(judgements.get("d")!.verdict).toBe("miss");
    expect(strays).toEqual([]);
  });

  test("an input with no lane at 1.06 takes the nearest target d as on-time (-20 ms)", () => {
    const { judgements, strays } = judgeRun(laned, [{ id: 1, time: 1.06 }], 5);
    const d = judgements.get("d")!;
    expect(d.verdict).toBe("on-time");
    expect(d.errorMs).toBeCloseTo(-20);
    expect(d.inputId).toBe(1);
    expect(judgements.get("p")!.verdict).toBe("miss");
    expect(strays).toEqual([]);
  });

  test("an input in lane kick has no compatible target, so it is a stray and both targets miss", () => {
    const { judgements, strays } = judgeRun(laned, [{ id: 1, time: 1.0, lane: "kick" }], 5);
    expect(strays).toEqual([1]);
    expect(judgements.get("p")!.verdict).toBe("miss");
    expect(judgements.get("d")!.verdict).toBe("miss");
    expect(judgements.get("p")!.inputId).toBeNull();
    expect(judgements.get("d")!.inputId).toBeNull();
  });

  test("a target with no lane accepts an input of any lane", () => {
    const { judgements, strays } = judgeRun([{ id: "t", time: 1 }], [{ id: 1, time: 1.0, lane: "kick" }], 5);
    expect(judgements.get("t")!.verdict).toBe("on-time");
    expect(judgements.get("t")!.inputId).toBe(1);
    expect(strays).toEqual([]);
  });

  test("an input and a target in the same lane are compatible", () => {
    const { judgements, strays } = judgeRun([{ id: "p", time: 1, lane: "parry" }], [{ id: 1, time: 1.02, lane: "parry" }], 5);
    expect(judgements.get("p")!.verdict).toBe("on-time");
    expect(strays).toEqual([]);
  });

  test("among compatible targets the nearest wins, and a tie goes to the earlier target", () => {
    const two = [
      { id: "a", time: 1.0, lane: "parry" },
      { id: "b", time: 1.12, lane: "parry" },
    ];
    const nearer = judgeRun(two, [{ id: 1, time: 1.1, lane: "parry" }], 5);
    expect(nearer.judgements.get("b")!.inputId).toBe(1);
    expect(nearer.judgements.get("a")!.verdict).toBe("miss");
    const tie = judgeRun(two, [{ id: 1, time: 1.06, lane: "parry" }], 5);
    expect(tie.judgements.get("a")!.inputId).toBe(1);
    expect(tie.judgements.get("a")!.verdict).toBe("late");
    expect(tie.judgements.get("b")!.verdict).toBe("miss");
  });

  test("equal-time compatible targets are ordered by code-unit id", () => {
    const same = [
      { id: "a", time: 1.0, lane: "parry" },
      { id: "B", time: 1.0, lane: "parry" },
    ];
    const { judgements } = judgeRun(same, [{ id: 1, time: 1.0, lane: "parry" }], 5);
    expect(judgements.get("B")!.inputId).toBe(1);
    expect(judgements.get("a")!.verdict).toBe("miss");
  });

  test("two inputs in different lanes at the same time each take the target of their own lane", () => {
    const both = [
      { id: "p", time: 1.0, lane: "parry" },
      { id: "d", time: 1.0, lane: "dodge" },
    ];
    const { judgements, strays } = judgeRun(both, [{ id: 1, time: 1.04, lane: "parry" }, { id: 2, time: 1.04, lane: "dodge" }], 5);
    expect(judgements.get("p")!.inputId).toBe(1);
    expect(judgements.get("d")!.inputId).toBe(2);
    expect(strays).toEqual([]);
  });

  test("a second input in a lane whose only target is judged is a stray; it does not take a target of another lane", () => {
    const { judgements, strays } = judgeRun(
      [{ id: "p", time: 1.0, lane: "parry" }, { id: "d", time: 1.02, lane: "dodge" }],
      [{ id: 1, time: 1.0, lane: "parry" }, { id: 2, time: 1.02, lane: "parry" }],
      5,
    );
    expect(judgements.get("p")!.inputId).toBe(1);
    expect(strays).toEqual([2]);
    expect(judgements.get("d")!.verdict).toBe("miss");
  });
});

describe("judgeRun without lanes is unchanged", () => {
  const pair = [
    { id: "a", time: 1.0 },
    { id: "b", time: 1.12 },
  ];

  test("inputs and targets with no lanes behave as before", () => {
    const { judgements, strays } = judgeRun(pair, [{ id: 1, time: 1.0 }, { id: 2, time: 1.12 }, { id: 3, time: 3 }], 5);
    expect(judgements.get("a")!.verdict).toBe("on-time");
    expect(judgements.get("a")!.inputId).toBe(1);
    expect(judgements.get("b")!.verdict).toBe("on-time");
    expect(judgements.get("b")!.inputId).toBe(2);
    expect(strays).toEqual([3]);
  });

  test("an equidistant input still judges the earlier target", () => {
    const { judgements } = judgeRun(pair, [{ id: 1, time: 1.06 }], 5);
    expect(judgements.get("a")!.verdict).toBe("late");
    expect(judgements.get("b")!.verdict).toBe("miss");
  });

  test("a target window stays open until 1 ns after it closes", () => {
    const t = [{ id: "t", time: 1 }];
    expect(judgeRun(t, [], 1.15 + 5e-10).judgements.has("t")).toBe(false);
    expect(judgeRun(t, [], 1.15 + 1e-6).judgements.get("t")!.verdict).toBe("miss");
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

describe("cue lanes in charts", () => {
  test("a cue lane is carried onto the compiled cue", () => {
    const c = compileChart(chartOf([{ id: "slam", kind: "slam", at: { type: "time", time: 4 }, judged: true, lane: "parry" }]));
    expect(c.ok).toBe(true);
    expect(c.byId.get("slam")!.lane).toBe("parry");
  });

  test("a cue without a lane compiles with lane undefined", () => {
    const c = compileChart(chartOf([{ id: "slam", kind: "slam", at: { type: "time", time: 4 }, judged: true }]));
    expect(c.ok).toBe(true);
    expect(c.byId.get("slam")!.lane).toBeUndefined();
  });

  const badLanes: Array<[string, unknown]> = [
    ["an empty string", ""],
    ["a number", 7],
    ["a boolean", true],
    ["an object", {}],
    ["an array", ["parry"]],
  ];

  test.each(badLanes)("a lane that is %s is reported as invalid-cue and the cue is excluded", (_name, lane) => {
    const good = { id: "good", kind: "flash", at: { type: "time", time: 20 }, lane: "dodge" };
    const bad = { id: "bad", kind: "flash", at: { type: "time", time: 21 }, lane };
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chartOf([good, bad]));
    }).not.toThrow();
    expect(result.ok).toBe(false);
    const errors = result.issues.filter((i) => i.severity === "error");
    expect(errors.some((i) => i.code === "invalid-cue")).toBe(true);
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
    expect(result.byId.has("bad")).toBe(false);
    expect(result.byId.get("good")!.lane).toBe("dodge");
  });
});

describe("targetsFromCues", () => {
  const cue = (id: string, start: number, judged: boolean, lane?: string): CompiledCue => ({
    id,
    kind: "slam",
    track: "main",
    start,
    end: start,
    instant: true,
    judged,
    beat: 0,
    data: {},
    ...(lane === undefined ? {} : { lane }),
  });

  test("makes one target per judged cue, at the cue start, with the cue lane", () => {
    const targets = targetsFromCues([cue("a", 1, true, "parry"), cue("b", 2.5, true)]);
    expect(targets).toStrictEqual([
      { id: "a", time: 1, lane: "parry" },
      { id: "b", time: 2.5 },
    ]);
  });

  test("skips cues that are not judged", () => {
    const targets = targetsFromCues([cue("a", 1, false, "parry"), cue("b", 2, true), cue("c", 3, false)]);
    expect(targets.map((t) => t.id)).toEqual(["b"]);
  });

  test("keeps the given order, not time order", () => {
    const targets = targetsFromCues([cue("late", 9, true), cue("early", 1, true)]);
    expect(targets.map((t) => t.id)).toEqual(["late", "early"]);
  });

  test("returns an empty list for no cues, or for no judged cues", () => {
    expect(targetsFromCues([])).toEqual([]);
    expect(targetsFromCues([cue("a", 1, false)])).toEqual([]);
  });

  test("works on the cues of a compiled chart", () => {
    const c = compileChart(
      chartOf([
        { id: "slam", kind: "slam", at: { type: "time", time: 4 }, judged: true, lane: "parry" },
        { id: "flash", kind: "flash", at: { type: "time", time: 2 } },
        { id: "roll", kind: "roll", at: { type: "time", time: 6 }, judged: true },
      ]),
    );
    expect(targetsFromCues(c.cues)).toStrictEqual([
      { id: "slam", time: 4, lane: "parry" },
      { id: "roll", time: 6 },
    ]);
  });
});

describe("JudgementSession key lanes", () => {
  const options: JudgementSessionOptions = { keyLanes: { KeyA: "parry", KeyD: "dodge" } };

  test("record uses the lane mapped to the key and stores it on the RawInput", () => {
    const s = new JudgementSession(laned, cal, undefined, options);
    const raw = s.record("KeyD", 0, 1.0);
    expect(raw.lane).toBe("dodge");
    expect(s.inputs()[0]!.lane).toBe("dodge");
  });

  test("a key press is judged against its lane: KeyD at 1.00 takes d as early, p misses", () => {
    const s = new JudgementSession(laned, cal, undefined, options);
    s.record("KeyD", 0, 1.0);
    s.advance(5);
    const byId = new Map(s.judgements().map((j) => [j.targetId, j]));
    expect(byId.get("d")!.verdict).toBe("early");
    expect(byId.get("d")!.errorMs).toBeCloseTo(-80);
    expect(byId.get("d")!.inputId).not.toBeNull();
    expect(byId.get("p")!.verdict).toBe("miss");
  });

  test("KeyA at 1.06 takes p as late even though d is nearer", () => {
    const s = new JudgementSession(laned, cal, undefined, options);
    s.record("KeyA", 0, 1.06);
    s.advance(5);
    const byId = new Map(s.judgements().map((j) => [j.targetId, j]));
    expect(byId.get("p")!.verdict).toBe("late");
    expect(byId.get("p")!.errorMs).toBeCloseTo(60);
    expect(byId.get("d")!.verdict).toBe("miss");
  });

  test("an explicit lane argument overrides the key lane", () => {
    const s = new JudgementSession(laned, cal, undefined, options);
    const raw = s.record("KeyD", 0, 1.0, "parry");
    expect(raw.lane).toBe("parry");
    s.advance(5);
    const byId = new Map(s.judgements().map((j) => [j.targetId, j]));
    expect(byId.get("p")!.verdict).toBe("on-time");
    expect(byId.get("d")!.verdict).toBe("miss");
  });

  test("a key with no mapping has no lane and judges by nearest target", () => {
    const s = new JudgementSession(laned, cal, undefined, options);
    const raw = s.record("Space", 0, 1.06);
    expect(raw.lane).toBeUndefined();
    s.advance(5);
    const byId = new Map(s.judgements().map((j) => [j.targetId, j]));
    expect(byId.get("d")!.verdict).toBe("on-time");
    expect(byId.get("p")!.verdict).toBe("miss");
  });

  test("an unmapped lane is a stray and misses both targets", () => {
    const s = new JudgementSession(laned, cal, undefined, options);
    s.record("KeyK", 0, 1.0, "kick");
    s.advance(5);
    expect(s.strays().length).toBe(1);
    expect(s.judgements().map((j) => j.verdict)).toEqual(["miss", "miss"]);
  });

  test("with no options a recorded input has no lane", () => {
    const s = new JudgementSession(laned, cal);
    expect(s.record("KeyD", 0, 1.0).lane).toBeUndefined();
  });

  test("an explicit lane works without any keyLanes option", () => {
    const s = new JudgementSession(laned, cal, undefined, {});
    expect(s.record("Space", 0, 1.06, "parry").lane).toBe("parry");
    s.advance(5);
    expect(s.judgements().find((j) => j.targetId === "p")!.verdict).toBe("late");
  });

  test("custom windows are still honoured when options are passed", () => {
    const s = new JudgementSession([{ id: "t", time: 1, lane: "parry" }], cal, { onTime: 0.02, hit: 0.05 }, options);
    s.record("KeyA", 0, 1.04);
    s.advance(5);
    expect(s.judgements()[0]!.verdict).toBe("late");
  });
});

describe("JudgementSession without lanes is unchanged", () => {
  const plain = [
    { id: "t1", time: 1 },
    { id: "t2", time: 2 },
  ];

  test("the three-argument constructor still judges, and raw inputs carry no lane", () => {
    const s = new JudgementSession(plain, cal);
    const raw = s.record("Space", 0, 1.02);
    expect(raw.lane).toBeUndefined();
    s.advance(5);
    expect(s.judgements().map((j) => j.verdict)).toEqual(["on-time", "miss"]);
  });

  test("an input delivered after a provisional miss still revises it before the judgement is final", () => {
    const s = new JudgementSession(plain, cal);
    expect(s.advance(1.16).added[0]!.verdict).toBe("miss");
    s.record("Space", 0, 1.01);
    expect(s.advance(1.17).revised.map((j) => j.verdict)).toEqual(["on-time"]);
  });
});

