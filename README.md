# Skeleton Crew rhythm engine

A TypeScript template for browser rhythm games. It judges each keypress against the audio clock, even when rendering stalls. Two games share the timing, chart editor and scoring implementation.

| Play in your browser | Keyboard controls |
| --- | --- |
| [Boss fights](https://johnzhao08.github.io/skeleton-crew-rhythm/boss-fight/): the Drum Star and the Phantom Maestro | Parry with the arrows or WASD. Survive the final beat, then replay your inputs with a simulated frame hitch. |
| [Night Lanes](https://johnzhao08.github.io/skeleton-crew-rhythm/lane-game/) | Play taps and holds with S D F Space J K L on two bundled songs, or pick **Custom** to record a chart for your own audio file. |
| [Two-key starter](https://johnzhao08.github.io/skeleton-crew-rhythm/starter/) | Play with F and J. [Change a grade window](apps/starter/README.md) to see how the same press scores differently. |

[Judge walkthrough and Kiro write-up](docs/submission.md) · [Project brief](docs/skeleton-crew-project-brief.md)

| Path | What it is |
| --- | --- |
| `packages/engine` | The skeleton's engine: audio analysis, beat grid, charts, cue timeline, clock, judgement, calibration. |
| `packages/editor` | The skeleton's headless cue editor: app plugins, snapping, tap recording, marker audition, chart import and export. No UI. |
| `packages/game` | The skeleton's game settings: lanes and key mapping, note types, grade windows, health or points scoring, ranks and auto-charting. `defineGame(settings)` turns them into cue kinds, an editor plugin and scoring. |
| `apps/boss-fight` | Two rhythm boss fights, the Drum Star and the Phantom Maestro: calibration, parries judged by timestamp, health rules ([guide](apps/boss-fight/README.md)). |
| `apps/lane-game` | Night Lanes, a seven-lane game in the style of BanG Dream: taps, holds, grades and combo on two bundled songs, plus a Custom card for recording a chart to your own audio file ([guide](apps/lane-game/README.md)). |
| `apps/starter` | The smallest game on the skeleton: a chart, audio, two keys and grades. Copy it to start a new game ([guide](apps/starter/README.md)). |
| `docs/` | Brief and research. |

## Run locally

Use Node 24 and run these commands from the repository root. Each game runs in its own terminal.

```sh
npm ci
npm run game      # http://localhost:5175
npm run lanes     # http://localhost:5176
npm run starter   # http://localhost:5177
```

For the best timing, open Setup in either full game and run the tap test once. Calibration only changes how your presses and the visuals line up with the song. It never moves a note.

## For developers

```sh
npm test            # engine, editor, game and app tests (Vitest)
npm run typecheck   # tsc for every package and app
npm run build       # production builds of all three apps into apps/*/dist
npm run preview -w @skeleton-crew/starter   # serve a built app; same for boss-fight and lane-game
```

Start a new game from `apps/starter`: change the lanes, keys and grade windows in `src/game.ts`, and the chart in `src/song.ts`. Its [guide](apps/starter/README.md) walks through changing a grade window.

Engine rules for contributors are in [.kiro/steering/engine.md](.kiro/steering/engine.md): the audio clock is the only timing reference, every press is judged from its own event timestamp, and calibration never changes a chart.

Test audio: [packages/engine/test/tracks/CREDITS.md](packages/engine/test/tracks/CREDITS.md).
