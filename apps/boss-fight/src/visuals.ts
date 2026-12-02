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
  /** Song time of the slam, seconds. */
  at: number;
  /** Song time its warning starts, seconds; the slam time if it has none. */
  from: number;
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
      if (w) out.push({ id: cue.id, direction: slamDirection(cue), state: "windup", progress: w.progress, at: cue.start, from: w.cue.start });
    } else if (t - cue.start < STRIKE) {
      const w = timeline.cues.find((c) => c.kind === "warning" && Math.abs(c.end - cue.start) < 1e-9);
      out.push({ id: cue.id, direction: slamDirection(cue), state: "strike", progress: (t - cue.start) / STRIKE, at: cue.start, from: w ? w.start : cue.start });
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

/** How long the boss takes to glide from where the fight froze to its rest spot on a defeat, seconds. */
export const REST_MOVE = 1.1;

/**
 * Where the boss settles after you fall: the empty right half beside the end card on a wide screen,
 * or centred above the card on a narrow one, where the card fills the bottom. Canvas pixels.
 */
export function restSpot(w: number, h: number, wide: boolean): { x: number; y: number } {
  return wide ? { x: w * 0.74, y: h * 0.44 } : { x: w / 2, y: h * 0.22 };
}

/** 0 to 1: how far the boss has glided to its rest spot, `since` wall-clock seconds into a defeat. */
export function restAmount(since: number): number {
  const x = Math.max(0, Math.min(1, since / REST_MOVE));
  return x * x * (3 - 2 * x);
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

// ---------- HUD motion ----------
// Every function below takes visual song time (seconds) and events stamped with it,
// so a late frame or a seek draws exactly what an on-time frame would.

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;

/** A scale "punch": `peak` at age 0, easing out (monotonically decreasing) to exactly 1 at `settle` seconds; 1 for age < 0 or age >= settle. */
export function punch(age: number, peak = 1.45, settle = 0.16): number {
  if (!(age >= 0) || age >= settle) return 1;
  return 1 + (peak - 1) * (1 - age / settle) ** 3;
}

/**
 * Opacity that holds at 1 for `hold` seconds after an event, then eases down to `floor` over `fade` seconds and stays there.
 * age < 0 (no event yet, or event in the future) returns `floor`. Monotonically non-increasing for age >= 0.
 */
export function fadeAfter(age: number, hold: number, fade: number, floor: number): number {
  if (!(age >= 0)) return floor;
  if (age <= hold) return 1;
  const q = fade > 0 ? clamp01((age - hold) / fade) : 1;
  // Smoothstep: leaves 1 gently and lands on the floor gently, so the fade reads as slow.
  return 1 - (1 - floor) * q * q * (3 - 2 * q);
}

export interface Hit {
  /** Visual song time the hit landed, seconds. */
  at: number;
  amount: number;
}

/** The latest hit at or before t, or null. */
function latestHit<T extends { at: number }>(hits: readonly T[], t: number): T | null {
  let latest: T | null = null;
  for (const h of hits) if (h.at <= t && (!latest || h.at >= latest.at)) latest = h;
  return latest;
}

/** The running damage counter beside the boss at time t: its total, punch scale, opacity and bone-to-orange flash. */
export function damageCounter(hits: readonly Hit[], t: number): { value: number; scale: number; alpha: number; flash: number } {
  let value = 0;
  for (const h of hits) if (h.at <= t) value += h.amount;
  const latest = latestHit(hits, t);
  if (!latest) return { value, scale: 1, alpha: 0.35, flash: 0 };
  const age = t - latest.at;
  return { value, scale: punch(age), alpha: fadeAfter(age, 0.6, 2.4, 0.35), flash: Math.max(0, Math.min(1, 1 - age / 0.25)) };
}

/** Floating "+N" chips for hits at or before t that are younger than `life` seconds, oldest first. */
export function damageChips(hits: readonly Hit[], t: number, life = 1.4): { amount: number; age: number; rise: number; alpha: number; scale: number }[] {
  return hits
    .filter((h) => h.at <= t && t - h.at < life)
    .sort((a, b) => a.at - b.at)
    .map((h) => {
      const age = t - h.at;
      const x = age / life;
      return { amount: h.amount, age, rise: easeOutCubic(x), alpha: 1 - x ** 2, scale: punch(age, 1.6, 0.12) };
    });
}

/** How long the damage ghost holds before draining, and when it meets the new health, seconds. */
const GHOST_HOLD = 0.35;
const GHOST_END = 0.9;

/**
 * The player's health with a damage ghost. `events` are hits on the player, each { at, hp } with hp the health after it, in any order.
 * The ghost holds at the health before the latest hit for 0.35 s, then drains to hp by 0.9 s. ghost >= hp always.
 */
export function healthGhost(max: number, events: readonly { at: number; hp: number }[], t: number): { hp: number; ghost: number } {
  const past = events.filter((e) => e.at <= t).sort((a, b) => a.at - b.at);
  const latest = past.at(-1);
  if (!latest) return { hp: max, ghost: max };
  const hp = latest.hp;
  const before = past.length > 1 ? past[past.length - 2]!.hp : max;
  const age = t - latest.at;
  if (age >= GHOST_END) return { hp, ghost: hp };
  if (age < GHOST_HOLD) return { hp, ghost: Math.max(hp, before) };
  const q = (age - GHOST_HOLD) / (GHOST_END - GHOST_HOLD);
  return { hp, ghost: Math.max(hp, before + (hp - before) * easeOutCubic(q)) };
}

export const COUNTDOWN_LABELS = ["3", "2", "1", "FIGHT"] as const;
/** How long FIGHT stays up, seconds. */
export const FIGHT_HOLD = 0.7;

/**
 * The song times of the countdown's 3, 2, 1 and FIGHT: the three whole beats before the beat
 * nearest `go`, then `go` itself; one second apart ending at `go` without a beat map.
 */
export function countdownTimes(grid: Pick<BeatGrid, "beatAt" | "timeAt"> | null, go: number): number[] {
  if (!grid) return [go - 3, go - 2, go - 1, go];
  const beat = Math.round(grid.beatAt(go));
  return [grid.timeAt(beat - 3), grid.timeAt(beat - 2), grid.timeAt(beat - 1), go];
}

/**
 * The countdown label showing at t and its age, or null before the 3 and once the last label
 * (FIGHT, or `last` such as START) has shown for 0.7 s.
 */
export function countdownAt(grid: Pick<BeatGrid, "beatAt" | "timeAt"> | null, go: number, t: number, last = "FIGHT"): { label: string; age: number } | null {
  const times = countdownTimes(grid, go);
  for (let i = times.length - 1; i >= 0; i--) {
    if (times[i]! > t) continue;
    const age = t - times[i]!;
    const span = i === times.length - 1 ? FIGHT_HOLD : times[i + 1]! - times[i]!;
    return age < span ? { label: i === times.length - 1 ? last : COUNTDOWN_LABELS[i]!, age } : null;
  }
  return null;
}

/**
 * The earliest song time a slam can land so its windup, `windupBeats` earlier, still starts at
 * or after 0 s, with 1 ms to spare for rounding. 0 with no beat grid or no windup.
 */
export function earliestSlam(grid: Pick<BeatGrid, "beatAt" | "timeAt"> | null, windupBeats: number): number {
  if (!grid || !windupBeats) return 0;
  return grid.timeAt(grid.beatAt(0) + windupBeats) + 0.001;
}

/** Song progress from 0 to 1 between `start` and `end`, clamped. */
export function songProgress(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

/**
 * Where the damage counter's layout starts, in device pixels. The Stop fight and Setup buttons
 * are HTML fixed 64 CSS px down and about 35 tall, so the counter starts clear of them.
 */
export function damageTop(s: number, dpr: number): number {
  return Math.max(34 * s, 116 * dpr);
}

// ---------- Boss movement ----------
// The boss stands at the far end of the lane its next slam comes down. Like everything else
// it is a function of song time and the cues, so a seek or a late frame puts it in the same place.

/** The longest a hop between sides takes, seconds. A hop is shorter when the next slam is closer. */
export const HOP = 0.34;

export interface BossMove {
  /** Song time the boss leaves, seconds. */
  at: number;
  /** How long the hop takes; it lands at `at + dur`, before the slam it moved for. */
  dur: number;
  from: Direction;
  to: Direction;
}

/**
 * Every hop the boss makes in a fight, in order. The boss starts at the top. For each slam from a
 * new side it leaves when that slam's warning starts, but never before the slam before it has struck.
 */
export function bossMoves(timeline: CueTimeline): BossMove[] {
  const slams = timeline.cues.filter((c) => c.kind === "slam");
  const warnings = timeline.cues.filter((c) => c.kind === "warning");
  const out: BossMove[] = [];
  let side: Direction = "up";
  let prev = -Infinity;
  for (const slam of slams) {
    const dir = slamDirection(slam);
    if (dir && dir !== side) {
      const warn = warnings.find((w) => Math.abs(w.end - slam.start) < 1e-9);
      const at = Math.max(prev, warn ? warn.start : slam.start - HOP);
      const dur = Math.min(HOP, (slam.start - at) * 0.85);
      // Two slams at once from different sides: the boss throws both from where it stands.
      if (dur > 0.06) {
        out.push({ at, dur, from: side, to: dir });
        side = dir;
      }
    }
    prev = Math.max(prev, slam.start);
  }
  return out;
}

export interface BossPlace {
  from: Direction;
  to: Direction;
  /** 0 to 1 through the hop, linear in time; 1 when resting. */
  k: number;
  /** Song time of the last landing, or null before the first hop. */
  landedAt: number | null;
}

/** Where the boss is at song time t, given its moves. */
export function bossPlace(moves: readonly BossMove[], t: number): BossPlace {
  let last: BossMove | null = null;
  for (const m of moves) {
    if (m.at > t) break;
    last = m;
  }
  if (!last) return { from: "up", to: "up", k: 1, landedAt: null };
  const end = last.at + last.dur;
  if (t < end) {
    const before = moves[moves.indexOf(last) - 1];
    return { from: last.from, to: last.to, k: (t - last.at) / last.dur, landedAt: before ? before.at + before.dur : null };
  }
  return { from: last.from, to: last.to, k: 1, landedAt: end };
}

/**
 * A bouncy ease: 0 at 0, reaching 1 about a third of the way, swinging about 18% past it,
 * and back to exactly 1 from x = 1 on. A damped cosine, scaled by (1 - x) so it lands without a jump.
 */
export function spring(x: number): number {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  return 1 - Math.cos(1.6 * Math.PI * x) * Math.exp(-1.2 * x) * (1 - x);
}

/** How long a wave of edge blocks lasts after a landing, seconds. */
export const WAVE_LIFE = 0.9;
/** How long the wave takes to run from the boss to the far end of the edge, seconds. */
const WAVE_SPREAD = 0.35;
/** How long each block lives once it starts, seconds. */
const BLOCK_LIFE = WAVE_LIFE - WAVE_SPREAD;

/**
 * How far each of `n` blocks along a screen edge sticks out, `age` seconds after a landing, as a
 * share of its full length (above 1 on the bounce). Blocks start next to `origin` (0 to 1 along
 * the edge, where the boss is) and the wave runs outward both ways.
 */
export function edgeWave(age: number, n: number, origin: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const local = age - Math.abs(u - origin) * WAVE_SPREAD;
    const x = local / BLOCK_LIFE;
    if (!(x > 0) || x >= 1) {
      out.push(0);
      continue;
    }
    // Spring out over the first 40%, hold, then drop away over the last half.
    const fall = Math.max(0, (x - 0.5) / 0.5);
    out.push(spring(x / 0.4) * (1 - fall * fall * (3 - 2 * fall)));
  }
  return out;
}

/**
 * The edge waves alive at song time t: one for each attack the boss throws, starting as that
 * attack leaves it (see launchAt, and `split` as there), on its side. Two attacks from one side send two waves.
 * An attack from a side the boss is not on comes in from the screen edge and sends none.
 */
export function wavesAt(timeline: CueTimeline, moves: readonly BossMove[], t: number, split = false): { side: Direction; age: number }[] {
  const out: { side: Direction; age: number }[] = [];
  for (const slam of timeline.cues) {
    if (slam.kind !== "slam") continue;
    const side = slamDirection(slam);
    // A wave starts before its slam, so it is over by WAVE_LIFE after it; skip slams far from t.
    if (!side || slam.start + WAVE_LIFE < t || slam.start > t + 10) continue;
    if (throwerAt(moves, slam.start).side !== side) continue;
    const warn = timeline.cues.find((c) => c.kind === "warning" && Math.abs(c.end - slam.start) < 1e-9);
    const age = t - launchAt(moves, { direction: side, at: slam.start, from: warn ? warn.start : slam.start }, split);
    if (age >= 0 && age < WAVE_LIFE) out.push({ side, age });
  }
  return out;
}

/**
 * When an attack leaves the boss: its warning start, or the moment the boss lands on the
 * attack's side if it gets there later. Always before the slam, since every hop lands before it.
 * With `split`, an attack the boss would reach too late leaves from its split piece instead (see splitFor).
 */
export function launchAt(moves: readonly BossMove[], attack: Pick<Attack, "direction" | "at" | "from">, split = false): number {
  const piece = split ? splitFor(moves, attack) : null;
  if (piece) return piece.landAt;
  const thrower = throwerAt(moves, attack.at);
  if (!attack.direction || thrower.side !== attack.direction || thrower.landedAt === null) return attack.from;
  return Math.max(attack.from, thrower.landedAt);
}

/**
 * The side the boss throws a slam at song time `at` from, and when it landed there (null if it
 * has stood there since the start). A hop that leaves at the very instant of the slam does not
 * count: the boss strikes first, then goes.
 */
export function throwerAt(moves: readonly BossMove[], at: number): { side: Direction; landedAt: number | null } {
  let last: BossMove | null = null;
  for (const m of moves) {
    if (m.at >= at) break;
    last = m;
  }
  return last ? { side: last.to, landedAt: last.at + last.dur } : { side: "up", landedAt: null };
}

// ---------- Boss splits ----------
// In dense sections the boss cannot hop to a side in time to give a fair warning. Then a piece
// breaks off it as the warning starts, springs to that side and throws the attack, and the boss
// takes the piece back when it lands there itself. Like the hops, splits come from the cues alone.

/** The least share of its windup an attack's fill gets to travel to the player. Below this the boss splits. */
export const FAIR_SHARE = 0.6;
/** The share of the windup a piece takes to fly to its side; at most SPLIT_HOP seconds. */
const SPLIT_SHARE = 0.25;
/** The longest a piece takes to fly to its side, seconds. */
export const SPLIT_HOP = 0.25;
/** How long a piece takes to melt back into the boss, seconds. */
export const MERGE = 0.15;

export interface Split {
  side: Direction;
  /** Song time the piece leaves the boss: the attack's warning start. */
  leaveAt: number;
  /** Song time it lands on its side and the attack leaves it. */
  landAt: number;
  /** Song time the boss lands on that side and takes the piece back, before the slam. */
  mergeAt: number;
  /** Song time of the slam it throws. */
  slamAt: number;
}

/**
 * The piece that throws an attack, or null when the boss throws it. The boss splits when it will
 * stand on the attack's side for the slam but lands there too late to leave FAIR_SHARE of the windup.
 * An attack from a side the boss never reaches (two at once) comes from the screen edge, unsplit.
 */
export function splitFor(moves: readonly BossMove[], attack: Pick<Attack, "direction" | "at" | "from">): Split | null {
  const windup = attack.at - attack.from;
  if (!attack.direction || !(windup > 0)) return null;
  const thrower = throwerAt(moves, attack.at);
  if (thrower.side !== attack.direction || thrower.landedAt === null) return null;
  if (attack.at - Math.max(attack.from, thrower.landedAt) >= FAIR_SHARE * windup) return null;
  const landAt = attack.from + Math.min(SPLIT_HOP, SPLIT_SHARE * windup);
  return { side: attack.direction, leaveAt: attack.from, landAt, mergeAt: thrower.landedAt, slamAt: attack.at };
}

/** Every split in a fight, in slam order. */
export function bossSplits(timeline: CueTimeline, moves: readonly BossMove[]): Split[] {
  const out: Split[] = [];
  for (const slam of timeline.cues) {
    if (slam.kind !== "slam") continue;
    const warn = timeline.cues.find((c) => c.kind === "warning" && Math.abs(c.end - slam.start) < 1e-9);
    const split = splitFor(moves, { direction: slamDirection(slam), at: slam.start, from: warn ? warn.start : slam.start });
    if (split) out.push(split);
  }
  return out;
}

export interface Piece {
  side: Direction;
  /** Flying out to its side, waiting there, or melting back into the boss. */
  state: "fly" | "rest" | "merge";
  /** 0 to 1 through the flight or the merge; 0 at rest. */
  k: number;
  /** Song time it left the boss, so the renderer can find where the boss was. */
  leaveAt: number;
}

/** The pieces on screen at song time t, in slam order. */
export function piecesAt(splits: readonly Split[], t: number): Piece[] {
  const out: Piece[] = [];
  for (const s of splits) {
    if (t < s.leaveAt || t >= s.mergeAt + MERGE) continue;
    if (t < s.landAt) out.push({ side: s.side, state: "fly", k: (t - s.leaveAt) / (s.landAt - s.leaveAt), leaveAt: s.leaveAt });
    else if (t < s.mergeAt) out.push({ side: s.side, state: "rest", k: 0, leaveAt: s.leaveAt });
    else out.push({ side: s.side, state: "merge", k: (t - s.mergeAt) / MERGE, leaveAt: s.leaveAt });
  }
  return out;
}

// ---------- Maestro motion ----------
// The Phantom Maestro floats about when it has nothing to throw, and its waves and attacks are
// curves. Like the rest, all of it is a function of song time and the cues.

/** The least quiet time between attacks, seconds, for the boss to float. Shorter gaps it waits out in place. */
export const IDLE_GAP = 2;
/** How long the float takes to rise at the start of a quiet gap and to settle at its end, seconds. */
const FLOAT_RAMP = 0.5;

const smoothstep = (x: number) => {
  const q = clamp01(x);
  return q * q * (3 - 2 * q);
};

/** The spans where an attack is winding up or striking, from each warning start to STRIKE after its slam, merged where they touch. */
function busySpans(timeline: CueTimeline): [number, number][] {
  const spans: [number, number][] = [];
  for (const slam of timeline.cues) {
    if (slam.kind !== "slam") continue;
    const warn = timeline.cues.find((c) => c.kind === "warning" && Math.abs(c.end - slam.start) < 1e-9);
    spans.push([warn ? warn.start : slam.start, slam.start + STRIKE]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const s of spans) {
    const last = out.at(-1);
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/** Busy spans are a function of the cues alone, so work them out once per timeline. */
const BUSY = new WeakMap<CueTimeline, [number, number][]>();

/** The slow drift the float follows: two sines on each axis, so it never quite repeats. Each axis stays in [-1, 1]. */
function drift(t: number): { x: number; y: number } {
  return {
    x: 0.6 * Math.sin(t * 0.9) + 0.4 * Math.sin(t * 0.37 + 1),
    y: 0.55 * Math.sin(t * 1.3 + 0.4) + 0.45 * Math.sin(t * 0.5 + 2.1),
  };
}

/**
 * How far the boss floats from its station at song time t. `amount` is 0 while an attack winds up
 * or strikes and through any quiet gap of IDLE_GAP seconds or less; in a longer gap it rises to 1
 * over FLOAT_RAMP seconds and settles back to 0 by the next warning. x and y (each in [-1, 1]) are
 * the drift scaled by `amount`, so exactly 0 when it is. With no timeline (the menu) it always floats.
 */
export function idleFloat(timeline: CueTimeline | null, t: number): { amount: number; x: number; y: number } {
  let amount = 1;
  if (timeline) {
    let spans = BUSY.get(timeline);
    if (!spans) BUSY.set(timeline, (spans = busySpans(timeline)));
    // The quiet gap around t: from the end of the last busy span before it to the start of the next.
    let from = -Infinity;
    let to = Infinity;
    for (const [a, b] of spans) {
      if (a > t) {
        to = a;
        break;
      }
      from = b;
      if (t <= b) return { amount: 0, x: 0, y: 0 };
    }
    if (!(to - from > IDLE_GAP)) return { amount: 0, x: 0, y: 0 };
    amount = Math.min(smoothstep((t - from) / FLOAT_RAMP), smoothstep((to - t) / FLOAT_RAMP));
    if (amount < 1e-9) return { amount: 0, x: 0, y: 0 };
  }
  const d = drift(t);
  return { amount, x: d.x * amount, y: d.y * amount };
}

/** The arena the boss roams: its size, the player's centre, how far to stay from the player, and the margin from the edges, in pixels. */
export interface RoamArea {
  w: number;
  h: number;
  px: number;
  py: number;
  keepOut: number;
  margin: number;
  /** A larger margin at the bottom, to stay clear of the health bar. Default `margin`. */
  bottom?: number;
}

/** How long the roam takes to leave the boss's station at the start of a quiet gap, and to bring it home at the end, seconds. */
const ROAM_RAMP = 1;

/**
 * Where the boss roams at song time t in a fight's quiet stretches, and how far it has left its
 * station (`amount`, 0 to 1; the renderer blends from the station). The path circles the player on
 * an ellipse whose radii breathe between `keepOut` and the edges, so it crosses the whole screen
 * but never comes within `keepOut` of the player. `amount` follows the same quiet gaps as
 * idleFloat with ROAM_RAMP ramps, so the boss is home before the next warning. No roam on the menu.
 */
export function roamAt(timeline: CueTimeline | null, t: number, area: RoamArea): { amount: number; x: number; y: number } {
  const { w, h, px, py, keepOut, margin } = area;
  const bottom = area.bottom ?? margin;
  let amount = 0;
  if (timeline) {
    let spans = BUSY.get(timeline);
    if (!spans) BUSY.set(timeline, (spans = busySpans(timeline)));
    let from = -Infinity;
    let to = Infinity;
    let busy = false;
    for (const [a, b] of spans) {
      if (a > t) {
        to = a;
        break;
      }
      from = b;
      if (t <= b) busy = true;
    }
    if (!busy && to - from > IDLE_GAP) amount = Math.min(smoothstep((t - from) / ROAM_RAMP), smoothstep((to - t) / ROAM_RAMP));
    if (amount < 1e-9) amount = 0;
  }
  const angle = 0.35 * t + 0.8 * Math.sin(0.23 * t);
  const k = 0.5 + 0.5 * Math.sin(0.41 * t + 1);
  const rx = Math.max(keepOut, Math.max(px - margin, w - margin - px));
  const ry = Math.max(keepOut, Math.max(py - margin, h - bottom - py));
  let x = px + Math.cos(angle) * (keepOut + (rx - keepOut) * k);
  let y = py + Math.sin(angle) * (keepOut + (ry - keepOut) * k);
  x = Math.max(margin, Math.min(w - margin, x));
  y = Math.max(margin, Math.min(h - bottom, y));
  // Clamping to the edges can only pull a point inward on a small screen: push it back out of the player's circle.
  const d = Math.hypot(x - px, y - py);
  if (d < keepOut && d > 0) {
    x = px + ((x - px) / d) * keepOut;
    y = py + ((y - py) / d) * keepOut;
  }
  return { amount, x, y };
}

/** How many crests the maestro's edge wave has along a whole screen edge. */
const SINE_CYCLES = 7;
/** How fast its crests run toward the boss, cycles per second. */
const SINE_SPEED = 2.2;

/**
 * The swell of each of `n` samples of the maestro's edge wave, `age` seconds after it starts:
 * 0 until the wave reaches the sample, springing up, then falling away. The wave starts at the far
 * end of the edge from `origin` (0 to 1 along it, where the boss is) and converges on the boss,
 * swelling larger the nearer it gets. All 0 before age 0 and from WAVE_LIFE on.
 */
export function sineEnvelope(age: number, n: number, origin: number): number[] {
  const far = Math.max(origin, 1 - origin);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const d = Math.abs((i + 0.5) / n - origin);
    const x = (age - (far - d) * WAVE_SPREAD) / BLOCK_LIFE;
    if (!(x > 0) || x >= 1) {
      out.push(0);
      continue;
    }
    const fall = Math.max(0, (x - 0.5) / 0.5);
    const gain = 0.4 + 0.6 * (1 - d / Math.max(1e-9, far));
    out.push(gain * spring(x / 0.4) * (1 - fall * fall * (3 - 2 * fall)));
  }
  return out;
}

/**
 * The maestro's edge wave: a sine whose crests run in toward the boss from both ends, under the
 * envelope of sineEnvelope. Each of `n` samples is in [-1.3, 1.3], and 0 wherever the envelope is.
 */
export function sineWave(age: number, n: number, origin: number): number[] {
  return sineEnvelope(age, n, origin).map((env, i) => {
    if (env === 0) return 0;
    const d = Math.abs((i + 0.5) / n - origin);
    return env * Math.sin(2 * Math.PI * (d * SINE_CYCLES + age * SINE_SPEED));
  });
}

/** How far each shock arc trails the one ahead of it, as a share of the lane. */
const SHOCK_GAP = 0.12;

/**
 * Where the arcs of a maestro attack are along its lane, 0 at the thrower and 1 at the player, for
 * a fill that has travelled `f` of the way. The lead arc is at f (clamped to 0..1); each other arc
 * trails the one before by SHOCK_GAP and waits at the thrower (0) until there is room for it.
 */
export function shockFronts(f: number, count = 3): number[] {
  const lead = clamp01(f);
  return Array.from({ length: count }, (_, i) => Math.max(0, lead - i * SHOCK_GAP));
}

/**
 * Where the maestro is drawn at song time t: its station `home`, plus the idle float, blended
 * toward the roam path in long quiet stretches. The blend runs along an arc around the player
 * (angle and distance), so it never passes through them. It depends on song time alone, so when
 * the fight ends and song time freezes, the death plays where the maestro floated to.
 * `idleClock` floats it on the menu and title, where there is no timeline.
 */
export function maestroSpot(home: { x: number; y: number }, timeline: CueTimeline | null, t: number, o: { area: RoamArea; br: number; reducedMotion: boolean; idleClock?: number }): { x: number; y: number; sway: number } {
  const { px, py } = o.area;
  const float = idleFloat(timeline, timeline ? t : (o.idleClock ?? t));
  const drift = o.reducedMotion ? 0.3 : 1;
  let x = home.x + float.x * 0.9 * o.br * drift;
  let y = home.y + float.y * 0.6 * o.br * drift;
  const roam = o.reducedMotion ? null : roamAt(timeline, t, o.area);
  if (roam && roam.amount > 0) {
    const a0 = Math.atan2(y - py, x - px);
    const r0 = Math.hypot(x - px, y - py);
    const a1 = Math.atan2(roam.y - py, roam.x - px);
    const r1 = Math.hypot(roam.x - px, roam.y - py);
    const a = a0 + Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)) * roam.amount;
    const r = r0 + (r1 - r0) * roam.amount;
    x = px + Math.cos(a) * r;
    y = py + Math.sin(a) * r;
  }
  return { x, y, sway: float.amount ? float.x * 0.12 * drift : 0 };
}

/**
 * The clock the boss's own motion (spin, orbit, ghost sway) runs on. In a fight or take that is
 * song time. On the menu and title there is no timeline and song time stands still, so the boss
 * idles on the wall clock instead; nothing is judged there.
 */
export const bossClock = (timeline: CueTimeline | null, t: number, idleClock?: number): number => (timeline ? t : (idleClock ?? t));
