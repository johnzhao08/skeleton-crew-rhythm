import { compileChart } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { recordTaps, TapRecorder } from "../src/index.ts";
import { chart, plugin } from "./helpers.ts";

describe("TapRecorder", () => {
  it("pairs each press with the next release on the same lane, in time order", () => {
    const r = new TapRecorder();
    r.press("b", 11);
    r.press("a", 10);
    r.release("a", 10.1);
    r.release("b", 12);
    expect(r.taps()).toEqual([
      { lane: "a", time: 10, end: 10.1 },
      { lane: "b", time: 11, end: 12 },
    ]);
  });

  it("ignores a repeated press while the lane is held and a release with no press", () => {
    const r = new TapRecorder();
    r.release("a", 9);
    r.press("a", 10);
    r.press("a", 10.2);
    r.release("a", 10.5);
    expect(r.taps()).toEqual([{ lane: "a", time: 10, end: 10.5 }]);
  });

  it("keeps a press that is still held as a tap with no end, and clears", () => {
    const r = new TapRecorder();
    r.press("a", 10);
    expect(r.taps()).toEqual([{ lane: "a", time: 10 }]);
    r.clear();
    expect(r.taps()).toEqual([]);
  });
});

describe("recordTaps", () => {
  it("snaps each short tap to a hit on its lane", () => {
    const { chart: c, ids } = recordTaps(chart(), plugin, [
      { lane: "a", time: 12.37, end: 12.45 },
      { lane: "b", time: 10.26 },
    ]);
    expect(ids).toEqual(["note1", "note2"]);
    const compiled = compileChart(c, { kinds: plugin.kinds });
    expect(compiled.ok).toBe(true);
    expect(compiled.byId.get("note1")!.start).toBeCloseTo(10.25, 9);
    expect(compiled.byId.get("note1")!.lane).toBe("b");
    expect(compiled.byId.get("note2")!.start).toBeCloseTo(12.384, 9);
  });

  it("turns a tap held at least minHold into a hold whose length is snapped to the beat subdivision", () => {
    // Pressed at 10.26 (snaps to 10.25), released at 11.27 (nearest quarter beat 11.25): 2 beats long.
    const { chart: c, ids } = recordTaps(chart(), plugin, [{ lane: "a", time: 10.26, end: 11.27 }], { minHold: 0.3 });
    const cue = c.cues.find((x) => x.id === ids[0])!;
    expect(cue.kind).toBe("long");
    expect(cue.length).toEqual({ beats: 2 });
    const compiled = compileChart(c, { kinds: plugin.kinds });
    expect(compiled.byId.get(ids[0]!)!.start).toBeCloseTo(10.25, 9);
    expect(compiled.byId.get(ids[0]!)!.end).toBeCloseTo(11.25, 9);
    expect(compiled.byId.get(ids[0]!)!.hold).toBe(true);
  });

  it("gives a hold outside the beat map a length in seconds", () => {
    const { chart: c, ids } = recordTaps(chart(), plugin, [{ lane: "a", time: 20, end: 21.5 }]);
    expect(c.cues.find((x) => x.id === ids[0])!.length).toEqual({ seconds: 1.5 });
  });

  it("drops a second tap on the same lane that snaps to the same moment", () => {
    const { ids } = recordTaps(chart(), plugin, [
      { lane: "a", time: 10.24 },
      { lane: "a", time: 10.27 },
      { lane: "b", time: 10.27 },
    ]);
    expect(ids).toEqual(["note1", "note2"]);
  });

  it("drops a tap whose snapped time is before earliest, even when the press itself was after it", () => {
    // 11.05 is after earliest (11.03) but snaps back to the onset at 11.02.
    const { ids } = recordTaps(chart(), plugin, [
      { lane: "a", time: 11.05 },
      { lane: "b", time: 11.5 },
    ], { onsetWindow: 0.05, earliest: 11.03 });
    expect(ids).toEqual(["note1"]);
  });
});
