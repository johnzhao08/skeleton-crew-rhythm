// Game settings: the toggles that make one rhythm game differ from another.
// defineGame turns them into cue kinds, an editor plugin, key mapping, grading and scoring.
export type { GameSettings, GradeSetting, LaneSetting } from "./settings.ts";
export { defineGame, type Game, type Score, type ScoreEvent, type Song } from "./game.ts";
