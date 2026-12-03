# Night Lanes (lane game)

A seven-lane rhythm game in the style of BanG Dream. It opens on a song menu, and each song has its own color theme:

- **"4.35" by sdacfn** ([OpenGameArt](https://opengameart.org/content/435), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), 124 BPM, in the Night theme. The first 66 seconds, as `public/music/4.35.flac`.
- **"Drama" by Tricks & Traps** ([Free Rhythm Game Music Pack 2](https://opengameart.org/content/free-rhythm-game-music-pack-2), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), 130 BPM, in the Ember theme. 66 seconds from 0:20, as `public/music/drama.flac`.

Both are mixed to mono with a 2.5 s fade-out. Themes live in `src/themes.ts`; the canvas and CSS both read the active one.

```sh
npm run lanes   # http://localhost:5176
```

- **Play:** notes fall down seven lanes to the judge line. Press **S D F Space J K L**, one key per lane. Hold the key through a hold note and let go at its end. Each press and release is judged from the key event's timestamp. The game grades each note: Perfect within 25 ms, Great within 50 ms, Good within 100 ms, Bad up to the engine's 150 ms hit window, and Miss. A hold takes the worse of its press and release grades. Perfect, Great and Good build combo, while Bad and Miss break it. A run ends with a rank from S to D and a full-combo mark. Stopping early scores only the notes already played.
- **Calibration:** in its own Calibration panel, the **Tap test** plays 16 clicks; tap any lane key on each and use the suggested input offset, or set either offset by hand. Offsets are saved per setup and locked during a run. The chart's note times never change.
- **Custom:** the third menu card. Pick 4.35 or Drama, or choose your own audio file (up to 50 MB, 10 s to 10 min; it is decoded in the browser and never uploaded anywhere), pick one of four color themes (Night, Ember, Aurora, Frost; the choice is remembered), then record a chart and play it.
- **Make a chart:** on the Custom screen, **Record a take** plays the song with a click on each beat. The skeleton's editor (`packages/editor`) snaps each press to the nearest quarter beat and turns presses of a quarter second or more into holds, following the game's settings. Takes add up, with undo, clear and export. **Import** loads an exported chart as the draft on the chosen song, ready to play, add takes to or export again. A chart made for another song, or for the boss fight, is refused with a note saying which song it needs. Bundled songs always play their own charts. After playing a Custom chart, **Edit chart** on the results screen goes back to the Custom screen with the draft.
- **Bundled charts:** `src/song.chart.json` and `src/drama.chart.json`, rebuilt by `npm run chart -w @skeleton-crew/lane-game` (needs `ffmpeg`). The skeleton's auto-charter, configured by `autochart` in `src/game.ts`, puts one note on each half-beat that has a drum hit. Kicks go to the middle lanes, snares to the inner lanes and hats to the outer lanes. Every 16 beats it adds a four-beat hold.

**What is in this app:** `src/game.ts` is the game's settings (lanes and keys, holds, grades, ranks, recording and auto-chart options), read by `defineGame` in `packages/game`. Everything else in `src/` draws the screens and forwards input to the skeleton's `Calibrator`, `PlaySession` and `AuthoringSession`.
