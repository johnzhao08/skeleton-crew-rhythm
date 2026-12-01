import { compileChart, createChart, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { addCueAt, addFade, addImpact, EDITOR_KINDS, nextCueId, removeCue, snapCue } from "../src/authoring.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });

/** 120 BPM: a beat every 0.5 s from 10 s to 14 s, and a snare onset at 12.384 s. */
function chart(): Chart {
  const beats = Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5));
  return createChart(
    { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 },
    { beats, onsets: [onset("o-1", 11.02), onset("o-snare", 12.384)], cues: [] },
  );
}

describe("nextCueId", () => {
  it("returns the lowest unused number for the prefix", () => {
    const c = { ...chart(), cues: [{ id: "slam1", kind: "slam", at: { type: "time" as const, time: 1 } }] };
    expect(nextCueId(c, "slam")).toBe("slam2");
    expect(nextCueId(c, "fade")).toBe("fade1");
  });
});

describe("addImpact", () => {
  it("snaps a judged parry slam to the onset and starts its warning two beats earlier", () => {
    const before = chart();
    const { chart: after, slamId, warningId } = addImpact(before, "o-snare");
    expect(before.cues).toHaveLength(0);
    const compiled = compileChart(after, { kinds: EDITOR_KINDS });
    expect(compiled.ok).toBe(true);
    const slam = compiled.byId.get(slamId)!;
    const warning = compiled.byId.get(warningId)!;
    expect(slam.start).toBeCloseTo(12.384, 9);
    expect(slam.judged).toBe(true);
    expect(slam.lane).toBe("parry");
    expect(warning.start).toBeCloseTo(12.384 - 1.0, 6);
    expect(warning.end).toBeCloseTo(12.384, 9);
    expect(warning.judged).toBe(false);
  });

  it("moves the slam and its warning when the onset marker is corrected", () => {
    const { chart: c, slamId, warningId } = addImpact(chart(), "o-snare");
    c.onsets = c.onsets.map((m) => (m.id === "o-snare" ? { ...m, time: 12.4 } : m));
    const compiled = compileChart(c, { kinds: EDITOR_KINDS });
    expect(compiled.byId.get(slamId)!.start).toBeCloseTo(12.4, 9);
    expect(compiled.byId.get(warningId)!.end).toBeCloseTo(12.4, 9);
  });

  it("accepts a different warning length in beats", () => {
    const { chart: c, warningId } = addImpact(chart(), "o-snare", { warningBeats: 4 });
    expect(compileChart(c).byId.get(warningId)!.start).toBeCloseTo(12.384 - 2.0, 6);
  });

  it("throws for an unknown onset", () => {
    expect(() => addImpact(chart(), "o-missing")).toThrow(/o-missing/);
  });
});

describe("addFade", () => {
  it("anchors a fade to a beat marker with a length in beats and from/to levels", () => {
    const { chart: c, cueId } = addFade(chart(), beat("b-2", 11), { beats: 4, from: 0, to: 1 });
    const compiled = compileChart(c, { kinds: EDITOR_KINDS });
    expect(compiled.ok).toBe(true);
    const fade = compiled.byId.get(cueId)!;
    expect(fade.kind).toBe("fade");
    expect(fade.start).toBeCloseTo(11, 9);
    expect(fade.end).toBeCloseTo(13, 9);
    expect(fade.data).toMatchObject({ from: 0, to: 1 });
    expect(c.cues.find((x) => x.id === cueId)!.at).toEqual({ type: "beat", markerId: "b-2" });
  });

  it("anchors to an onset marker when given one", () => {
    const { chart: c, cueId } = addFade(chart(), onset("o-1", 11.02));
    expect(c.cues.find((x) => x.id === cueId)!.at).toEqual({ type: "onset", markerId: "o-1" });
  });
});

describe("addCueAt", () => {
  it("places a cue at an exact song time rounded to the millisecond", () => {
    const { chart: c, cueId } = addCueAt(chart(), "flash", 12.38449);
    expect(c.cues.find((x) => x.id === cueId)!.at).toEqual({ type: "time", time: 12.384 });
    expect(compileChart(c, { kinds: EDITOR_KINDS }).ok).toBe(true);
  });
});

describe("snapCue", () => {
  it("re-anchors a time cue to the nearest onset within range", () => {
    const { chart: c, cueId } = addCueAt(chart(), "flash", 12.35);
    const { chart: snapped, markerId } = snapCue(c, cueId, "onset");
    expect(markerId).toBe("o-snare");
    expect(snapped.cues.find((x) => x.id === cueId)!.at).toEqual({ type: "onset", markerId: "o-snare" });
    expect(compileChart(snapped).byId.get(cueId)!.start).toBeCloseTo(12.384, 9);
  });

  it("re-anchors to the nearest beat", () => {
    const { chart: c, cueId } = addCueAt(chart(), "flash", 12.45);
    const { chart: snapped, markerId } = snapCue(c, cueId, "beat");
    expect(markerId).toBe("b-5");
    expect(compileChart(snapped).byId.get(cueId)!.start).toBeCloseTo(12.5, 9);
  });

  it("drops any offsets so the cue lands on the marker itself", () => {
    const c = chart();
    c.cues.push({ id: "f", kind: "flash", at: { type: "time", time: 12.3 }, offsetSeconds: 0.05, offsetBeats: 0.1 });
    const { chart: snapped } = snapCue(c, "f", "onset");
    const cue = snapped.cues.find((x) => x.id === "f")!;
    expect(cue.offsetSeconds).toBeUndefined();
    expect(cue.offsetBeats).toBeUndefined();
  });

  it("leaves the chart unchanged when no marker is within range", () => {
    const { chart: c, cueId } = addCueAt(chart(), "flash", 20);
    const { chart: same, markerId } = snapCue(c, cueId, "onset", 0.1);
    expect(markerId).toBeNull();
    expect(same).toBe(c);
  });
});

describe("removeCue", () => {
  it("removes the cue and every cue anchored to it", () => {
    const { chart: c, slamId } = addImpact(chart(), "o-snare");
    const { chart: withFlash } = addCueAt(c, "flash", 5);
    const after = removeCue(withFlash, slamId);
    expect(after.cues.map((x) => x.kind)).toEqual(["flash"]);
    expect(compileChart(after, { kinds: EDITOR_KINDS }).ok).toBe(true);
  });
});

describe("EDITOR_KINDS", () => {
  it("rejects a fade without a length and a slam that is not judged", () => {
    const c = chart();
    c.cues.push({ id: "f", kind: "fade", at: { type: "time", time: 1 } }, { id: "s", kind: "slam", at: { type: "time", time: 2 } });
    const compiled = compileChart(c, { kinds: EDITOR_KINDS });
    expect(compiled.ok).toBe(false);
    expect(compiled.issues.map((i) => i.cueId).sort()).toEqual(["f", "s"]);
  });

  it("rejects fade levels outside 0 to 1", () => {
    const c = chart();
    c.cues.push({ id: "f", kind: "fade", at: { type: "time", time: 1 }, length: { seconds: 1 }, data: { from: 0, to: 2 } });
    expect(compileChart(c, { kinds: EDITOR_KINDS }).ok).toBe(false);
  });
});
