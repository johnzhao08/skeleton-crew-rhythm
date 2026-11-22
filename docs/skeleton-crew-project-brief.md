# Skeleton Crew rhythm engine project brief

Build a reusable rhythm engine that lets creators author cues against the music itself and lets players calibrate the experience for their own setup. Prove that the engine works in a rhythm boss fight for players and a music cue editor for creators, each runnable as its own browser app.

The project starts with a frustration familiar to rhythm-game players. A hit can feel right and still score late. The chart might miss the sound, the audio and visuals might reach the player at different times, or the player's taps might have a consistent timing bias. These problems need different fixes. The chart should travel with the recording, while each player's calibration should travel with their setup.

## The two apps

### Rhythm boss fight

Play one original encounter in which the music telegraphs the boss's attacks. A drum fill can signal a windup, a snare can mark the impact, and an on-time parry can turn the attack back on the boss. The player can run a short calibration with a click track and fine-tune the result before starting. The game judges each parry using the timestamp of the input and gives clear early, late, or on-time feedback.

The engine supplies the song position, cue timing, and judgement. The game decides how a parry affects health, how an attack looks, and how the encounter progresses.

### Music cue editor

Load a recording and see its waveform with suggested beat and onset markers. Audition the markers with an audible click, correct the few that need attention, and snap cues to the sounds or beats that matter. Preview a cue sequence, seek into a transition, and export the chart alongside a reference to the recording it was made for.

The editor has its own use for a creator who wants to synchronize animations, captions, or stage cues to music. Its first standalone workflow is an on-screen lighting or animation preview. The same editor can author the boss encounter as a second example. Ship the editor and game as separate runnable apps that import the shared engine.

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

The editor finds a snare onset at **12.384 seconds**. The creator snaps a boss slam to that marker and sets the warning to begin two beats earlier using the beat map. In the game's build, the attack lands at that same point in the recording on every setup. Two players may need different offsets to line up their visuals or parries with what they hear, and both play the same authored chart. In the cue editor, a creator can use the same timing engine to make a lighting fade land on the snare and scrub into the fade to check it halfway through.

## First playable scope and demo

Start with one original or rights-cleared percussion-heavy track, one short encounter, and one standalone cue sequence. Use keyboard input for the fight. The editor needs a waveform, beat and onset suggestions, manual corrections, snapping, a click preview, and chart export. The first calibration needs a short tap exercise and a manual adjustment. Choose a track section with a tempo change or enough tempo variation to make the benefit of beat markers audible.

1. Open the track in the editor and audition the detected markers. Snap an impact to a snare, place its warning two beats earlier, and export the chart.
2. Play the encounter. Show the warning, impact, and parry judgement around that same snare. Change the player calibration and verify that the chart's impact time stays fixed.
3. Open the standalone lighting or animation sequence in the cue editor. Seek into a fade and show that the preview resumes at the corresponding point in the cue.
4. Replay the same timestamped inputs with and without a simulated render hitch. Compare the judgements to demonstrate that the drawing frame does not control scoring.

## Decisions to validate during prototyping

- Check how well onset and beat detection work on the chosen track, and how quickly a creator can correct the suggestions.
- Measure timing on the target browsers and devices before committing to judgement-window widths. A tap test estimates the combined setup and player bias. Measuring the hardware components independently would require a separate test.
- Use the editor's standalone cue workflow to demonstrate that it serves creators beyond the boss fight.
- Treat live chart edits during playback, MIDI, webcam input, and physical lighting as possible follow-ups. The first demo depends on reliable chart timing, calibration, and two working apps.

[Rhythm engine timing research](rhythm-engine-research.md) · [Kiroween project research](kiroween-2026-research.md)
