import { describe, expect, test } from "vitest";
import type { CompiledCue } from "../src/chart/types.ts";
import { CuePlayer, CueTimeline } from "../src/cues/timeline.ts";
import { LookaheadCursor } from "../src/audio/scheduler.ts";

const cue = (id: string, start: number, end = start): CompiledCue => ({
  id, kind: id, track: "main", start, end, instant: start === end, judged: false, beat: NaN, data: {},
});

const timeline = new CueTimeline([cue("fade", 2, 4), cue("accent", 3), cue("glow", 4, 6), cue("boom", 5)]);

describe("CueTimeline", () => {
  test("reconstructs active state at any time", () => {
    const mid = timeline.activeAt(3);
    expect(mid.map((a) => a.cue.id)).toEqual(["fade"]);
    expect(mid[0]!.progress).toBeCloseTo(0.5);
    expect(timeline.activeAt(4).map((a) => a.cue.id)).toEqual(["glow"]);
    expect(timeline.activeAt(1)).toEqual([]);
  });

  test("lists crossed edges in order", () => {
    expect(timeline.edgesBetween(2.5, 5).map((e) => `${e.type}:${e.cue.id}`)).toEqual(["start:accent", "end:fade", "start:glow", "start:boom"]);
    expect(timeline.edgesBetween(3, 3.5)).toEqual([]);
  });
});

describe("CuePlayer", () => {
  test("fires one-shots once during playback", () => {
    const p = new CuePlayer(timeline);
    p.seek(0);
    const fired: string[] = [];
    for (let t = 0; t <= 6; t += 1 / 60) fired.push(...p.update(t).fired.filter((e) => e.cue.instant).map((e) => e.cue.id));
    expect(fired).toEqual(["accent", "boom"]);
  });

  test("seeking into a fade rebuilds state without firing skipped one-shots", () => {
    const p = new CuePlayer(timeline);
    p.update(0);
    const u = p.seek(3.5);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
    expect(u.active[0]!.progress).toBeCloseTo(0.75);
    // Continuing playback (frame-sized steps) then fires the next one-shot.
    const fired: string[] = [];
    // Step by frame index so float drift cannot stop the loop just short of 5 s.
    for (let i = 1; i <= 92; i++) fired.push(...p.update(3.5 + i / 60).fired.map((e) => e.cue.id));
    expect(fired).toContain("boom");
  });

  test("a backwards jump is a seek; a forward hitch still fires what it skipped", () => {
    const p = new CuePlayer(timeline);
    p.update(4.9);
    expect(p.update(5.6).fired.map((e) => e.cue.id)).toEqual(["boom"]);
    expect(p.update(1).seeked).toBe(true);
    const hitch = new CuePlayer(timeline);
    hitch.update(2.5);
    const u = hitch.update(3.4);
    expect(u.seeked).toBe(false);
    expect(u.fired.map((e) => e.cue.id)).toContain("accent");
  });

  test("seeking into a fade, then one long update, fires the next one-shot when maxStep is Infinity", () => {
    const p = new CuePlayer(timeline, { maxStep: Infinity });
    p.update(0);
    const u = p.seek(3.5);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
    expect(u.active[0]!.progress).toBeCloseTo(0.75);
    expect(p.update(5.01).fired.map((e) => e.cue.id)).toContain("boom");
  });

  test("a 5.5 s forward hitch fires what it skipped when maxStep is Infinity", () => {
    const hitch = new CuePlayer(timeline, { maxStep: Infinity });
    hitch.update(0);
    expect(hitch.update(5.5).fired.map((e) => e.cue.id)).toContain("accent");
  });

  test("a forward step longer than the default maxStep is a seek and fires nothing", () => {
    const p = new CuePlayer(timeline);
    p.update(0);
    const u = p.update(5.5);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
  });
});

const ids = (u: { fired: { cue: { id: string } }[] }) => u.fired.map((e) => e.cue.id);
const thirty = Array.from({ length: 30 }, (_, i) => cue(`c${String(i + 1).padStart(2, "0")}`, i + 1));

describe("CuePlayer long forward gaps", () => {
  test("a gap over the default 1 s maxStep is a seek that fires nothing", () => {
    const p = new CuePlayer(new CueTimeline(thirty));
    p.update(0.5);
    const u = p.update(31);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
  });

  test("a long-gap seek rebuilds active state for the new time", () => {
    const p = new CuePlayer(new CueTimeline([cue("long", 20, 40), cue("early", 1, 2)]));
    p.update(0.5);
    const u = p.update(30);
    expect(u.seeked).toBe(true);
    expect(u.active.map((a) => a.cue.id)).toEqual(["long"]);
    expect(u.active[0]!.progress).toBeCloseTo(0.5);
  });

  test("a step of 1 s or less fires every crossed edge in time order", () => {
    const tl = new CueTimeline([cue("a", 1.1), cue("b", 1.5), cue("c", 1.9)]);
    const p = new CuePlayer(tl);
    p.update(1);
    const u = p.update(2);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(["a", "b", "c"]);
  });

  test("a step of exactly 1 s is not a seek", () => {
    const p = new CuePlayer(new CueTimeline([cue("x", 3)]));
    p.update(2.5);
    const u = p.update(3.5);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(["x"]);
  });

  test("a 1 s step whose float difference rounds above 1 s is not a seek", () => {
    // 2.2 - 1.2 === 1.0000000000000002 in binary floating point.
    const p = new CuePlayer(new CueTimeline([cue("x", 2)]));
    p.update(1.2);
    const u = p.update(2.2);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(["x"]);
  });

  test("a maxStep step whose float sum rounds below the end point is not a seek", () => {
    // 0.36 + 1 === 1.3599999999999999 and 0.1 + 0.7 === 0.7999999999999999.
    const p = new CuePlayer(new CueTimeline([cue("x", 1)]));
    p.update(0.36);
    const u = p.update(1.36);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(["x"]);
    const q = new CuePlayer(new CueTimeline([cue("y", 0.5)]), { maxStep: 0.7 });
    q.update(0.1);
    const v = q.update(0.8);
    expect(v.seeked).toBe(false);
    expect(ids(v)).toEqual(["y"]);
  });

  test("maxStep: Infinity fires across any forward gap", () => {
    const p = new CuePlayer(new CueTimeline(thirty), { maxStep: Infinity });
    p.update(0.5);
    const u = p.update(31);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(thirty.map((c) => c.id));
  });

  test("maxStep: 0.25 makes a 0.3 s step a seek", () => {
    const tl = new CueTimeline([cue("x", 0.1)]);
    const p = new CuePlayer(tl, { maxStep: 0.25 });
    p.update(0);
    const u = p.update(0.3);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
  });

  test("maxStep: 0.25 still fires across a 0.2 s step", () => {
    const tl = new CueTimeline([cue("x", 0.1)]);
    const p = new CuePlayer(tl, { maxStep: 0.25 });
    p.update(0);
    const u = p.update(0.2);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(["x"]);
  });
});

describe("CuePlayer cue at the seek point", () => {
  test("seek(0) then paused update fires nothing, the next forward update fires it once", () => {
    const p = new CuePlayer(new CueTimeline([cue("zero", 0)]));
    expect(p.seek(0).fired).toEqual([]);
    expect(ids(p.update(0))).toEqual([]);
    expect(ids(p.update(0.016))).toEqual(["zero"]);
    expect(ids(p.update(0.032))).toEqual([]);
  });

  test("a fresh player fires a cue at the first update time on the next forward update", () => {
    const p = new CuePlayer(new CueTimeline([cue("two", 2)]));
    expect(ids(p.update(2.0))).toEqual([]);
    expect(ids(p.update(2.01))).toEqual(["two"]);
    expect(ids(p.update(2.02))).toEqual([]);
  });

  test("repeated updates at the same position do not consume the seek-point edge", () => {
    const p = new CuePlayer(new CueTimeline([cue("three", 3)]));
    p.seek(3);
    expect(ids(p.update(3))).toEqual([]);
    expect(ids(p.update(3))).toEqual([]);
    expect(ids(p.update(3))).toEqual([]);
    expect(ids(p.update(3.5))).toEqual(["three"]);
  });

  test("the first forward update fires edges from t through t2 inclusive, in order, once", () => {
    const p = new CuePlayer(new CueTimeline([cue("a", 1), cue("b", 1.25), cue("c", 1.5), cue("d", 1.75)]));
    p.seek(1);
    expect(ids(p.update(1.5))).toEqual(["a", "b", "c"]);
    expect(ids(p.update(2))).toEqual(["d"]);
  });

  test("after the first forward update, an edge exactly at the new last position does not refire", () => {
    const p = new CuePlayer(new CueTimeline([cue("a", 1), cue("b", 1.5)]));
    p.seek(1);
    p.update(1.5);
    expect(ids(p.update(1.6))).toEqual([]);
  });

  test("after the first forward update, edges fire on last < time <= now", () => {
    const p = new CuePlayer(new CueTimeline([cue("a", 1), cue("b", 2)]));
    p.seek(1);
    p.update(1.5);
    expect(ids(p.update(2))).toEqual(["b"]);
    expect(ids(p.update(2.5))).toEqual([]);
  });

  test("a backwards seek makes the cue at the landing time fire on the next forward update", () => {
    const p = new CuePlayer(new CueTimeline([cue("two", 2)]));
    p.update(5);
    const u = p.update(2);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
    expect(ids(p.update(2.016))).toEqual(["two"]);
  });

  test("a long-gap seek makes the cue at the landing time fire on the next forward update", () => {
    const p = new CuePlayer(new CueTimeline([cue("ten", 10)]));
    p.update(0);
    expect(p.update(10).seeked).toBe(true);
    expect(ids(p.update(10.016))).toEqual(["ten"]);
  });

  test("an explicit seek after playback also fires a cue at the seek time on the next forward update", () => {
    const p = new CuePlayer(new CueTimeline([cue("four", 4)]));
    p.update(0);
    p.seek(4);
    expect(ids(p.update(4))).toEqual([]);
    expect(ids(p.update(4.016))).toEqual(["four"]);
  });

  test("a seek-point end edge of a ranged cue also fires once", () => {
    const p = new CuePlayer(new CueTimeline([cue("r", 1, 2)]));
    p.seek(2);
    expect(p.update(2.016).fired.map((e) => `${e.type}:${e.cue.id}`)).toEqual(["end:r"]);
  });
});

describe("tie order is code-unit string order", () => {
  test("cues with the same start sort by code unit, not locale", () => {
    const tl = new CueTimeline([cue("a", 1), cue("B", 1)]);
    expect(tl.cues.map((c) => c.id)).toEqual(["B", "a"]);
    const tl2 = new CueTimeline([cue("B", 1), cue("a", 1)]);
    expect(tl2.cues.map((c) => c.id)).toEqual(["B", "a"]);
  });

  test("start edges at the same time sort by code unit", () => {
    const tl = new CueTimeline([cue("a", 1), cue("B", 1)]);
    expect(tl.edgesBetween(0, 2).map((e) => e.cue.id)).toEqual(["B", "a"]);
  });

  test("end edges at the same time sort by code unit", () => {
    const tl = new CueTimeline([cue("a", 0, 2), cue("B", 1, 2)]);
    const ends = tl.edgesBetween(1.5, 3).filter((e) => e.type === "end");
    expect(ends.map((e) => e.cue.id)).toEqual(["B", "a"]);
  });

  test("the player fires same-time edges in code-unit order", () => {
    const p = new CuePlayer(new CueTimeline([cue("a", 1), cue("B", 1)]));
    p.update(0.5);
    expect(ids(p.update(1.5))).toEqual(["B", "a"]);
  });
});

describe("LookaheadCursor", () => {
  test("hands out each item once and resets on seek", () => {
    const c = new LookaheadCursor([{ time: 1 }, { time: 2 }, { time: 3 }]);
    expect(c.take(1.5).map((x) => x.time)).toEqual([1]);
    expect(c.take(1.5)).toEqual([]);
    expect(c.take(10).map((x) => x.time)).toEqual([2, 3]);
    c.reset(2);
    expect(c.take(10).map((x) => x.time)).toEqual([2, 3]);
  });
});
