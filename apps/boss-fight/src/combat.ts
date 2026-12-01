import type { Judgement } from "@skeleton-crew/engine";

/**
 * The fight's rules. The engine says how early or late a parry was; this file
 * decides what that does to health.
 */
export interface CombatState {
  bossHp: number;
  bossMax: number;
  playerHp: number;
  playerMax: number;
  /** On-time parries in a row. */
  streak: number;
  outcome: "fighting" | "won" | "lost" | "survived";
}

export interface CombatEvent {
  /** parry: on time, all damage reflected. glance: early or late, half reflected. hit: missed, the slam lands. */
  kind: "parry" | "glance" | "hit";
  bossDamage: number;
  playerDamage: number;
}

export const PLAYER_HP = 100;
/** Share of the total slam damage the boss can take, so a mostly clean fight wins. */
const BOSS_SHARE = 0.7;

export function newCombat(slamDamages: readonly number[]): CombatState {
  const bossMax = Math.round(slamDamages.reduce((a, b) => a + b, 0) * BOSS_SHARE);
  return { bossHp: bossMax, bossMax, playerHp: PLAYER_HP, playerMax: PLAYER_HP, streak: 0, outcome: "fighting" };
}

/** Apply one final judgement of a slam worth `damage`. Returns a new state. */
export function applyJudgement(state: CombatState, j: Judgement, damage: number): { state: CombatState; event: CombatEvent } {
  const kind: CombatEvent["kind"] = j.verdict === "on-time" ? "parry" : j.verdict === "miss" ? "hit" : "glance";
  if (state.outcome !== "fighting") return { state, event: { kind, bossDamage: 0, playerDamage: 0 } };
  const bossDamage = kind === "parry" ? damage : kind === "glance" ? damage / 2 : 0;
  const playerDamage = kind === "hit" ? damage : 0;
  const bossHp = Math.max(0, state.bossHp - bossDamage);
  const playerHp = Math.max(0, state.playerHp - playerDamage);
  const outcome = playerHp === 0 ? "lost" : bossHp === 0 ? "won" : "fighting";
  const streak = kind === "parry" ? state.streak + 1 : 0;
  return { state: { ...state, bossHp, playerHp, streak, outcome }, event: { kind, bossDamage, playerDamage } };
}

/** Close the fight when the song ends. */
export function finishCombat(state: CombatState): CombatState {
  return state.outcome === "fighting" ? { ...state, outcome: "survived" } : state;
}

/** "ON TIME +3 ms", "EARLY −62 ms", "LATE +80 ms" or "MISS". */
export function feedbackText(j: Judgement): string {
  if (j.verdict === "miss") return "MISS";
  const ms = Math.round(j.errorMs);
  const signed = ms < 0 ? `−${-ms}` : `+${ms}`;
  return `${j.verdict === "on-time" ? "ON TIME" : j.verdict.toUpperCase()} ${signed} ms`;
}
