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

describe("final judgements", () => {
  const one = [{ id: "t", time: 1.0 }];

  test("the spec example: miss, then late input revises it, then it becomes final, then later input is a stray", () => {
    const s = new JudgementSession(one, cal, undefined, { finalizeAfter: 0.05 });

    const u1 = s.advance(1.16);
    expect(u1.added.map((j) => j.verdict)).toEqual(["miss"]);
    expect(u1.final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);

    const first = s.record("Space", 0, 1.02);
    const u2 = s.advance(1.17);
    expect(u2.revised.map((j) => j.verdict)).toEqual(["on-time"]);
    expect(u2.revised[0]!.inputId).toBe(first.id);
    expect(u2.final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);

    const u3 = s.advance(1.21);
    expect(u3.final.map((j) => [j.targetId, j.verdict, j.inputId])).toEqual([["t", "on-time", first.id]]);
    expect(s.isFinal("t")).toBe(true);

    const second = s.record("Space", 0, 1.0); // closer to the target, but recorded too late
    const u4 = s.advance(1.3);
    expect(u4.revised).toEqual([]);
    expect(u4.added).toEqual([]);
    expect(u4.final).toEqual([]);
    expect(s.strays().map((r) => r.id)).toEqual([second.id]);
    const j = s.judgements()[0]!;
    expect(j.verdict).toBe("on-time");
    expect(j.inputId).toBe(first.id);
    expect(j.errorMs).toBeCloseTo(20);
  });

  test("the second spec example: an unanswered target is a final miss in the same call, and a late input is a stray", () => {
    const s = new JudgementSession(one, cal, undefined, { finalizeAfter: 0.05 });
    const u = s.advance(1.21);
    expect(u.added.map((j) => j.verdict)).toEqual(["miss"]);
    expect(u.final.map((j) => [j.targetId, j.verdict])).toEqual([["t", "miss"]]);
    expect(s.isFinal("t")).toBe(true);

    const late = s.record("Space", 0, 1.0);
    const u2 = s.advance(1.3);
    expect(u2.revised).toEqual([]);
    expect(u2.final).toEqual([]);
    expect(s.strays().map((r) => r.id)).toEqual([late.id]);
    expect(s.judgements()[0]!.verdict).toBe("miss");
    expect(s.judgements()[0]!.inputId).toBeNull();
  });

  test("finalizeAfter defaults to 0.05 s", () => {
    const s = new JudgementSession(one, cal);
    expect(s.advance(1.19).final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);
    expect(s.advance(1.21).final.map((j) => j.targetId)).toEqual(["t"]);
    expect(s.isFinal("t")).toBe(true);
  });

  test("a custom finalizeAfter moves the point of finality", () => {
    const s = new JudgementSession(one, cal, undefined, { finalizeAfter: 0.5 });
    expect(s.advance(1.6).final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);
    expect(s.advance(1.7).final.map((j) => j.targetId)).toEqual(["t"]);
  });

  test("finalizeAfter 0 makes a judgement final as soon as the hit window has passed", () => {
    const s = new JudgementSession(one, cal, undefined, { finalizeAfter: 0 });
    expect(s.advance(1.14).final).toEqual([]);
    expect(s.advance(1.16).final.map((j) => j.verdict)).toEqual(["miss"]);
  });

  test("finality uses the hit window of the session windows", () => {
    const s = new JudgementSession(one, cal, { onTime: 0.03, hit: 0.1 });
    expect(s.advance(1.14).final).toEqual([]);
    expect(s.advance(1.16).final.map((j) => j.targetId)).toEqual(["t"]);
  });

  test("finality uses the calibrated now, not the raw heard time", () => {
    const s = new JudgementSession(one, { inputOffsetMs: 100, visualOffsetMs: 0 });
    // heard 1.28 is song time 1.18: past the hit window, not yet past the final point 1.20
    expect(s.advance(1.28).final).toEqual([]);
    expect(s.isFinal("t")).toBe(false);
    expect(s.advance(1.32).final.map((j) => j.targetId)).toEqual(["t"]);
  });

  test("hits become final too, and the hit is not reassigned to an input recorded later", () => {
    const s = new JudgementSession(one, cal);
    const hit = s.record("Space", 0, 1.05);
    s.advance(1.1);
    expect(s.isFinal("t")).toBe(false);
    const u = s.advance(1.3);
    expect(u.final.map((j) => [j.verdict, j.inputId])).toEqual([["on-time", hit.id]]);
    const closer = s.record("Space", 0, 1.0);
    const u2 = s.advance(1.4);
    expect(u2.revised).toEqual([]);
    expect(s.strays().map((r) => r.id)).toEqual([closer.id]);
    const j = s.judgements()[0]!;
    expect(j.inputId).toBe(hit.id);
    expect(j.errorMs).toBeCloseTo(50);
  });

  test("before finality a closer input recorded late still takes the target", () => {
    const s = new JudgementSession(one, cal);
    const first = s.record("Space", 0, 1.1);
    s.advance(1.15);
    const closer = s.record("Space", 0, 1.0);
    s.advance(1.18);
    expect(s.isFinal("t")).toBe(false);
    expect(s.judgements()[0]!.inputId).toBe(closer.id);
    expect(s.strays().map((r) => r.id)).toEqual([first.id]);
  });

  test("each target appears in final exactly once over the session", () => {
    const targets = [
      { id: "t1", time: 1 },
      { id: "t2", time: 2 },
      { id: "t3", time: 3 },
    ];
    const s = new JudgementSession(targets, cal);
    s.record("Space", 0, 1.0);
    const seen: string[] = [];
    for (const now of [0.5, 1.1, 1.21, 1.5, 2.21, 2.5, 3.1, 3.21, 3.3, 4, 5]) {
      seen.push(...s.advance(now).final.map((j) => j.targetId));
    }
    expect(seen).toEqual(["t1", "t2", "t3"]);
  });

  test("revised never contains a target that was already final", () => {
    const targets = [
      { id: "t1", time: 1 },
      { id: "t2", time: 2 },
    ];
    const s = new JudgementSession(targets, cal);
    s.advance(1.3); // t1 final miss
    s.advance(2.16); // t2 provisional miss, not final until 2.20
    s.record("Space", 0, 1.0); // would have hit t1 before finality
    s.record("Space", 0, 2.02); // hits t2, which is not final yet
    const u = s.advance(2.17);
    expect(u.revised.map((j) => j.targetId)).toEqual(["t2"]);
    expect(u.revised.some((j) => j.targetId === "t1")).toBe(false);
    expect(s.judgements().find((j) => j.targetId === "t1")!.verdict).toBe("miss");
  });

  test("a late input whose only compatible candidates are final becomes a stray, even with other lanes open", () => {
    const targets = [
      { id: "p", time: 1.0, lane: "parry" },
      { id: "d", time: 1.1, lane: "dodge" },
    ];
    const s = new JudgementSession(targets, cal);
    s.advance(1.26); // p final miss; d is a provisional miss, not final until 1.30
    expect(s.isFinal("p")).toBe(true);
    expect(s.isFinal("d")).toBe(false);
    const late = s.record("Space", 0, 1.02, "parry");
    s.advance(1.27);
    expect(s.strays().map((r) => r.id)).toEqual([late.id]);
    expect(s.judgements().find((j) => j.targetId === "p")!.verdict).toBe("miss");
    expect(s.judgements().find((j) => j.targetId === "d")!.verdict).toBe("miss");
  });

  test("isFinal is false for a target not yet judged and for an unknown id", () => {
    const s = new JudgementSession(one, cal);
    expect(s.isFinal("t")).toBe(false);
    s.advance(0.5);
    expect(s.isFinal("t")).toBe(false);
    expect(s.isFinal("nope")).toBe(false);
  });

  test("finalJudgements lists only final targets, sorted by target time", () => {
    const targets = [
      { id: "t2", time: 2 },
      { id: "t1", time: 1 },
      { id: "t3", time: 3 },
    ];
    const s = new JudgementSession(targets, cal);
    expect(s.finalJudgements()).toEqual([]);
    s.record("Space", 0, 2.0);
    s.advance(2.3); // t1 and t2 final, t3 not yet judged
    expect(s.finalJudgements().map((j) => [j.targetId, j.verdict])).toEqual([
      ["t1", "miss"],
      ["t2", "on-time"],
    ]);
    s.advance(3.3);
    expect(s.finalJudgements().map((j) => j.targetId)).toEqual(["t1", "t2", "t3"]);
  });
});
