# Skeleton Crew rhythm engine

**Category** — Skeleton Crew, Kiroween 2026.

[Play the boss fights](https://johnzhao08.github.io/skeleton-crew-rhythm/boss-fight/) · [Play Night Lanes](https://johnzhao08.github.io/skeleton-crew-rhythm/lane-game/) · [Source and starter instructions](../README.md)

## Project description

A player presses the right key on the beat, but the browser drops a frame. Should the player lose their combo? This TypeScript template gives browser game developers a way to answer that question consistently. It judges keyboard events against the audio timeline, lets players calibrate their setup, and lets creators record a chart by tapping along to a song.

In the boss fights, **The Drum Star** and **The Phantom Maestro**, parry directional attacks with WASD or the arrows and survive until the song ends. Each attack has a two-beat warning. In **Night Lanes**, use S D F Space J K L to play a seven-lane chart. A hold includes two decisions: when to press and when to release. Night Lanes ships two songs, and its **Custom** card lets a player load their own audio file, record a chart by tapping along and play it. The file is decoded in the browser and never uploaded. Both games use the same engine and chart editor. Their [fight settings](../apps/boss-fight/src/game.ts) and [lane settings](../apps/lane-game/src/game.ts) show where directions, note types and scoring diverge.

## Try the timing experiment

1. On a desktop keyboard, start The Drum Star and parry a few attacks. Stop the fight or play to its end.
2. Select **Every attack** on the end screen, scroll past the results table and choose **Replay last fight**. The game inserts a simulated rendering stall before the first press and judges the recorded inputs again. Compare the timestamp verdicts with the frame-time verdicts. The displayed counts come from your run.
3. Open Night Lanes and play a long note. Hold the key until the tail reaches the line. Its final grade uses the worse of the press and release grades.

## Kiro and the timing decision

We built the project mainly in the **Kiro CLI**, after starting in the Kiro IDE. With default settings, the IDE asked before every git command that changed the repository, which interrupted long runs. In the CLI we ran those sessions with `/tools trust-all`, which trusts every action that no rule denies. Both clients read the same `permissions` rules, and deny rules still win under trust-all. The implementer still could not edit tests, and the orchestrator still could not force-push, run `git reset --hard` or `rm -rf`. The guardrails moved out of approval prompts and into the agent files. The custom agents below ran as subagents of the orchestrator's session, and the steering file was loaded into every session. The research behind the project, including the ideas we rejected, is in [Kiroween project research](kiroween-2026-research.md) and [rhythm engine timing research](rhythm-engine-research.md).

Our [Kiro steering file](../.kiro/steering/engine.md) gives implementation work a concrete constraint: use the keyboard event's timestamp and preserve chart times when a player calibrates their setup. The [hitch replay test](../packages/engine/test/judge.test.ts) exercises that decision by feeding the same input sequence through regular and stalled frame schedules. The boss fight exposes the same experiment to a player.

For the runnable starter, Kiro used the existing generated drum track, chart loader and play session to build a two-key game. Forwarding keyboard events into that session preserves the timestamp rule above. A developer can widen the perfect window in [one settings file](../apps/starter/src/game.ts) and observe a different grade for the same timing error. The [starter tests](../apps/starter/test/starter.test.ts) exercise the chart, key mapping and grade change through the shared game API.

Kiro also checked the instructions against the playable encounter. Its first draft used the default damage of 15 per slam. Inspecting the [bundled chart](../apps/boss-fight/src/encounter.chart.json) showed that each of its 88 slams overrides the default with 8. The [fight guide](../apps/boss-fight/README.md) now explains the resulting survival budget. Kiro also limited the grade explanation to victories, since a defeated player still gets a damage tally but no letter grade.

An excerpt from the Kiro implementation session records how the starter was verified:

> A sweep of deliberate late offsets showed grading responds to timing as expected.

Kiro ran the built starter in headless Chromium. On-beat inputs earned 29 perfects. Delaying each input by 60 ms earned good, 120 ms earned OK, and 300 ms produced misses. The public [starter implementation and tests](https://github.com/johnzhao08/skeleton-crew-rhythm/commit/2b92860) preserve the configuration used in that experiment.

### Custom agents with enforced permissions

From [PR #5](https://github.com/johnzhao08/skeleton-crew-rhythm/pull/5) on, features were built with a crew of [Kiro custom agents](../.kiro/agents/). The roles are enforced by each agent's `permissions` rules, not just described in its prompt:

| Agent | Model | What it may do |
| --- | --- | --- |
| [orchestrator](../.kiro/agents/orchestrator.md) | Claude Opus | Plans each feature, delegates to the others and judges the result. Force pushes, `git reset --hard` and `rm -rf` are denied. |
| [scout](../.kiro/agents/scout.md) | Claude Haiku | Read-only search for files, call sites and existing patterns. All file writes are denied. |
| [test-writer](../.kiro/agents/test-writer.md) | Claude Sonnet | Writes failing Vitest tests from the requirement. It can write only under `packages/*/test` and `apps/*/test`. |
| [implementer](../.kiro/agents/implementer.md) | Claude Opus | Writes source until those tests pass. Writes to test files and `vitest.config.ts` are denied, so it cannot weaken a test to get a pass. |
| [reviewer](../.kiro/agents/reviewer.md) | GPT | Read-only second opinion from a different model family. It flags changed or weakened tests as critical and ends with a JSON verdict. |
| [security-reviewer](../.kiro/agents/security-reviewer.md) | Claude Opus | Read-only review for changes that touch user data, file uploads or secrets. |
| [writer](../.kiro/agents/writer.md) | Claude Sonnet | Writes docs and copy. It can write only `README.md`, `docs/**` and app or package READMEs. |

Splitting the test writer from the implementer made test-first development a property of the setup instead of a habit. `main` has 33 commits titled "Add failing tests for …", each committed before the implementation it covers. Examples include [nearest-target judgement and late-biased tap pairing](https://github.com/johnzhao08/skeleton-crew-rhythm/commit/9d3b610) and [chart shape validation](https://github.com/johnzhao08/skeleton-crew-rhythm/commit/49fc027). The [agent configuration change](https://github.com/johnzhao08/skeleton-crew-rhythm/commit/aec7dd2) records how the roles were set up.

### Steering

[One short steering file](../.kiro/steering/engine.md) carries the engine's five rules: the audio clock is the only timing reference, chart times are seconds in the recording, each input is judged from its own timestamp, app rules stay out of `packages/engine`, and every engine behaviour has a unit test. Kiro loads it into every session, and the reviewer is told to check each diff against it.

## Pre-existing work

The project was started on November 22, 2026, inside the submission period. It incorporates no code written before the hackathon. It uses these standard open-source tools and published assets:

- TypeScript, Vite and Vitest (development dependencies only; the games ship no runtime libraries).
- The music, test tracks and fonts listed under Credits, each used under its stated licence.

## Credits

The Drum Star uses “The 9th Circle” by Joth and Night Lanes uses “4.35” by sdacfn and “Drama” by Tricks & Traps, all CC0. The Phantom Maestro uses “Ghostpocalypse - 7 Master” by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0. The respective [fight guide](../apps/boss-fight/README.md) and [lane guide](../apps/lane-game/README.md) link the original recordings and describe the edits. The [test-track credits](../packages/engine/test/tracks/CREDITS.md) identify the analysis fixtures. Bundled fonts carry their respective [SIL Open Font Licenses](licenses/).
