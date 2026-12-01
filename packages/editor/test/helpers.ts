import { createChart, CueKindRegistry, type Chart, type Marker } from "@skeleton-crew/engine";
import type { EditorPlugin } from "../src/index.ts";

export const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
export const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });

/** 120 BPM: a beat every 0.5 s from 10 s to 14 s (b-0 … b-8), and onsets at 11.02 s and 12.384 s. */
export function chart(): Chart {
  const beats = Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5));
  return createChart(
    { name: "song.wav", sha256: "ab", byteLength: 1, duration: 30 },
    { beats, onsets: [onset("o-1", 11.02), onset("o-snare", 12.384)], cues: [] },
  );
}

/**
 * A small app plugin: a hit is a judged "note" on its lane, or a judged "long" hold when it has a length.
 * Hits on the "warned" lane also get an unjudged "warn" cue that starts one beat earlier and ends on the note.
 */
export const plugin: EditorPlugin = {
  kinds: new CueKindRegistry()
    .register("note", { instant: true, judged: true })
    .register("long", { requiresLength: true, judged: true })
    .register("warn", { requiresLength: true, judged: false }),
  place(hit, id) {
    const noteId = id(hit.length ? "long" : "note");
    const note = {
      id: noteId,
      kind: hit.length ? "long" : "note",
      at: hit.at,
      ...(hit.offsetBeats ? { offsetBeats: hit.offsetBeats } : {}),
      judged: true,
      lane: hit.lane,
      ...(hit.length ? { length: hit.length, hold: true } : {}),
    };
    if (hit.lane !== "warned") return [note];
    const to = { type: "cue" as const, cueId: noteId };
    return [note, { id: id("warn"), kind: "warn", at: to, offsetBeats: -1, length: { until: to } }];
  },
};
