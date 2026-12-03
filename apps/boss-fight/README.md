# Boss fights: the Drum Star and the Phantom Maestro

Rhythm boss fights on two songs. The app opens on a menu: pick a boss with a click, Left/Right or A/D, then click it again or press Enter. Each boss winds up two beats before each attack, and the attack lands on the beat. Parry each one to turn it back on the boss. You are the same orange block in both fights; each boss brings its own colour.

## Bosses and music

- **The Drum Star** (purple, 88 slams at about 120 BPM) fights to **"The 9th Circle" by Joth** ([OpenGameArt](https://opengameart.org/content/the-9th-circle), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), an industrial, dubstep-leaning track made for a Halloween music contest. The game ships the first 66 seconds, mixed to mono with a 2.5 s fade-out, as `public/music/the-9th-circle.flac`.
- **The Phantom Maestro** (green, 128 slams at about 161 BPM) is a ghost conductor whose bone baton rises through each windup and snaps down on the slam. It rests during the song's quiet break from 57 s to 71 s. Music:

  "Ghostpocalypse - 7 Master" Kevin MacLeod (incompetech.com)
  Licensed under Creative Commons: By Attribution 4.0 License
  https://creativecommons.org/licenses/by/4.0/

  The licence comes from [incompetech's FAQ](https://incompetech.com/music/royalty-free/faq.html) and its catalogue entry (ISRC USUAN1100662). Changes: the game ships the first 112 s as `public/music/ghostpocalypse-master.flac`, mixed to mono at 44.1 kHz and faded out from 109.5 s. The credit shows in Setup, under Credits.

FLAC decodes to the same frames in every browser; MP3 can shift by its encoder padding.

```sh
npm run game   # http://localhost:5175
```

## How to win and how you are scored

- **Objective: survive the song.** The fight always runs to the end of the clip (66 s for the Drum Star, 112 s for the maestro). If you still have health when it ends, you win and the boss bursts apart. If your health reaches 0 first, you lose there. You do not need to empty the boss's health to win.
- **Score: damage you reflect.** Each slam in the bundled encounter carries 8 damage (slams you author default to 15). An on-time parry (within 50 ms) reflects all of it onto the boss, an early or late parry (within 150 ms) reflects half, and a miss puts all of it on you. You start with 100 health, so 13 bundled slams missed ends the fight. The large DMG number at the top right is your running score. The end screen shows it out of the most you could reflect (every slam parried on time).
- **Grade: only on a win.** A won fight gets a letter from the share of damage reflected: S at 95%, then A+, A, A− and B+, B, B− in 5% steps down to 65%, and C+ for any other win. A lost or stopped fight has no grade.

## Features

- **Menu and Setup:** the menu is the only screen with the **Calibration**, **Author attacks** and **Setup** buttons. Each opens its own panel, one at a time: Calibration holds the tap test and offsets, Author attacks records takes, and Setup lists the keys, the lag test and the music and font credits. All of them work on the boss selected on the menu. The title and end cards have a **Menu** button, and Escape goes back too.
- **Calibration:** run the **Tap test** (tap Space on 16 clicks), apply the suggested input offset, and fine-tune either offset by hand. **Save** stores them for this setup in `localStorage`. The offsets are locked while a fight runs. The chart line under the arena shows the slam times from the chart; calibration never changes them.
- **Fight:** each attack comes from one side: kicks from below, hi-hats from above, snares from the left and right in turn. Parry with the matching arrow key or W, A, S, D; a press in the wrong direction does not count. The boss hops to each attack's side; when it cannot get there in time, a piece splits off as the windup starts and throws the attack, so every attack travels for at least 60% of its windup. Each parry shows ON TIME, EARLY or LATE with its signed error, judged from the key event's timestamp. An on-time parry reflects the whole slam onto the boss, an early or late parry reflects half, and a miss lands the slam on you. See [How to win and how you are scored](#how-to-win-and-how-you-are-scored).
- **Author attacks:** in the Author attacks panel, **Record a take** plays the song; each direction key adds an attack from that side. The skeleton's editor (`packages/editor`) snaps each press to a drum hit within 100 ms, else to the nearest quarter beat, and the fight's settings (`src/game.ts`, read by `defineGame` in `packages/game`) add the windup two beats earlier. Takes add up; **Undo take**, **Clear** and **Export chart** work on the draft. **Import chart** loads an exported chart as the draft on the chosen song, ready to fight, add takes to or export again. A chart made for another song, or for Night Lanes, is refused with a note saying which song it needs. **Use another song** authors on your own audio file. The authored chart is ready to fight straight away. After that fight, **Edit attacks** on the end card goes back to this screen with the draft.
- **Charts:** each boss has a bundled encounter (`src/encounter.chart.json` and `src/maestro.chart.json`, rebuilt by `npm run encounter -w @skeleton-crew/boss-fight -- star` or `-- maestro`, which needs `ffmpeg`). Attacks land on detected drum hits near the beats and get denser through each section. The maestro build passes the engine's `tempoHint: 160`, since the beat tracker otherwise locks near 108 BPM. Each boss always fights its own encounter; charts you record under **Author attacks** are fought from there. A chart's `slam` cues are the attacks and its `warning` cues are the windups.
- **Lag test:** after a fight, this replays your last fight as if the game froze for a moment just before your first press. Your results stay the same, because each press counts from when you pressed, not when the screen drew it. It also shows how many results would have changed if the game judged by screen updates instead.

**What is in this app:** `src/game.ts` is the fight's settings (four direction lanes and their keys, a two-beat windup, parry and glance grades, health and damage), read by `defineGame` in `packages/game`. `src/bosses.ts` lists the bosses with their songs, credits, charts and colour themes, and `src/screens.ts` holds the screen flow (Setup is allowed only on the menu). `src/maestro.ts` draws the Phantom Maestro. Everything else in `src/` draws the screens and forwards input to the skeleton's `Calibrator`, `PlaySession` and `AuthoringSession`. `scripts/build-encounter.ts` holds both bundled encounters' attack patterns.
