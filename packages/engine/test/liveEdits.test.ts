import { describe, expect, test } from "vitest";
import type { CompiledCue } from "../src/chart/types.ts";
import { CuePlayer, CueTimeline } from "../src/cues/timeline.ts";

const cue = (id: string, start: number, end = start): CompiledCue => ({
  id, kind: id, track: "main", start, end, instant: start === end, judged: false, beat: NaN, data: {},
});
const ids = (u: { fired: { cue: { id: string } }[] }) => u.fired.map((e) => e.cue.id);

describe("CuePlayer.replaceTimeline", () => {
  const oldTl = new CueTimeline([cue("fade", 2, 4), cue("boom", 5)]);

  test("returns the new timeline's active state at the current position, flagged as a seek, with nothing fired", () => {
    const p = new CuePlayer(oldTl);
    p.update(3);
    const next = new CueTimeline([cue("glow", 2.5, 3.5), cue("other", 8)]);
    const u = p.replaceTimeline(next);
    expect(u.fired).toEqual([]);
    expect(u.seeked).toBe(true);
    expect(u.active.map((a) => a.cue.id)).toEqual(["glow"]);
    expect(u.active[0]!.progress).toBeCloseTo(0.5);
    expect(u.active).toEqual(next.activeAt(3));
  });

  test("keeps the current position and exposes the new timeline", () => {
    const p = new CuePlayer(oldTl);
    p.update(3);
    const next = new CueTimeline([cue("x", 9)]);
    p.replaceTimeline(next);
    expect(p.timeline).toBe(next);
    expect(p.position).toBe(3);
  });

  test("with no position yet it returns empty active state and a seek", () => {
    const p = new CuePlayer(oldTl);
    const u = p.replaceTimeline(new CueTimeline([cue("x", 0, 10)]));
    expect(u).toEqual({ fired: [], active: [], seeked: true });
    expect(p.position).toBeNull();
  });

  test("the next forward update fires edges of the new timeline between the position and now", () => {
    const p = new CuePlayer(oldTl);
    p.update(4.9);
    p.update(5.0);
    p.replaceTimeline(new CueTimeline([cue("early", 4), cue("fresh", 5.2), cue("later", 5.4), cue("far", 9)]));
    const u = p.update(5.3);
    expect(u.seeked).toBe(false);
    expect(ids(u)).toEqual(["fresh"]);
    expect(ids(p.update(5.5))).toEqual(["later"]);
  });

  test("edges that exist only in the old timeline never fire after replacement", () => {
    const p = new CuePlayer(oldTl);
    p.update(4.5);
    p.replaceTimeline(new CueTimeline([cue("elsewhere", 7)]));
    const u = p.update(5.5);
    expect(ids(u)).toEqual([]);
    expect(u.fired).toEqual([]);
  });

  test("a cue placed exactly at the current position does not fire", () => {
    const p = new CuePlayer(oldTl);
    p.update(3.9);
    p.update(4);
    p.replaceTimeline(new CueTimeline([cue("here", 4), cue("fade", 2, 4)]));
    expect(ids(p.update(4.1))).toEqual([]);
    expect(ids(p.update(4.2))).toEqual([]);
  });

  test("end edges at the current position do not fire either", () => {
    const p = new CuePlayer(oldTl);
    p.update(3.9);
    p.update(4);
    p.replaceTimeline(new CueTimeline([cue("span", 2, 4)]));
    expect(p.update(4.1).fired).toEqual([]);
  });

  test("a seek pending before the replacement keeps the inclusive seek-point behaviour", () => {
    const p = new CuePlayer(oldTl);
    p.update(1);
    p.seek(4);
    p.replaceTimeline(new CueTimeline([cue("here", 4), cue("next", 4.05)]));
    expect(ids(p.update(4.1))).toEqual(["here", "next"]);
  });

  test("once a forward update has run after a seek, a later replacement is no longer inclusive", () => {
    const p = new CuePlayer(oldTl);
    p.seek(4);
    p.update(4.5);
    p.replaceTimeline(new CueTimeline([cue("here", 4.5)]));
    expect(ids(p.update(4.6))).toEqual([]);
  });

  test("a pending seek at 0 still fires a cue at 0 after replacement", () => {
    const p = new CuePlayer(oldTl);
    p.seek(0);
    p.replaceTimeline(new CueTimeline([cue("zero", 0)]));
    expect(ids(p.update(0.016))).toEqual(["zero"]);
  });

  test("an edge fires once: a second forward update does not repeat it", () => {
    const p = new CuePlayer(oldTl);
    p.update(4);
    p.update(4.1);
    p.replaceTimeline(new CueTimeline([cue("new", 4.3)]));
    expect(ids(p.update(4.4))).toEqual(["new"]);
    expect(ids(p.update(4.5))).toEqual([]);
  });
});
