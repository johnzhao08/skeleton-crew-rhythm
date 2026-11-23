# Engine Lab

A test bench for `@skeleton-crew/engine`. It is not one of the two apps: every panel exercises one engine responsibility by hand.

```sh
npm install
npm run lab   # http://localhost:5173 (served cross-origin isolated for precise timestamps)
```

| Panel | What to try | Engine pieces |
| --- | --- | --- |
| 1 · Recording | **Load demo track** (original synthetic percussion, 100 → 128 BPM, snare at 12.384 s) or your own file. With the demo track, detection is scored against ground truth. | `analyzeRecording`, `describeRecording`, `matchEvents` |
| 2 · Waveform | Turn on **Click on beats/onsets** and play (P) to audition markers. Click a marker, then nudge (←/→), delete (Del), snap to an onset (S), or add one at the playhead (B/O). | `Transport`, `SoundScheduler`, marker edits, `BeatGrid` |
| 3 · Chart | Select the onset at 12.384 s and click **Impact + warning −2 beats**, or **Build example chart**. Move the snare marker and watch its cues follow. Export or import the JSON; importing it against a different recording warns. | `compileChart`, `serializeChart`, `matchRecording` |
| 4 · Cue preview | **Seek to middle of first fade**: the lamps show the fade's halfway level immediately, and skipped one-shots don't fire. The **approach lane** below the lamps gives every judged cue a note that reaches the white hit line exactly on its cue time; spacing follows the beat grid, and the shaded bands are the on-time (green) and hit (amber) windows at the current tempo. During and after a scored run, white ticks are your presses and each note turns green (on time), amber (early/late) or red outline (miss), with a bar showing the error. | `CueTimeline`, `CuePlayer` |
| 5 · Calibration | **Tap test**, then apply the median. **Visual check loop** tunes the visual offset on its own. **Save** stores both offsets per setup in `localStorage`. | `TapTest`, `analyzeTaps`, `CalibrationStore` |
| 6 · Judgement | **Start scored run** and press Space on each impact. Press H to block the main thread mid-run; your press is still judged from its timestamp. Then **Replay last run** to compare timestamped and frame-time judgement with a simulated hitch. Change calibration between runs: the target times stay fixed. | `JudgementSession`, `replayWithFrames`, `judgeAtFrameTime` |

The header shows the clock source (`output-timestamp` or `latency-estimate`), the measured output delay, and whether the page is cross-origin isolated.
