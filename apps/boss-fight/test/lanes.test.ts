import { createChart, CueTimeline, JudgementSession, NEUTRAL_CALIBRATION, type Chart, type Marker, type Target } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { buildEncounter, DIRECTION_KEYS, loadEncounter, slamDirection } from "../src/encounter.ts";
import { bossPose } from "../src/visuals.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number, band: Marker["band"]): Marker => ({ id, kind: "onset", time, strength: 1, band, origin: "detected" });
/** Judge presses (key, song time) against targets, as the fight does, and return each verdict. */
function verdicts(targets: Target[], presses: [string, number][]): string[] {
  const session = new JudgementSession(targets, NEUTRAL_CALIBRATION, undefined, { keyLanes: DIRECTION_KEYS });
  for (const [key, t] of presses) session.record(key, t * 1000, t);
  session.advance(1000);
  return session.judgements().map((j) => j.verdict);
}
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 };

/** 120 BPM from 10 s; a kick, a snare, a hat, a second snare. */
function drums(): Chart {
  return createChart(rec, {
    beats: Array.from({ length: 13 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)),
    onsets: [onset("o-kick", 12, "low"), onset("o-snare", 13, "mid"), onset("o-hat", 14, "high"), onset("o-snare2", 15, "mid")],
  });
}

describe("attack directions", () => {
  it("sends kicks from below, hats from above and snares from alternating sides", () => {
    const enc = loadEncounter(buildEncounter(drums(), [12, 13, 14, 15]));
    expect(enc.slams.map((c) => c.lane)).toEqual(["down", "left", "up", "right"]);
    expect(enc.targets.map((t) => t.lane)).toEqual(["down", "left", "up", "right"]);
  });

  it("uses an explicitly requested direction over the drum's", () => {
    const enc = loadEncounter(buildEncounter(drums(), [{ time: 12, lane: "left" }, 13]));
    expect(enc.slams.map((c) => c.lane)).toEqual(["left", "left"]);
  });

  it("reads each slam's direction, and none for a slam outside the four directions", () => {
    const chart = createChart(rec, {
      cues: [
        { id: "a", kind: "slam", at: { type: "time", time: 1 }, judged: true, lane: "up" },
        { id: "b", kind: "slam", at: { type: "time", time: 2 }, judged: true, lane: "parry" },
      ],
    });
    const enc = loadEncounter(chart);
    expect(enc.slams.map(slamDirection)).toEqual(["up", null]);
  });

  it("lets any direction key parry a slam from an older chart in the single parry lane", () => {
    const chart = createChart(rec, { cues: [{ id: "s", kind: "slam", at: { type: "time", time: 2 }, judged: true, lane: "parry" }] });
    const enc = loadEncounter(chart);
    expect(enc.targets[0]!.lane).toBeUndefined();
    expect(verdicts(enc.targets, [["KeyA", 2]])).toEqual(["on-time"]);
  });

  it("maps the arrow keys and WASD to the four directions, and leaves Space unmapped", () => {
    expect(DIRECTION_KEYS).toEqual({
      ArrowUp: "up", KeyW: "up",
      ArrowDown: "down", KeyS: "down",
      ArrowLeft: "left", KeyA: "left",
      ArrowRight: "right", KeyD: "right",
    });
    expect("Space" in DIRECTION_KEYS).toBe(false);
  });

  it("does not let a press in the wrong direction parry a slam", () => {
    const enc = loadEncounter(buildEncounter(drums(), [12]));
    expect(verdicts(enc.targets, [["ArrowUp", 12]])).toEqual(["miss"]);
    expect(verdicts(enc.targets, [["ArrowDown", 12]])).toEqual(["on-time"]);
  });

  it("tells the arena which direction is winding up and striking, from song time alone", () => {
    const enc = loadEncounter(buildEncounter(drums(), [12, 14]));
    const tl = new CueTimeline(enc.compiled.cues);
    expect(bossPose(tl, 11.5)).toMatchObject({ state: "windup", direction: "down" });
    expect(bossPose(tl, 12.1)).toMatchObject({ state: "strike", direction: "down" });
    expect(bossPose(tl, 13.5)).toMatchObject({ state: "windup", direction: "up" });
    expect(bossPose(tl, 10.2)).toMatchObject({ state: "idle", direction: null });
  });
});
