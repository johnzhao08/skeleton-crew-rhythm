# Night Lanes (lane game)

A seven-lane rhythm game in the style of BanG Dream, on **"4.35" by sdacfn** ([OpenGameArt](https://opengameart.org/content/435), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), an EDM track at a steady 124 BPM. The game ships the first 66 seconds, mixed to mono with a 2.5 s fade-out, as `public/music/4.35.flac`.

```sh
npm run lanes   # http://localhost:5176
```

- **Play:** notes fall down seven lanes to the judge line. Press **S D F Space J K L**, one key per lane. Hold the key through a hold note and let go at its end. Each press and release is judged from the key event's timestamp. The game grades each note: Perfect within 25 ms, Great within 50 ms, Good within 100 ms, Bad up to the engine's 150 ms hit window, and Miss. A hold takes the worse of its press and release grades. Perfect, Great and Good build combo, while Bad and Miss break it. A run ends with a rank from S to D and a full-combo mark. Stopping early scores only the notes already played.
- **Calibration:** under Setup, the **Tap test** plays 16 clicks; tap any lane key on each and use the suggested input offset, or set either offset by hand. Offsets are saved per setup and locked during a run. The chart's note times never change.
- **Make a chart:** **Record a take** plays the song with a click on each beat. The skeleton's editor (`packages/editor`) snaps each press to the nearest quarter beat and turns presses of a quarter second or more into holds, following the game's settings. Takes add up, with undo, clear and export. **Load a chart** plays an exported chart.
- **Bundled chart:** `src/song.chart.json`, rebuilt by `npm run chart -w @skeleton-crew/lane-game` (needs `ffmpeg`). The skeleton's auto-charter, configured by `autochart` in `src/game.ts`, puts one note on each half-beat that has a drum hit. Kicks go to the middle lanes, snares to the inner lanes and hats to the outer lanes. Every 16 beats it adds a four-beat hold.

**What is in this app:** `src/game.ts` is the game's settings (lanes and keys, holds, grades, ranks, recording and auto-chart options), read by `defineGame` in `packages/game`. Everything else in `src/` draws the screens and forwards input to the skeleton's `Calibrator`, `PlaySession` and `AuthoringSession`.
