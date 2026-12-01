import { CueTimeline, type CompiledCue } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { notesAt } from "../src/visuals.ts";

const cue = (id: string, start: number, end = start, lane = "l1"): CompiledCue => ({
  id, kind: end > start ? "hold" : "tap", track: "main", start, end, instant: end === start, judged: true, beat: NaN, data: {}, lane,
  ...(end > start ? { hold: true } : {}),
});

describe("notesAt", () => {
  const timeline = new CueTimeline([cue("a", 10), cue("h", 11, 12, "l4")]);

  it("brings a note from the top (0) to the judge line (1) over the approach time", () => {
    expect(notesAt(timeline, 7, 2)).toEqual([]);
    expect(notesAt(timeline, 8, 2)[0]).toMatchObject({ id: "a", lane: "l1", head: 0 });
    expect(notesAt(timeline, 9, 2)[0]).toMatchObject({ id: "a", head: 0.5 });
    expect(notesAt(timeline, 10, 2)[0]).toMatchObject({ id: "a", head: 1 });
  });

  it("drops a tap shortly after it passes the judge line", () => {
    expect(notesAt(timeline, 10.1, 2).map((n) => n.id)).toContain("a");
    expect(notesAt(timeline, 10.3, 2).map((n) => n.id)).not.toContain("a");
  });

  it("gives a hold a tail, pinning its head to the judge line while it is held", () => {
    const at = (t: number) => notesAt(timeline, t, 2).find((n) => n.id === "h")!;
    expect(at(10)).toMatchObject({ head: 0.5, tail: 0 });
    expect(at(11.5)).toMatchObject({ head: 1, tail: 0.75 });
    expect(notesAt(timeline, 12.3, 2).map((n) => n.id)).not.toContain("h");
  });

  it("depends only on song time, so a seek draws the same notes", () => {
    const fresh = new CueTimeline([cue("a", 10), cue("h", 11, 12, "l4")]);
    expect(notesAt(fresh, 11.5, 2)).toEqual(notesAt(timeline, 11.5, 2));
  });
});
