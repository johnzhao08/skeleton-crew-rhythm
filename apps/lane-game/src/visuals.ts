import type { BeatGrid, CueTimeline } from "@skeleton-crew/engine";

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

// ---------- HUD helpers ----------
// Every helper takes visual song time, so the HUD is a pure function of the song clock.

export type Grade = "perfect" | "great" | "good" | "bad" | "miss";

/** A scale "punch": `peak` at age 0, easing out (monotonically decreasing) to exactly 1 at `settle`; 1 for age < 0 or >= settle. */
export function punch(age: number, peak = 1.35, settle = 0.12): number {
  if (!(age >= 0) || age >= settle) return 1;
  // Cubic ease-out with a 2% floor, so it is still above 1 one float step before `settle`.
  const rest = 1 - age / settle;
  return 1 + (peak - 1) * (0.02 + 0.98 * rest * rest * rest);
}

/** How long a key beam takes to fade after release, seconds. */
const BEAM_FADE = 0.18;

/** Key beam strength for one lane: 1 while held, fading over 0.18 s after release, 0 if never pressed. */
export function beamAlpha(lane: { downAt: number | null; upAt: number | null }, t: number): number {
  if (lane.downAt === null) return 0;
  if (lane.upAt === null || lane.upAt < lane.downAt) return 1;
  return clamp(1 - (t - lane.upAt) / BEAM_FADE);
}

const BURST_LIFE = 0.32;

/** Hit bursts still alive at t, oldest first. Misses never make a burst; hits after t are ignored. */
export function burstsAt(hits: readonly { lane: string; at: number; grade: Grade }[], t: number): { lane: string; grade: Grade; progress: number }[] {
  return hits
    .filter((h) => h.grade !== "miss" && h.at <= t && t - h.at < BURST_LIFE)
    .sort((a, b) => a.at - b.at)
    .map((h) => ({ lane: h.lane, grade: h.grade, progress: (t - h.at) / BURST_LIFE }));
}

/** The judgement pop for the latest grade: pops 1.4 to 1 in 0.1 s, holds, fades from 0.35 s to 0.6 s, with FAST/SLOW outside the PERFECT window. */
export function judgementPop(
  flash: { grade: Grade; at: number; errorMs: number } | null,
  t: number,
  windowMs = 25,
): { grade: Grade; scale: number; alpha: number; timing: "FAST" | "SLOW" | null } | null {
  if (!flash) return null;
  const age = t - flash.at;
  if (age < 0 || age >= 0.6) return null;
  const alpha = age <= 0.35 ? 1 : Math.max(0, 1 - (age - 0.35) / 0.25);
  const e = flash.errorMs;
  const timing = flash.grade === "miss" || !Number.isFinite(e) ? null : e < -windowMs ? "FAST" : e > windowMs ? "SLOW" : null;
  return { grade: flash.grade, scale: punch(age, 1.4, 0.1), alpha, timing };
}

/** Combo display: hidden below 2, punched on each increment, a milestone for 0.4 s at each multiple of 50. */
export function comboView(combo: number, at: number, t: number): { combo: number; scale: number; milestone: boolean } | null {
  if (combo < 2) return null;
  const age = t - at;
  return { combo, scale: punch(age, 1.25, 0.1), milestone: combo % 50 === 0 && age >= 0 && age < 0.4 };
}

const ROLL = 0.25;

/** The rolling score readout: eases from `from` to `to` over 0.25 s after `at`, as whole points. */
export function rollingScore(from: number, to: number, at: number, t: number): number {
  if (t < at) return from;
  const p = (t - at) / ROLL;
  if (p >= 1) return to;
  const eased = 1 - (1 - p) * (1 - p) * (1 - p);
  return Math.min(to, Math.floor(from + (to - from) * eased));
}

/** Zero-padded 7-digit score text; larger scores print in full. */
export function scoreDigits(points: number): string {
  return String(Math.max(0, Math.floor(points))).padStart(7, "0");
}

/** Hit-error ticks: the latest 24 non-miss hits at or before t, newest last, placed at errorMs / limitMs and fading over 4 s. */
export function errorTicks(hits: readonly { at: number; errorMs: number }[], t: number, limitMs = 150): { x: number; alpha: number }[] {
  return hits
    .filter((h) => Number.isFinite(h.errorMs) && h.at <= t && t - h.at < 4)
    .sort((a, b) => a.at - b.at)
    .slice(-24)
    .map((h) => ({ x: Math.max(-1, Math.min(1, h.errorMs / limitMs)), alpha: clamp(1 - (t - h.at) / 4) }));
}

/** The countdown: 3, 2, 1 on the three beats before the beat nearest `go` (one second apart without a grid), then GO at `go` for 0.6 s. */
export function countdownAt(grid: Pick<BeatGrid, "beatAt" | "timeAt"> | null, go: number, t: number): { label: string; age: number } | null {
  let times: number[];
  if (grid) {
    const b = Math.round(grid.beatAt(go));
    times = [grid.timeAt(b - 3), grid.timeAt(b - 2), grid.timeAt(b - 1), go];
  } else times = [go - 3, go - 2, go - 1, go];
  const labels = ["3", "2", "1", "GO"];
  for (let i = times.length - 1; i >= 0; i--) {
    if (times[i]! > t) continue;
    const age = t - times[i]!;
    const life = i === times.length - 1 ? 0.6 : times[i + 1]! - times[i]!;
    return age < life ? { label: labels[i]!, age } : null;
  }
  return null;
}

/** Song progress 0..1 between start and end, clamped. */
export function songProgress(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp((t - start) / (end - start));
}

/** Accuracy as a percentage with two decimals. */
export function accuracyText(share: number): string {
  return `${(Math.round(share * 10000) / 100).toFixed(2)}%`;
}
