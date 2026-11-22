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
    // Continuing playback then fires the next one-shot.
    expect(p.update(5.01).fired.map((e) => e.cue.id)).toContain("boom");
  });

  test("a backwards jump is a seek; a forward hitch still fires what it skipped", () => {
    const p = new CuePlayer(timeline);
    p.update(4.9);
    expect(p.update(5.6).fired.map((e) => e.cue.id)).toEqual(["boom"]);
    expect(p.update(1).seeked).toBe(true);
    const hitch = new CuePlayer(timeline);
    hitch.update(0);
    expect(hitch.update(5.5).fired.map((e) => e.cue.id)).toContain("accent");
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
