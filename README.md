# Skeleton Crew rhythm engine

A lean rhythm skeleton for the browser, plus two games built on it: a boss fight and a BanG Dream-style lane game. See the [project brief](docs/skeleton-crew-project-brief.md).

| Path | What it is |
| --- | --- |
| `packages/engine` | The skeleton's engine: audio analysis, beat grid, charts, cue timeline, clock, judgement, calibration. |
| `packages/editor` | The skeleton's headless cue editor: app plugins, snapping, tap recording, marker audition, chart import and export. No UI. |
| `packages/game` | The skeleton's game settings: lanes and key mapping, note types, grade windows, health or points scoring, ranks and auto-charting. `defineGame(settings)` turns them into cue kinds, an editor plugin and scoring. |
| `apps/boss-fight` | The rhythm boss fight: calibration, parries judged by timestamp, health rules ([guide](apps/boss-fight/README.md)). |
| `apps/lane-game` | Night Lanes, a seven-lane game in the style of BanG Dream: taps, holds, grades and combo ([guide](apps/lane-game/README.md)). |
| `docs/` | Brief and research. |

## Making a game on the skeleton

A game is its settings plus its screens. The settings are toggles the skeleton reads:

```ts
import { defineGame } from "@skeleton-crew/game";

export const GAME = defineGame({
  lanes: [{ id: "left", keys: ["KeyA"] }, { id: "right", keys: ["KeyD"] }],
  holds: true,
  windupBeats: 0,
  grades: [{ name: "perfect", withinMs: 40, points: 1000 }, { name: "ok", withinMs: 150, points: 300 }],
  miss: { name: "miss", combo: false },
  recording: { subdivision: 4 },
});
```

`GAME.keyLanes`, `GAME.plugin`, `GAME.load(chart)`, `GAME.grade(j)` and `GAME.apply(score, j)` then plug into the engine's `PlaySession` and `Calibrator` and the editor's `AuthoringSession`. The screens draw state and forward key events. Both games here contain nothing else.

## Setup

```sh
npm install
npm test          # engine, editor and game tests
npm run typecheck
npm run game      # open the boss fight at http://localhost:5175
npm run lanes     # open the lane game at http://localhost:5176
```

Test audio: [packages/engine/test/tracks/CREDITS.md](packages/engine/test/tracks/CREDITS.md).
