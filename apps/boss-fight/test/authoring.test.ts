import { createChart, type Marker } from "@skeleton-crew/engine";
import { placeHit, recordTaps } from "@skeleton-crew/editor";
import { describe, expect, it } from "vitest";
import { DEFAULT_SLAM_DAMAGE, FIGHT_PLUGIN, FIGHT_RECORDING, fightPlugin, loadEncounter } from "../src/encounter.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 };

/** 120 BPM from 10 s to 14 s and a snare at 12.384 s. */
const base = () => createChart(rec, { beats: Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)), onsets: [onset("o-snare", 12.384)] });

describe("fight plugin", () => {
  it("turns one hit into a judged slam from the hit's direction, with a windup two beats before it", () => {
    const { chart, ids } = placeHit(base(), FIGHT_PLUGIN, { at: { type: "onset", markerId: "o-snare" }, lane: "left" });
    expect(ids).toEqual(["slam1", "warn1"]);
    const enc = loadEncounter(chart);
    expect(enc.ok).toBe(true);
    expect(enc.targets).toEqual([{ id: "slam1", time: 12.384, lane: "left" }]);
    expect(enc.slams[0]!.data.damage).toBe(DEFAULT_SLAM_DAMAGE);
    const warning = enc.compiled.byId.get("warn1")!;
    expect(warning.start).toBeCloseTo(11.384, 6);
    expect(warning.end).toBeCloseTo(12.384, 9);
  });

  it("takes the slam damage and windup length as options", () => {
    const { chart } = placeHit(base(), fightPlugin({ damage: 8, warningBeats: 4 }), { at: { type: "time", time: 13 }, lane: "up" });
    const enc = loadEncounter(chart);
    expect(enc.slams[0]!.data.damage).toBe(8);
    expect(enc.compiled.byId.get("warn1")!.start).toBeCloseTo(11, 6);
  });
});

describe("recording attacks", () => {
  it("snaps a direction-key tap up to 100 ms off a drum onset onto the onset", () => {
    const { chart } = recordTaps(base(), FIGHT_PLUGIN, [{ lane: "right", time: 12.47, end: 12.5 }], FIGHT_RECORDING);
    expect(chart.cues.find((c) => c.id === "slam1")!.at).toEqual({ type: "onset", markerId: "o-snare" });
    expect(loadEncounter(chart).targets[0]!.lane).toBe("right");
  });

  it("snaps a tap away from any onset to the nearest quarter beat", () => {
    const { chart } = recordTaps(base(), FIGHT_PLUGIN, [{ lane: "down", time: 10.76 }], FIGHT_RECORDING);
    expect(loadEncounter(chart).slams[0]!.start).toBeCloseTo(10.75, 9);
  });

  it("keeps a long press as one instant slam, since slams cannot be held", () => {
    const { chart } = recordTaps(base(), FIGHT_PLUGIN, [{ lane: "up", time: 12.4, end: 13.9 }], FIGHT_RECORDING);
    const enc = loadEncounter(chart);
    expect(enc.ok).toBe(true);
    expect(enc.slams).toHaveLength(1);
    expect(enc.slams[0]!.instant).toBe(true);
  });
});
