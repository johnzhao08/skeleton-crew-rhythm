import { createChart, JudgementSession, NEUTRAL_CALIBRATION, type Marker } from "@skeleton-crew/engine";
import { placeHit, recordTaps } from "@skeleton-crew/editor";
import { describe, expect, it } from "vitest";
import { LANE_KEYS, LANE_PLUGIN, LANE_RECORDING, LANES, loadSong } from "../src/lanes.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 };
/** 120 BPM from 10 s to 14 s and an onset at 12.384 s. */
const base = () =>
  createChart(rec, {
    beats: Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)),
    onsets: [{ id: "o-1", kind: "onset", time: 12.384, strength: 1, band: "mid", origin: "detected" }],
  });

describe("lanes and keys", () => {
  it("has seven lanes on S D F Space J K L, left to right", () => {
    expect(LANES).toHaveLength(7);
    expect(["KeyS", "KeyD", "KeyF", "Space", "KeyJ", "KeyK", "KeyL"].map((k) => LANE_KEYS[k])).toEqual([...LANES]);
  });
});

describe("lane plugin", () => {
  it("makes a judged tap on the hit's lane", () => {
    const { chart } = placeHit(base(), LANE_PLUGIN, { at: { type: "beat", markerId: "b-2" }, lane: LANES[0]! });
    const song = loadSong(chart);
    expect(song.ok).toBe(true);
    expect(song.targets).toEqual([{ id: "tap1", time: 11, lane: LANES[0] }]);
  });

  it("makes a hold with a release target at its end when the hit has a length", () => {
    const { chart } = placeHit(base(), LANE_PLUGIN, { at: { type: "beat", markerId: "b-2" }, lane: LANES[3]!, length: { beats: 2 } });
    const song = loadSong(chart);
    expect(song.notes[0]!.kind).toBe("hold");
    expect(song.targets).toEqual([{ id: "hold1", time: 11, lane: LANES[3], release: 12 }]);
  });

  it("rejects a note outside the seven lanes", () => {
    const chart = createChart(rec, { cues: [{ id: "x", kind: "tap", at: { type: "time", time: 1 }, judged: true, lane: "l9" }] });
    const song = loadSong(chart);
    expect(song.ok).toBe(false);
    expect(song.errors.join(" ")).toMatch(/x/);
  });

  it("judges a press in the note's lane and ignores a press in another lane", () => {
    const { chart } = placeHit(base(), LANE_PLUGIN, { at: { type: "beat", markerId: "b-2" }, lane: LANES[1]! });
    const run = (code: string) => {
      const s = new JudgementSession(loadSong(chart).targets, NEUTRAL_CALIBRATION, undefined, { keyLanes: LANE_KEYS });
      s.record(code, 0, 11.01);
      s.advance(20);
      return s.judgements()[0]!.verdict;
    };
    expect(run("KeyD")).toBe("on-time");
    expect(run("KeyF")).toBe("miss");
  });
});

describe("recording notes", () => {
  it("quantises taps to quarter beats, ignoring onsets, and turns long presses into holds", () => {
    const { chart } = recordTaps(
      base(),
      LANE_PLUGIN,
      [
        { lane: LANES[0]!, time: 12.36, end: 12.4 },
        { lane: LANES[4]!, time: 10.51, end: 11.49 },
      ],
      LANE_RECORDING,
    );
    const song = loadSong(chart);
    expect(song.ok).toBe(true);
    const [hold, tap] = song.notes;
    expect(hold!.kind).toBe("hold");
    expect(hold!.start).toBeCloseTo(10.5, 9);
    expect(hold!.end).toBeCloseTo(11.5, 9);
    expect(tap!.kind).toBe("tap");
    expect(tap!.start).toBeCloseTo(12.375, 9);
  });
});
