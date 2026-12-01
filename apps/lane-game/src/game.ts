import { defineGame } from "@skeleton-crew/game";

/**
 * Night Lanes' settings: seven lanes on S D F Space J K L, taps and holds, five grades
 * with points and combo, S to D ranks, and an auto-charter that puts kicks in the middle
 * lanes, snares inside and hats on the outside, with a four-beat hold every 16 beats.
 */
export const NIGHT_LANES = defineGame({
  lanes: [
    { id: "l1", keys: ["KeyS"], label: "S" },
    { id: "l2", keys: ["KeyD"], label: "D" },
    { id: "l3", keys: ["KeyF"], label: "F" },
    { id: "l4", keys: ["Space"], label: "␣" },
    { id: "l5", keys: ["KeyJ"], label: "J" },
    { id: "l6", keys: ["KeyK"], label: "K" },
    { id: "l7", keys: ["KeyL"], label: "L" },
  ],
  kinds: { note: "tap", hold: "hold" },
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
  autochart: {
    bandLanes: { low: ["l4", "l3", "l5"], mid: ["l2", "l6"], high: ["l1", "l7"] },
    leadIn: 2,
    holdEvery: 16,
    holdFrom: 8,
    holdBeats: 4,
    holdLanes: ["l2", "l6"],
  },
});
