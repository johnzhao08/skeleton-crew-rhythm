# The Drum Lich (boss fight)

A rhythm boss fight on **"The 9th Circle" by Joth** ([OpenGameArt](https://opengameart.org/content/the-9th-circle), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), an industrial, dubstep-leaning track made for a Halloween music contest. The boss winds up two beats before each attack, and the attack lands on the beat. Parry each one to turn it back on the boss.

The game ships the first 66 seconds of the song, mixed to mono with a 2.5 s fade-out, as `public/music/the-9th-circle.flac`. FLAC decodes to the same frames in every browser; MP3 can shift by its encoder padding.

```sh
npm run game   # http://localhost:5175
```

- **Calibration:** run the **Tap test** (tap Space on 16 clicks), apply the suggested input offset, and fine-tune either offset by hand. **Save** stores them for this setup in `localStorage`. The offsets are locked while a fight runs. The chart line under the arena shows the slam times from the chart; calibration never changes them.
- **Fight:** each attack comes from one side: kicks from below, hi-hats from above, snares from the left and right in turn. Parry with the matching arrow key or W, A, S, D; a press in the wrong direction does not count. Charts from the editor that use the single `parry` lane take any direction key. Each parry shows ON TIME, EARLY or LATE with its signed error, judged from the key event's timestamp. An on-time parry reflects the whole slam onto the boss, an early or late parry reflects half, and a miss lands the slam on you. The fight always runs to the end of the song: if you are still standing when it ends, the Drum Lich bursts apart. If your health runs out first, your block shatters and the fight ends there.
- **Charts:** the bundled encounter (`src/encounter.chart.json`, rebuilt by `npm run encounter -w @skeleton-crew/boss-fight`, which needs `ffmpeg`) puts 88 attacks on the song's beats, getting denser through each section. **Load chart from the editor** plays any chart exported from the cue editor: a chart made on the editor's demo track plays the demo track, and any other chart plays the song. Its `slam` cues are the attacks and its `warning` cues are the windups.
- **Replay with a simulated render hitch:** after a fight, this replays the same timestamped presses with and without a stalled frame. Timestamp judgement gives identical results. Frame-time judgement shows what would change.
