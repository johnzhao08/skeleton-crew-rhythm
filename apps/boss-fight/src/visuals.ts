import type { BeatGrid, CompiledCue, CueTimeline } from "@skeleton-crew/engine";
import type { Score } from "@skeleton-crew/game";
import { DIRECTIONS, type Direction } from "./game.ts";

/** The side a slam comes from, or null for a slam any key parries. */
export function slamDirection(cue: CompiledCue): Direction | null {
  return DIRECTIONS.includes(cue.lane as Direction) ? (cue.lane as Direction) : null;
}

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

/**
 * Length of the end-of-fight animation (the boss's death or the player shattering), ms.
 * It plays after the song has stopped, so it runs on the wall clock; nothing is judged during it.
 */
export const OUTRO_MS = 1400;

/** 0 to 1 through the outro that started at `startMs`, clamped. */
export function outroProgress(startMs: number, nowMs: number): number {
  return Math.max(0, Math.min(1, (nowMs - startMs) / OUTRO_MS));
}

export interface Shard {
  /** Offset of the piece's centre from the block's centre, in block widths (-0.5 to 0.5). */
  x: number;
  y: number;
  /** Outward velocity in block widths per unit of outro progress, and spin in turns. */
  vx: number;
  vy: number;
  spin: number;
}

/** A block cut into a 4 by 4 grid of pieces, each thrown outward with a fixed jitter, the same on every call. */
export function shards(seed: number): Shard[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: Shard[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x = (c + 0.5) / 4 - 0.5;
      const y = (r + 0.5) / 4 - 0.5;
      const angle = Math.atan2(y, x) + (rand() - 0.5) * 0.9;
      const speed = 2.5 + rand() * 3.5;
      out.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, spin: (rand() - 0.5) * 3 });
    }
  }
  return out;
}

/** Damage the boss has taken so far. */
export function damageTaken(score: Score): number {
  return score.foe ? score.foe.max - score.foe.hp : 0;
}

/** Letter grades by share of the most damage the boss could take, highest first. Any win earns at least C+. */
const GRADES: readonly [letter: string, share: number][] = [
  ["S", 0.95], ["A+", 0.9], ["A", 0.85], ["A-", 0.8], ["B+", 0.75], ["B", 0.7], ["B-", 0.65], ["C+", 0],
];

/** The letter for a won fight, or null if the player fell or the fight is not over. */
export function fightGrade(score: Score): string | null {
  if (score.outcome !== "won" || !score.foe) return null;
  const share = damageTaken(score) / Math.max(1, score.foe.max);
  return GRADES.find(([, min]) => share >= min)![0];
}
