# Skeleton Crew rhythm engine

A reusable rhythm engine for the browser, plus the apps that prove it. See the [project brief](docs/skeleton-crew-project-brief.md).

| Path | What it is |
| --- | --- |
| `packages/engine` | The shared engine: audio analysis, beat grid, charts, cue timeline, clock, judgement, calibration. |
| `apps/boss-fight` | The rhythm boss fight: calibration, parries judged by timestamp, health rules ([guide](apps/boss-fight/README.md)). |
| `apps/cue-editor` | The music cue editor: waveform, marker corrections, snapping, lighting preview, chart export ([guide](apps/cue-editor/README.md)). |
| `apps/engine-lab` | A test bench for exercising each engine feature by hand ([guide](apps/engine-lab/README.md)). |
| `docs/` | Brief and research. |

## Setup

```sh
npm install
npm test          # engine unit tests
npm run typecheck
npm run lab       # open the engine lab at http://localhost:5173
npm run editor    # open the cue editor at http://localhost:5174
npm run game      # open the boss fight at http://localhost:5175
```
