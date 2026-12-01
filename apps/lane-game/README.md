# Night Lanes (lane game)

A seven-lane rhythm game in the style of BanG Dream, on **"4.35" by sdacfn** ([OpenGameArt](https://opengameart.org/content/435), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), an EDM track at a steady 124 BPM. The game ships the first 66 seconds, mixed to mono with a 2.5 s fade-out, as `public/music/4.35.flac`.

```sh
npm run lanes   # http://localhost:5176
```

- **Play:** notes fall down seven lanes to the judge line. Press **S D F Space J K L**, one key per lane. Hold the key through a hold note and let go at its end. Each press and release is judged from the key event's timestamp. The game grades each note: Perfect within 25 ms, Great within 50 ms, Good within 100 ms, Bad up to the engine's 150 ms hit window, and Miss. A hold takes the worse of its press and release grades. Perfect, Great and Good build combo, while Bad and Miss break it. A run ends with a rank from S to D and a full-combo mark.
- **Calibration:** input and visual offsets under Setup, saved per setup. The chart's note times never change.
- **Make a chart:** **Record a take** plays the song with a click on each beat. The skeleton's editor (`packages/editor`) snaps each press to the nearest quarter beat and turns presses of a quarter second or more into holds, through the game's plugin (`LANE_PLUGIN` in `src/lanes.ts`). Takes add up, with undo, clear and export. **Load a chart** plays an exported chart.
- **Bundled chart:** `src/song.chart.json`, rebuilt by `npm run chart -w @skeleton-crew/lane-game` (needs `ffmpeg`). `autoChart` in `src/autochart.ts` puts one note on each half-beat that has a drum hit. Kicks go to the middle lanes, snares to the inner lanes and hats to the outer lanes. Every 16 beats it adds a four-beat hold.
