# Product

<!-- impeccable:product-schema 1 -->

Written from `docs/skeleton-crew-project-brief.md` and the code. Facts marked *(inferred)* were not confirmed in an interview.

## Platform

web

## Users

- **Players** of the boss fight: rhythm-game players on a desktop keyboard who want a hit that feels on time to score on time on their own setup.
- **Creators** using the cue editor: people syncing animations, captions, stage lighting or a boss encounter to a specific recording.
- **Developers and judges** using the engine lab to exercise each engine behaviour by hand and check it against the brief. *(inferred)*

## Product Purpose

A reusable browser rhythm engine. A chart travels with the recording it was authored against; each player's calibration travels with their setup. Two apps prove it: a rhythm boss fight and a music cue editor. A third, the engine lab, is a test bench.

## Positioning

Charts are authored against the music itself (detected beats and onsets, corrected by hand) and judged from each input event's own timestamp, so a render hitch never changes a verdict and calibration never moves a chart.

## Operating Context

- Built for Kiroween 2026, a Halloween-themed hackathon (Skeleton Crew category). *(inferred from docs/kiroween-2026-research.md)*
- Desktop browsers with keyboard input. The fight parries with the arrow keys or WASD; calibration taps Space.
- Each app is a separate Vite app importing `packages/engine`.

## Capabilities and Constraints

- Boss fight: tap-test calibration, manual input and visual offsets saved per setup, 88 directional attacks on the bundled song, early/late/on-time feedback with signed error, hitch replay.
- Cue editor: waveform, beat and onset suggestions, marker correction, snapping, click preview, lighting preview, chart import and export.
- Engine lab: one panel per engine responsibility.
- The audio timeline is the only timing reference; visuals are derived from song time.
- Hold attacks are planned, not built.

## Brand Commitments

- The boss fight's arena follows the look of *Just Shapes & Beats*: flat geometric shapes, no outlines, one danger colour. The danger colour is **purple** (aligned with Kiro), and the player is an **orange** block.
- Kiro's purple is the shared brand colour across the apps. *(inferred from the request above)*

## Evidence on Hand

- Song: "The 9th Circle" by Joth, CC0, https://opengameart.org/content/the-9th-circle, shipped as `apps/boss-fight/public/music/the-9th-circle.flac` (first 66 s, mono).
- Demo track: synthesised by `packages/engine/src/fixtures/demoTrack.ts`, with a snare at 12.384 s.
- No player data, testimonials or metrics exist. Do not invent any.

## Product Principles

1. The music is the clock. Anything on screen is a function of song time.
2. Timing feedback is honest: show the signed error, never round a late hit into an on-time one.
3. Charts are fixed; players adjust themselves, not the chart.
4. Every engine behaviour is demonstrable by hand.

## Accessibility & Inclusion

- Keyboard-first. Attack direction must read from shape and position, never colour alone. *(inferred)*
- Respect `prefers-reduced-motion` for screen shake and flashes. *(inferred)*
