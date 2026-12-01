import type { CueTimeline } from "@skeleton-crew/engine";

export interface BossPose {
  state: "idle" | "windup" | "strike";
  /** 0 to 1 through the windup or the strike; 0 when idle. */
  progress: number;
}

/** How long the strike pose lasts after a slam, seconds. */
export const STRIKE = 0.3;

/** The boss's pose at song time t, from the cues alone, so a seek or a late frame draws the right pose. */
export function bossPose(timeline: CueTimeline, t: number): BossPose {
  let strike: number | null = null;
  for (const cue of timeline.cues) {
    if (cue.start > t) break;
    if (cue.kind === "slam" && t - cue.start < STRIKE) strike = (t - cue.start) / STRIKE;
  }
  if (strike !== null) return { state: "strike", progress: strike };
  const windup = timeline.activeAt(t, (c) => c.kind === "warning")[0];
  if (windup) return { state: "windup", progress: windup.progress };
  return { state: "idle", progress: 0 };
}
