import type { CompiledCue, CueTimeline } from "@skeleton-crew/engine";
import { slamDirection, type Direction } from "./encounter.ts";

export interface BossPose {
  state: "idle" | "windup" | "strike";
  /** 0 to 1 through the windup or the strike; 0 when idle. */
  progress: number;
  /** Where the attack comes from; null when idle or for a slam outside the four directions. */
  direction: Direction | null;
}

/** How long the strike pose lasts after a slam, seconds. */
export const STRIKE = 0.3;

/** The boss's pose at song time t, from the cues alone, so a seek or a late frame draws the right pose. */
export function bossPose(timeline: CueTimeline, t: number): BossPose {
  let strike: CompiledCue | null = null;
  for (const cue of timeline.cues) {
    if (cue.start > t) break;
    if (cue.kind === "slam" && t - cue.start < STRIKE) strike = cue;
  }
  if (strike) return { state: "strike", progress: (t - strike.start) / STRIKE, direction: slamDirection(strike) };
  const windup = timeline.activeAt(t, (c) => c.kind === "warning")[0];
  if (windup) {
    // A windup ends on its slam; the slam carries the direction.
    const slam = timeline.cues.find((c) => c.kind === "slam" && Math.abs(c.start - windup.cue.end) < 1e-9);
    return { state: "windup", progress: windup.progress, direction: slam ? slamDirection(slam) : null };
  }
  return { state: "idle", progress: 0, direction: null };
}
