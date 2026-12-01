import { createChart, type Chart, type Judgement, type Marker, type ReleaseJudgement } from "@skeleton-crew/engine";
import type { GameSettings } from "../src/index.ts";

export const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
export const onset = (id: string, time: number, band: Marker["band"] = "mid", strength = 1): Marker => ({ id, kind: "onset", time, strength, band, origin: "detected" });
export const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 60 };

/** 120 BPM from 10 s to 14 s (b-0 … b-8) and a snare at 12.384 s. */
export const base = (): Chart =>
  createChart(rec, { beats: Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)), onsets: [onset("o-snare", 12.384)] });

/** A fight: four directions, a windup two beats before each attack, health instead of points. */
export const FIGHT: GameSettings = {
  lanes: [
    { id: "up", keys: ["ArrowUp", "KeyW"] },
    { id: "down", keys: ["ArrowDown", "KeyS"] },
    { id: "left", keys: ["ArrowLeft", "KeyA"] },
    { id: "right", keys: ["ArrowRight", "KeyD"] },
  ],
  anyLane: ["parry"],
  kinds: { note: "slam", windup: "warning" },
  windupBeats: 2,
  holds: false,
  grades: [
    { name: "parry", withinMs: 50, foeDamage: 1 },
    { name: "glance", withinMs: 150, foeDamage: 0.5, combo: false },
  ],
  miss: { name: "hit", playerDamage: 1, combo: false },
  health: { player: 100, noteDamage: 15 },
  recording: { onsetWindowMs: 100, subdivision: 4 },
};

/** A lane game: seven lanes, holds, points and combo, ranks. */
export const LANES: GameSettings = {
  lanes: ["S", "D", "F", "Space", "J", "K", "L"].map((k, i) => ({ id: `l${i + 1}`, keys: [k.length === 1 ? `Key${k}` : k], label: k })),
  holds: true,
  grades: [
    { name: "perfect", withinMs: 25, points: 1000 },
    { name: "great", withinMs: 50, points: 800 },
    { name: "good", withinMs: 100, points: 500 },
    { name: "bad", withinMs: 150, points: 100, combo: false },
  ],
  miss: { name: "miss", combo: false },
  ranks: [
    { letter: "S", share: 0.9 },
    { letter: "A", share: 0.8 },
    { letter: "B", share: 0.7 },
    { letter: "C", share: 0.5 },
    { letter: "D", share: 0 },
  ],
  recording: { onsetWindowMs: 0, subdivision: 4, minHoldMs: 250 },
  autochart: { bandLanes: { low: ["l4", "l3", "l5"], mid: ["l2", "l6"], high: ["l1", "l7"] }, holdEvery: 16, holdFrom: 8, holdBeats: 4, holdLanes: ["l2", "l6"], leadIn: 2 },
};

/** A judgement with `errorMs` (NaN for a miss) and an optional release verdict. */
export const judged = (errorMs: number, release?: ReleaseJudgement["verdict"], targetId = "n"): Judgement => ({
  targetId,
  targetTime: 1,
  verdict: Number.isNaN(errorMs) ? "miss" : Math.abs(errorMs) <= 50 ? "on-time" : errorMs < 0 ? "early" : "late",
  errorMs,
  inputId: Number.isNaN(errorMs) ? null : 1,
  inputTime: Number.isNaN(errorMs) ? null : 1 + errorMs / 1000,
  ...(release ? { release: { verdict: release, errorMs: 0, inputId: 2, inputTime: 2 } } : {}),
});
