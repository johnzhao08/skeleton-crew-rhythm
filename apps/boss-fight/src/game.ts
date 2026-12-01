import { defineGame } from "@skeleton-crew/game";

/** The four directions an attack can come from. Each is a lane. */
export type Direction = "up" | "down" | "left" | "right";
export const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

/**
 * The fight's settings. Arrow keys and WASD parry from each side (Space is left for the
 * tap test). Every attack is a "slam" with a "warning" windup two beats earlier. An on-time
 * parry reflects the slam's damage onto the boss, an early or late one reflects half, and a
 * miss lands it on the player.
 */
export const FIGHT = defineGame({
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
});
