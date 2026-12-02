# Skeleton Crew rhythm engine

**Category** — Skeleton Crew, Kiroween 2026.

[Play The Drum Star](https://johnzhao08.github.io/skeleton-crew-rhythm/boss-fight/) · [Play Night Lanes](https://johnzhao08.github.io/skeleton-crew-rhythm/lane-game/) · [Source and starter instructions](../README.md)

## Project description

A player presses the right key on the beat, but the browser drops a frame. Should the player lose their combo? This TypeScript template gives browser game developers a way to answer that question consistently. It judges keyboard events against the audio timeline, lets players calibrate their setup, and lets creators record a chart by tapping along to a song.

In **The Drum Star**, parry directional attacks with WASD or the arrows and survive until the song ends. Each attack has a two-beat warning. In **Night Lanes**, use S D F Space J K L to play a seven-lane chart. A hold includes two decisions: when to press and when to release. Both games use the same engine and chart editor. Their [fight settings](../apps/boss-fight/src/game.ts) and [lane settings](../apps/lane-game/src/game.ts) show where directions, note types and scoring diverge.

## Try the timing experiment

1. On a desktop keyboard, start The Drum Star and parry a few attacks. Stop the fight or play to its end.
2. Select **Every attack** on the end screen, scroll past the results table and choose **Replay last fight**. The game inserts a simulated rendering stall before the first press and judges the recorded inputs again. Compare the timestamp verdicts with the frame-time verdicts. The displayed counts come from your run.
3. Open Night Lanes and play a long note. Hold the key until the tail reaches the line. Its final grade uses the worse of the press and release grades.

## Kiro and the timing decision

Our [Kiro steering file](../.kiro/steering/engine.md) gives implementation work a concrete constraint: use the keyboard event's timestamp and preserve chart times when a player calibrates their setup. The [hitch replay test](../packages/engine/test/judge.test.ts) exercises that decision by feeding the same input sequence through regular and stalled frame schedules. The boss fight exposes the same experiment to a player.

For the runnable starter, Kiro used the existing generated drum track, chart loader and play session to build a two-key game. Forwarding keyboard events into that session preserves the timestamp rule above. A developer can widen the perfect window in [one settings file](../apps/starter/src/game.ts) and observe a different grade for the same timing error. The [starter tests](../apps/starter/test/starter.test.ts) exercise the chart, key mapping and grade change through the shared game API.

Kiro also checked the instructions against the playable encounter. Its first draft used the default damage of 15 per slam. Inspecting the [bundled chart](../apps/boss-fight/src/encounter.chart.json) showed that each of its 88 slams overrides the default with 8. The [fight guide](../apps/boss-fight/README.md) now explains the resulting survival budget. Kiro also limited the grade explanation to victories, since a defeated player still gets a damage tally but no letter grade.

An excerpt from the Kiro implementation session records how the starter was verified:

> A sweep of deliberate late offsets showed grading responds to timing as expected.

Kiro ran the built starter in headless Chromium. On-beat inputs earned 29 perfects. Delaying each input by 60 ms earned good, 120 ms earned OK, and 300 ms produced misses. The public [starter implementation and tests](https://github.com/johnzhao08/skeleton-crew-rhythm/commit/dd5edb3) preserve the configuration used in that experiment.

The repository also defines [a test writer](../.kiro/agents/test-writer.md) with write access scoped to the test directories and [an implementer](../.kiro/agents/implementer.md) with a separate role. The [agent configuration change](https://github.com/johnzhao08/skeleton-crew-rhythm/commit/054177a) records how those roles were set up.

## Credits

The Drum Star uses “The 9th Circle” by Joth and Night Lanes uses “4.35” by sdacfn, both CC0. The Phantom Maestro uses “Ghostpocalypse - 7 Master” by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0. The respective [fight guide](../apps/boss-fight/README.md) and [lane guide](../apps/lane-game/README.md) link the original recordings and describe the edits. The [test-track credits](../packages/engine/test/tracks/CREDITS.md) identify the analysis fixtures. Bundled fonts carry their respective [SIL Open Font Licenses](licenses/).
