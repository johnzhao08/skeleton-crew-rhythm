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

A game gives the editor a plugin: the cue kinds it understands and the cues one hit becomes.

```ts
import { CueKindRegistry } from "@skeleton-crew/engine";
import { recordTaps, type EditorPlugin } from "@skeleton-crew/editor";

const plugin: EditorPlugin = {
  kinds: new CueKindRegistry().register("note", { instant: true, judged: true }),
  place: (hit, id) => [{ id: id("note"), kind: "note", at: hit.at, offsetBeats: hit.offsetBeats, judged: true, lane: hit.lane }],
};

// Taps recorded while the song plays become snapped cues on the chart.
const { chart: next } = recordTaps(chart, plugin, recorder.taps());
```

The game then draws its own screens and decides what a judgement means.

## Setup

```sh
npm install
npm test          # engine, editor and game tests
npm run typecheck
npm run game      # open the boss fight at http://localhost:5175
npm run lanes     # open the lane game at http://localhost:5176
```

Test audio: [packages/engine/test/tracks/CREDITS.md](packages/engine/test/tracks/CREDITS.md).
