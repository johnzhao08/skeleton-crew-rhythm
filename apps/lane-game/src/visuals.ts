import type { CueTimeline } from "@skeleton-crew/engine";

export interface NoteView {
  id: string;
  lane: string;
  /** 0 at the top of the lane, 1 on the judge line. */
  head: number;
  /** Where a hold's end is, on the same scale; equals head for a tap. */
  tail: number;
  hold: boolean;
}

/** How long a note stays on screen after it passes the judge line, seconds. */
const LINGER = 0.2;

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/**
 * The notes on screen at song time t, each `ahead` seconds from appearing to reaching
 * the judge line. Built from the cues alone, so a seek or a late frame draws the right notes.
 */
export function notesAt(timeline: CueTimeline, t: number, ahead: number): NoteView[] {
  const out: NoteView[] = [];
  for (const c of timeline.cues) {
    if (c.start - t > ahead) break;
    if (t > c.end + LINGER || !c.lane) continue;
    const head = clamp(1 - (c.start - t) / ahead);
    out.push({ id: c.id, lane: c.lane, head, tail: c.instant ? head : clamp(1 - (c.end - t) / ahead), hold: !c.instant });
  }
  return out;
}
