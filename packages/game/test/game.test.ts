import { createChart, JudgementSession, NEUTRAL_CALIBRATION } from "@skeleton-crew/engine";
import { placeHit, recordTaps } from "@skeleton-crew/editor";
import { describe, expect, it } from "vitest";
import { defineGame } from "../src/index.ts";
import { base, FIGHT, LANES, rec } from "./helpers.ts";

const fight = defineGame(FIGHT);
const lanes = defineGame(LANES);

describe("key mapping", () => {
  it("maps every key of every lane to that lane", () => {
    expect(fight.keyLanes).toMatchObject({ ArrowUp: "up", KeyW: "up", KeyD: "right" });
    expect(Object.keys(lanes.keyLanes)).toEqual(["KeyS", "KeyD", "KeyF", "Space", "KeyJ", "KeyK", "KeyL"]);
  });

  it("rejects a key given to two lanes and an empty lane list", () => {
    expect(() => defineGame({ ...LANES, lanes: [{ id: "a", keys: ["KeyA"] }, { id: "b", keys: ["KeyA"] }] })).toThrow(/KeyA/);
    expect(() => defineGame({ ...LANES, lanes: [] })).toThrow();
  });
});

describe("notes from hits", () => {
  it("makes a judged note on the hit's lane, with a windup the set number of beats before it", () => {
    const { chart, ids } = placeHit(base(), fight.plugin, { at: { type: "onset", markerId: "o-snare" }, lane: "left" });
    expect(ids).toEqual(["slam1", "warning1"]);
    const song = fight.load(chart);
    expect(song.ok).toBe(true);
    expect(song.targets).toEqual([{ id: "slam1", time: 12.384, lane: "left" }]);
    expect(song.notes[0]!.data.damage).toBe(15);
    expect(song.compiled.byId.get("warning1")).toMatchObject({ start: expect.closeTo(11.384, 6), end: expect.closeTo(12.384, 9), judged: false });
  });

  it("makes a hold from a hit with a length when holds are on, with a release target at its end", () => {
    const { chart } = placeHit(base(), lanes.plugin, { at: { type: "beat", markerId: "b-2" }, lane: "l4", length: { beats: 2 } });
    const song = lanes.load(chart);
    expect(song.notes[0]!.kind).toBe("hold");
    expect(song.targets).toEqual([{ id: "hold1", time: 11, lane: "l4", release: 12 }]);
  });

  it("drops the length when holds are off, so every note is a tap", () => {
    const { chart } = placeHit(base(), fight.plugin, { at: { type: "time", time: 13 }, lane: "up", length: { beats: 2 } });
    expect(fight.load(chart).notes[0]!.instant).toBe(true);
  });

  it("rejects a note outside the lanes, but lets an any-key lane through with no lane on its target", () => {
    const bad = createChart(rec, { cues: [{ id: "x", kind: "note", at: { type: "time", time: 1 }, judged: true, lane: "l9" }] });
    expect(lanes.load(bad).errors.join(" ")).toMatch(/x/);
    const legacy = createChart(rec, { cues: [{ id: "s", kind: "slam", at: { type: "time", time: 2 }, judged: true, lane: "parry" }] });
    const song = fight.load(legacy);
    expect(song.ok).toBe(true);
    expect(song.targets[0]!.lane).toBeUndefined();
  });

  it("ignores cue kinds the game does not use", () => {
    const chart = createChart(rec, { cues: [{ id: "f", kind: "fade", at: { type: "time", time: 1 }, length: { seconds: 1 } }, { id: "s", kind: "slam", at: { type: "time", time: 2 }, judged: true, lane: "up" }] });
    expect(fight.load(chart).notes.map((n) => n.id)).toEqual(["s"]);
  });

  it("judges a press only in the note's lane", () => {
    const { chart } = placeHit(base(), lanes.plugin, { at: { type: "beat", markerId: "b-2" }, lane: "l2" });
    const verdict = (code: string) => {
      const s = new JudgementSession(lanes.load(chart).targets, NEUTRAL_CALIBRATION, undefined, { keyLanes: lanes.keyLanes });
      s.record(code, 0, 11.01);
      s.advance(20);
      return s.judgements()[0]!.verdict;
    };
    expect([verdict("KeyD"), verdict("KeyF")]).toEqual(["on-time", "miss"]);
  });
});

describe("recording", () => {
  it("snaps to a drum within the onset window, else to the beat subdivision", () => {
    const { chart } = recordTaps(base(), fight.plugin, [{ lane: "right", time: 12.47 }, { lane: "down", time: 10.76 }], fight.recording);
    const song = fight.load(chart);
    expect(chart.cues.find((c) => c.id === "slam2")!.at).toEqual({ type: "onset", markerId: "o-snare" });
    expect(song.notes[0]!.start).toBeCloseTo(10.75, 9);
  });

  it("turns a long press into a hold only when holds are on", () => {
    const taps = [{ lane: "l5", time: 10.51, end: 11.49 }];
    expect(lanes.load(recordTaps(base(), lanes.plugin, taps, lanes.recording).chart).notes[0]).toMatchObject({ kind: "hold", end: expect.closeTo(11.5, 9) });
    expect(fight.load(recordTaps(base(), fight.plugin, [{ ...taps[0]!, lane: "up" }], fight.recording).chart).notes[0]!.instant).toBe(true);
  });
});
