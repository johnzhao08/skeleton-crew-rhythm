# Skeleton Crew rhythm engine project brief

Build a lean rhythm skeleton that lets creators author cues against the music itself and lets players calibrate the experience for their own setup. The skeleton is two packages: the engine (timing, analysis, judgement, calibration) and a headless cue editor (snapping, tap recording, chart import and export) with no UI of its own. Prove it with two distinct browser games built on it, each with its own screens: a rhythm boss fight and a lane rhythm game in the style of BanG Dream.

The project starts with a frustration familiar to rhythm-game players. A hit can feel right and still score late. The chart might miss the sound, the audio and visuals might reach the player at different times, or the player's taps might have a consistent timing bias. These problems need different fixes. The chart should travel with the recording, while each player's calibration should travel with their setup.

## The skeleton

| Package | Owns |
| --- | --- |
| `packages/engine` | The behaviours in the table below. |
| `packages/editor` | Chart authoring with no UI: an app plugin that registers its cue kinds and says which cues one hit becomes; snapping a time to an onset or beat subdivision; recording taps and holds while the song plays; marker audition clicks; chart import, repair, recording checks and export. |
| `packages/game` | Game settings: lanes and key mapping, note types (taps, holds, windups), grade windows, points or health scoring, ranks and auto-charting. `defineGame` turns them into cue kinds, the editor plugin and scoring. |

The engine also runs the player's calibration (`Calibrator`, with the tap test) and each scored run (`PlaySession`), and the editor runs authoring takes (`AuthoringSession`). An app is its settings file plus its screens; neither package names an app's cue kinds.

## The two apps

### Rhythm boss fight

Play one original encounter in which the music telegraphs the boss's attacks. The boss winds up two beats before each slam, and an on-time parry in the slam's direction turns the attack back on the boss. The player can run a short calibration with a click track and fine-tune the result before starting. The game judges each parry using the timestamp of the input and gives clear early, late, or on-time feedback. Its authoring screen records direction-key taps over the song, snaps each to a drum onset, and adds the windup.

### Lane game

Notes fall down seven lanes to a judge line. Taps and holds are judged from key timestamps and graded Perfect, Great, Good, Bad or Miss by the app, with combo and score. Its authoring screen records taps and holds per lane, quantised to the beat grid.

The engine supplies the song position, cue timing, and judgement. Each game decides what a hit means, how it looks, and how a run progresses.

## What the engine owns

| Responsibility | Behavior |
| --- | --- |
| **Audio analysis** | Analyze the recording offline. Suggest onsets where sounds begin, such as a snare or synth stab, and beat markers for the musical pulse. Preserve editable markers so a creator can correct a false hit or place a cue in a quiet passage. |
| **Chart timing** | Store cue times against the specific recording and preserve the beat map so beat-based intervals follow tempo changes. Support cues snapped to an onset, attached to a beat, or placed at an exact song time. Validate the chart before playback. |
| **Playback and seeking** | Use the audio timeline as the timing reference. Schedule audio ahead and derive visual state from the current song position. Seeking into a fade or attack warning reconstructs the active state at the destination. One-shot sounds and effects fire when playback reaches their cue. |
| **Input and judgement** | Convert input timestamps into song time and compare them with authored targets. Return the signed timing error and judgement so each app can decide how to present or use the result. A delayed render should leave the judgement for the same timestamped input intact. |
| **Player calibration** | Estimate a starting offset from taps to a click track, allow manual adjustment, and save the preference locally for the setup. Keep input judgement and visual adjustment independently tunable. Hold calibration steady during a scored run and retain the raw timing for troubleshooting. |

Offline analysis makes the chart independent of the developer's audio output and input devices. It produces suggestions, since a recording can contain several instrument onsets around one beat and a meaningful beat can occur without a sharp transient. The creator still chooses which musical moments drive the experience and playtests whether the warning and response feel fair.

## A concrete example

The analysis finds a snare onset at **12.384 seconds**. In the boss fight's authoring screen, the creator taps a direction key near it; the editor snaps the slam to that onset and the fight's plugin starts the windup two beats earlier on the beat map. In the game, the attack lands at that same point in the recording on every setup. Two players may need different offsets to line up their visuals or parries with what they hear, and both play the same authored chart. In the lane game, the same editor snaps a creator's taps to quarter beats and turns long presses into holds.

## First playable scope and demo

Use rights-cleared tracks: "The 9th Circle" by Joth (CC0) for the fight and "4.35" by sdacfn (CC0) for the lane game, with CC0 EDM excerpts by Tricks & Traps as analysis tests. Use keyboard input.

1. In the boss fight, record attacks over the song, export the chart, and fight it. Show the warning, impact, and parry judgement around one snare. Change the player calibration and verify that the chart's impact time stays fixed.
2. In the lane game, record a few taps and a hold with the same editor, then play the bundled chart: taps, holds, combo and grades.
3. Replay the same timestamped inputs with and without a simulated render hitch. Compare the judgements to demonstrate that the drawing frame does not control scoring.

## Decisions to validate during prototyping

- Check how well onset and beat detection work on the chosen track, and how quickly a creator can correct the suggestions.
- Measure timing on the target browsers and devices before committing to judgement-window widths. A tap test estimates the combined setup and player bias. Measuring the hardware components independently would require a separate test.
- Check that a new game needs only a plugin and its own screens, with no change to the engine or editor.
- Treat live chart edits during playback, MIDI, webcam input, and physical lighting as possible follow-ups. The first demo depends on reliable chart timing, calibration, and two working games.

[Rhythm engine timing research](rhythm-engine-research.md) · [Kiroween project research](kiroween-2026-research.md)
