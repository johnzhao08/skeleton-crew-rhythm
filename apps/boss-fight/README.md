# The Drum Lich (boss fight)

A rhythm boss fight on **"The 9th Circle" by Joth** ([OpenGameArt](https://opengameart.org/content/the-9th-circle), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), an industrial, dubstep-leaning track made for a Halloween music contest. The boss winds up two beats before each attack, and the attack lands on the beat. Parry each one to turn it back on the boss.

The game ships the first 66 seconds of the song, mixed to mono with a 2.5 s fade-out, as `public/music/the-9th-circle.flac`. FLAC decodes to the same frames in every browser; MP3 can shift by its encoder padding.

```sh
npm run game   # http://localhost:5175
```

## How to win and how you are scored

- **Objective: survive the song.** The fight always runs to the end of the 66-second clip. If you still have health when it ends, you win and the Drum Lich bursts apart. If your health reaches 0 first, you lose there. You do not need to empty the lich's health to win.
- **Score: damage you reflect.** Each slam in the bundled encounter carries 8 damage (slams you author default to 15). An on-time parry (within 50 ms) reflects all of it onto the lich, an early or late parry (within 150 ms) reflects half, and a miss puts all of it on you. You start with 100 health, so 13 bundled slams missed ends the fight. The large DMG number beside the lich is your running score. The end screen shows it out of the most you could reflect (every slam parried on time).
- **Grade: only on a win.** A won fight gets a letter from the share of damage reflected: S at 95%, then A+, A, A− and B+, B, B− in 5% steps down to 65%, and C+ for any other win. A lost or stopped fight has no grade.

## Features

- **Calibration:** run the **Tap test** (tap Space on 16 clicks), apply the suggested input offset, and fine-tune either offset by hand. **Save** stores them for this setup in `localStorage`. The offsets are locked while a fight runs. The chart line under the arena shows the slam times from the chart; calibration never changes them.
- **Fight:** each attack comes from one side: kicks from below, hi-hats from above, snares from the left and right in turn. Parry with the matching arrow key or W, A, S, D; a press in the wrong direction does not count. The lich hops to each attack's side; when it cannot get there in time, a piece splits off as the windup starts and throws the attack, so every attack travels for at least 60% of its windup. Each parry shows ON TIME, EARLY or LATE with its signed error, judged from the key event's timestamp. An on-time parry reflects the whole slam onto the boss, an early or late parry reflects half, and a miss lands the slam on you. See [How to win and how you are scored](#how-to-win-and-how-you-are-scored).
- **Author attacks:** under Setup, **Record a take** plays the song; each direction key adds an attack from that side. The skeleton's editor (`packages/editor`) snaps each press to a drum hit within 100 ms, else to the nearest quarter beat, and the fight's settings (`src/game.ts`, read by `defineGame` in `packages/game`) add the windup two beats earlier. Takes add up; **Undo take**, **Clear** and **Export chart** work on the draft. **Use another song** authors on your own audio file. The authored chart is ready to fight straight away.
- **Charts:** the bundled encounter (`src/encounter.chart.json`, rebuilt by `npm run encounter -w @skeleton-crew/boss-fight`, which needs `ffmpeg`) puts 88 attacks on the song's beats, getting denser through each section. **Load a chart** plays an exported chart on its song when that song is loaded, else on the fight's song. Its `slam` cues are the attacks and its `warning` cues are the windups. Slams in the older single `parry` lane take any direction key.
- **Replay with a simulated render hitch:** after a fight, this replays the same timestamped presses with and without a stalled frame. Timestamp judgement gives identical results. Frame-time judgement shows what would change.

**What is in this app:** `src/game.ts` is the fight's settings (four direction lanes and their keys, a two-beat windup, parry and glance grades, health and damage), read by `defineGame` in `packages/game`. Everything else in `src/` draws the screens and forwards input to the skeleton's `Calibrator`, `PlaySession` and `AuthoringSession`. `scripts/build-encounter.ts` holds the bundled encounter's attack patterns.
