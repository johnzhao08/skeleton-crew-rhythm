import type { CueTimeline } from "@skeleton-crew/engine";

export interface Lighting {
  /** Lamp brightness, 0 to 1. */
  level: number;
  /** Progress of an active warning, 0 to 1, or null when none is active. */
  warning: number | null;
  /** White burst after a slam or flash, 1 at the cue and 0 after BURST seconds. */
  burst: number;
}

const BURST = 0.25;

/**
 * Lighting state at song time t. It depends only on the timeline and t, so
 * seeking into a fade shows the fade's level at that point straight away.
 */
export function lightingAt(timeline: CueTimeline, t: number): Lighting {
  let level = 0;
  const fade = timeline.latest(t, "fade");
  if (fade) {
    const from = Number(fade.data.from ?? 0);
    const to = Number(fade.data.to ?? 1);
    const p = fade.instant ? 1 : Math.min(1, (t - fade.start) / (fade.end - fade.start));
    level = from + (to - from) * p;
  }
  let warning: number | null = null;
  for (const a of timeline.activeAt(t)) if (a.cue.kind === "warning") warning = a.progress;
  let burst = 0;
  for (const cue of timeline.cues) {
    if (cue.start > t) break;
    if (cue.kind !== "slam" && cue.kind !== "flash") continue;
    const dt = t - cue.start;
    if (dt < BURST) burst = Math.max(burst, 1 - dt / BURST);
  }
  return { level, warning, burst };
}
