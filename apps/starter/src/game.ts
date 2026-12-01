import { defineGame } from "@skeleton-crew/game";

/**
 * The starter's settings: two lanes on F and J, taps only, three grades and a miss.
 *
 * To change how strict grading is, edit `withinMs` below. A press takes the first grade
 * whose window its timing error fits, so keep the grades ordered from tightest to widest.
 * The last grade is the fallback for any accepted hit outside the earlier windows.
 * The engine never counts a press more than 150 ms off as a hit, so a window past 150
 * changes nothing. Save the file and the dev server reloads with the new windows.
 */
export const STARTER = defineGame({
  lanes: [
    { id: "left", keys: ["KeyF"], label: "F" },
    { id: "right", keys: ["KeyJ"], label: "J" },
  ],
  holds: false,
  grades: [
    { name: "perfect", withinMs: 40, points: 300 },
    { name: "good", withinMs: 90, points: 100 },
    { name: "ok", withinMs: 150, points: 50 },
  ],
  miss: { name: "miss", combo: false },
  ranks: [
    { letter: "S", share: 0.9 },
    { letter: "A", share: 0.75 },
    { letter: "B", share: 0.6 },
    { letter: "C", share: 0 },
  ],
  recording: { subdivision: 4 },
});
