# Product

<!-- impeccable:product-schema 1 -->

Written from `docs/skeleton-crew-project-brief.md` and the code. Facts marked *(inferred)* were not confirmed in an interview.

## Platform

web

## Users

- **Players** of the boss fights (The Drum Star and The Phantom Maestro) and Night Lanes: rhythm-game players on a desktop keyboard who want a hit that feels on time to score on time on their own setup.
- **Creators** recording directional attacks and lane charts against a specific recording, including their own audio file in Night Lanes' Custom card.
- **Developers** building keyboard rhythm games with shared timing, chart and scoring code.

## Product Purpose

A reusable browser rhythm engine. A chart travels with the recording it was authored against; each player's calibration travels with their setup. The boss fights and Night Lanes demonstrate the same engine through directional combat and seven-lane score play. A third, minimal two-key starter (`apps/starter`) is the template for a new game.

## Positioning

Charts are authored against the music itself (detected beats and onsets, corrected by hand) and judged from each input event's own timestamp, so a render hitch never changes a verdict and calibration never moves a chart.

## Operating Context

- Built for Kiroween 2026, a Halloween-themed hackathon, in the Skeleton Crew category. Built mainly with the Kiro CLI.
- Desktop browsers with keyboard input. The fight parries with the arrow keys or WASD; calibration taps Space.
- Each app is a separate Vite app importing `packages/engine`, `packages/editor` and `packages/game`. All three are published on GitHub Pages.

## Capabilities and Constraints

- Boss fights: a menu to pick a boss, tap-test calibration, manual input and visual offsets saved per setup, early/late/on-time feedback with signed error, and hitch replay. The Drum Star has 88 directional attacks; the Phantom Maestro has 128 and rests during the song's quiet break.
- Night Lanes: two bundled songs (212 and 265 notes), taps, holds, combo, letter ranks, auto-charting and four colour themes (Night, Ember, Aurora, Frost). The Custom card takes the player's own audio file (up to 50 MB, 10 s to 10 min), decoded in the browser and never uploaded.
- Both apps let players record, undo, export and import charts.
- The audio timeline is the only timing reference; visuals are derived from song time.

## Brand Commitments

- The boss fight's arena follows the look of *Just Shapes & Beats*: flat geometric shapes, no outlines, one danger colour. Each boss has its own danger colour: **purple** for the Drum Star (aligned with Kiro) and **green** for the Phantom Maestro. The player is the same **orange** block in both fights.
- Kiro's purple is the shared brand colour across the apps. *(inferred from the request above)*

## Evidence on Hand

- Songs, each credited in its app's README:
  - "The 9th Circle" by Joth, CC0, for the Drum Star: `apps/boss-fight/public/music/the-9th-circle.flac` (first 66 s, mono).
  - "Ghostpocalypse - 7 Master" by Kevin MacLeod (incompetech.com), CC BY 4.0, for the Phantom Maestro: `apps/boss-fight/public/music/ghostpocalypse-master.flac` (first 112 s, mono). The credit shows in the game.
  - "4.35" by sdacfn, CC0, and "Drama" by Tricks & Traps, CC0, for Night Lanes: `apps/lane-game/public/music/`.
- Demo track: synthesised by `packages/engine/src/fixtures/demoTrack.ts`, with a snare at 12.384 s.
- No player data, testimonials or metrics exist. Do not invent any.

## Product Principles

1. The music is the clock. Anything on screen is a function of song time.
2. Timing feedback is honest: show the signed error, never round a late hit into an on-time one.
3. Charts are fixed; players adjust themselves, not the chart.
4. Every engine behaviour is demonstrable by hand.

## Accessibility & Inclusion

- Keyboard-first. Attack direction must read from shape and position, never colour alone. *(inferred)*
- Respect `prefers-reduced-motion` for screen shake and flashes. Both games do.
