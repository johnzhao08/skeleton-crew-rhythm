# Rhythm starter

The smallest game on the skeleton: a chart plays with audio, and F and J presses are graded. Start here to make your own game.

```sh
npm run starter   # http://localhost:5177
```

Press **Play**, then **F** for the left lane and **J** for the right as each note reaches the line. **Esc** stops. Each press shows its grade and signed timing error. The end line shows rank, points, max combo and the count for each grade.

## The files

| File | What it does |
| --- | --- |
| `src/game.ts` | The game's settings: lanes and keys, grade windows, points, ranks. `defineGame` turns them into everything the engine needs. |
| `src/song.ts` | The audio and the chart. The audio is the engine's generated drum loop at 96 BPM, so no file ships. The chart puts one note on each beat after a four-beat count-in, alternating lanes. |
| `src/main.ts` | The screen: it starts a `PlaySession`, forwards key events and draws the lanes. It makes no timing decisions. |
| `test/starter.test.ts` | Checks the chart, the keys and the grade for each timing error. |

## Change a grade window

Open `src/game.ts` and change `withinMs` on a grade. For example, to make perfect easier:

```ts
{ name: "perfect", withinMs: 60, points: 300 },
```

Save, and the dev server reloads with the new window. A press takes the first grade whose window fits its timing error, so keep grades ordered from tightest to widest. The last grade is also the fallback for any accepted hit. Lowering its window does not turn those presses into misses. The engine never counts a press more than 150 ms off as a hit, so a window wider than 150 ms changes nothing. Run `npm test` afterwards: the grade test in `test/starter.test.ts` expects the shipped windows (40, 90 and 150 ms), so update it when you change them on purpose.

## Next steps

- **Your own chart:** edit `starterChart` in `src/song.ts`. Each cue is anchored to a beat marker of the recording, and its `lane` must be one of the lanes in `src/game.ts`.
- **Your own audio and editing:** the boss fight and Night Lanes load a FLAC and use the editor's `AuthoringSession` to record charts from key presses. See `apps/lane-game/src/main.ts`.
- **Calibration:** the starter plays with no calibration offsets. To add a tap test and saved offsets, add the engine's `Calibrator` as both games do, and pass `calibrator.calibration` to `play.start`.
