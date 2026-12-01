import { compileChart } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { nextCueId, placeHit, removeCue, snapCue, snapTime } from "../src/index.ts";
import { chart, plugin } from "./helpers.ts";

describe("nextCueId", () => {
  it("returns the lowest unused number for the prefix", () => {
    const c = { ...chart(), cues: [{ id: "note1", kind: "note", at: { type: "time" as const, time: 1 } }] };
    expect(nextCueId(c, "note")).toBe("note2");
    expect(nextCueId(c, "long")).toBe("long1");
  });
});

describe("snapTime", () => {
  it("prefers an onset within the onset window", () => {
    expect(snapTime(chart(), 12.36)).toEqual({ at: { type: "onset", markerId: "o-snare" } });
  });

  it("falls back to the nearest beat subdivision, as a beat marker plus a beat offset", () => {
    // 10.26 s is 0.52 of the way from b-0 to b-1; the nearest quarter is 0.5.
    expect(snapTime(chart(), 10.26, { subdivision: 4 })).toEqual({ at: { type: "beat", markerId: "b-0" }, offsetBeats: 0.5 });
  });

  it("lands on a beat itself with no offset, rolling over to the next beat", () => {
    expect(snapTime(chart(), 10.49, { subdivision: 4 })).toEqual({ at: { type: "beat", markerId: "b-1" } });
  });

  it("ignores onsets when the onset window is 0", () => {
    // 12.384 s is 0.768 of the way from b-4 (12.0 s) to b-5; the nearest quarter is 0.75.
    expect(snapTime(chart(), 12.384, { onsetWindow: 0, subdivision: 4 })).toEqual({ at: { type: "beat", markerId: "b-4" }, offsetBeats: 0.75 });
  });

  it("uses an exact time, rounded to the millisecond, outside the beat map", () => {
    expect(snapTime(chart(), 20.12345)).toEqual({ at: { type: "time", time: 20.123 } });
    expect(snapTime(chart(), 10.26, { subdivision: 0 })).toEqual({ at: { type: "time", time: 10.26 } });
  });

  it("compiles to the snapped time", () => {
    const c = chart();
    const s = snapTime(c, 10.26, { subdivision: 4 });
    c.cues.push({ id: "n", kind: "note", at: s.at, offsetBeats: s.offsetBeats, judged: true });
    expect(compileChart(c, { kinds: plugin.kinds }).byId.get("n")!.start).toBeCloseTo(10.25, 9);
  });
});

describe("placeHit", () => {
  it("adds the plugin's cues with fresh ids and leaves the input chart untouched", () => {
    const before = chart();
    before.cues.push({ id: "note1", kind: "note", at: { type: "time", time: 1 }, judged: true });
    const { chart: after, ids } = placeHit(before, plugin, { at: { type: "onset", markerId: "o-snare" }, lane: "warned" });
    expect(before.cues).toHaveLength(1);
    expect(ids).toEqual(["note2", "warn1"]);
    const compiled = compileChart(after, { kinds: plugin.kinds });
    expect(compiled.ok).toBe(true);
    expect(compiled.byId.get("note2")!.start).toBeCloseTo(12.384, 9);
    expect(compiled.byId.get("note2")!.lane).toBe("warned");
    expect(compiled.byId.get("warn1")!.start).toBeCloseTo(11.884, 6);
    expect(compiled.byId.get("warn1")!.end).toBeCloseTo(12.384, 9);
  });

  it("moves a hit and the cues anchored to it when its onset marker is corrected", () => {
    const { chart: c } = placeHit(chart(), plugin, { at: { type: "onset", markerId: "o-snare" }, lane: "warned" });
    c.onsets = c.onsets.map((m) => (m.id === "o-snare" ? { ...m, time: 12.4 } : m));
    const compiled = compileChart(c, { kinds: plugin.kinds });
    expect(compiled.byId.get("note1")!.start).toBeCloseTo(12.4, 9);
    expect(compiled.byId.get("warn1")!.end).toBeCloseTo(12.4, 9);
  });
});

describe("snapCue", () => {
  it("re-anchors a time cue to the nearest onset within range and drops its offsets", () => {
    const c = chart();
    c.cues.push({ id: "n", kind: "note", at: { type: "time", time: 12.3 }, offsetSeconds: 0.05, offsetBeats: 0.1, judged: true });
    const { chart: snapped, markerId } = snapCue(c, "n", "onset");
    expect(markerId).toBe("o-snare");
    const cue = snapped.cues.find((x) => x.id === "n")!;
    expect(cue.at).toEqual({ type: "onset", markerId: "o-snare" });
    expect(cue.offsetSeconds).toBeUndefined();
    expect(cue.offsetBeats).toBeUndefined();
  });

  it("re-anchors to the nearest beat", () => {
    const c = chart();
    c.cues.push({ id: "n", kind: "note", at: { type: "time", time: 12.45 }, judged: true });
    const { chart: snapped, markerId } = snapCue(c, "n", "beat");
    expect(markerId).toBe("b-5");
    expect(compileChart(snapped).byId.get("n")!.start).toBeCloseTo(12.5, 9);
  });

  it("leaves the chart unchanged when no marker is within range", () => {
    const c = chart();
    c.cues.push({ id: "n", kind: "note", at: { type: "time", time: 20 }, judged: true });
    const { chart: same, markerId } = snapCue(c, "n", "onset", 0.1);
    expect(markerId).toBeNull();
    expect(same).toBe(c);
  });
});

describe("removeCue", () => {
  it("removes the cue and every cue anchored to it", () => {
    let c = placeHit(chart(), plugin, { at: { type: "onset", markerId: "o-snare" }, lane: "warned" }).chart;
    c = placeHit(c, plugin, { at: { type: "time", time: 5 }, lane: "a" }).chart;
    const after = removeCue(c, "note1");
    expect(after.cues.map((x) => x.id)).toEqual(["note2"]);
    expect(compileChart(after, { kinds: plugin.kinds }).ok).toBe(true);
  });
});
