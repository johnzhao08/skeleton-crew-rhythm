# Test tracks

20-second excerpts, starting at 1:00, mixed to mono 44.1 kHz 16-bit WAV with `ffmpeg -ss 60 -t 20 -ac 1 -ar 44100 -c:a pcm_s16le`.

| File | Track | Artist | Stated tempo | License |
| --- | --- | --- | --- | --- |
| `drama.wav` | Drama | Tricks & Traps | 130 BPM | CC0 1.0 |
| `extended.wav` | Extended | Tricks & Traps | 120 BPM | CC0 1.0 |
| `ripped_apart.wav` | Ripped Apart | Tricks & Traps | 174 BPM | CC0 1.0 |

Source: [Free Rhythm Game Music Pack 2](https://opengameart.org/content/free-rhythm-game-music-pack-2) on OpenGameArt, album "Different Reality". [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The engine's generated percussion track (`src/fixtures/demoTrack.ts`) remains the reference for exact timing, since its onsets are known to the sample.
