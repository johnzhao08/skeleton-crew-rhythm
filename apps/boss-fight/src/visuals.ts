import type { BeatGrid, CompiledCue, CueTimeline } from "@skeleton-crew/engine";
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

export interface Attack {
  /** The slam's cue id. */
  id: string;
  direction: Direction | null;
  state: "windup" | "strike";
  /** 0 to 1 through the windup or the strike. */
  progress: number;
}

/**
 * Every attack on screen at song time t: slams winding up (their warning is active)
 * and slams that struck within the last STRIKE seconds, in slam order. Several can overlap.
 */
export function attacksAt(timeline: CueTimeline, t: number): Attack[] {
  const out: Attack[] = [];
  const warnings = timeline.activeAt(t, (c) => c.kind === "warning");
  for (const cue of timeline.cues) {
    if (cue.kind !== "slam") continue;
    if (cue.start > t) {
      const w = warnings.find((a) => Math.abs(a.cue.end - cue.start) < 1e-9);
      if (w) out.push({ id: cue.id, direction: slamDirection(cue), state: "windup", progress: w.progress });
    } else if (t - cue.start < STRIKE) {
      out.push({ id: cue.id, direction: slamDirection(cue), state: "strike", progress: (t - cue.start) / STRIKE });
    }
  }
  return out;
}

/** 1 on each beat of the beat map, decaying quickly to 0 before the next. 0 with no beat map. */
export function beatPulse(grid: Pick<BeatGrid, "beatAt"> | null, t: number): number {
  if (!grid) return 0;
  const phase = grid.beatAt(t) - Math.floor(grid.beatAt(t) + 1e-9);
  return Math.exp(-Math.max(0, phase) * 8);
}
