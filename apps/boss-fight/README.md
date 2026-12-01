# The Drum Lich (boss fight)

A rhythm boss fight on the demo track. The boss winds up two beats before each slam, and the slam lands on a snare. Parry on the snare to turn the slam back on the boss.

```sh
npm run game   # http://localhost:5175
```

- **Calibration:** run the **Tap test** (tap Space on 16 clicks), apply the suggested input offset, and fine-tune either offset by hand. **Save** stores them for this setup in `localStorage`. The offsets are locked while a fight runs. The chart line under the arena shows the slam times from the chart; calibration never changes them.
- **Fight:** each attack comes from one side: kicks from below, hi-hats from above, snares from the left and right in turn. Parry with the matching arrow key or W, A, S, D; a press in the wrong direction does not count. Charts from the editor that use the single `parry` lane take any direction key. Each parry shows ON TIME, EARLY or LATE with its signed error, judged from the key event's timestamp. An on-time parry reflects the whole slam onto the boss, an early or late parry reflects half, and a miss lands the slam on you.
- **Charts:** the bundled encounter (`src/encounter.chart.json`, rebuilt by `npm run encounter -w @skeleton-crew/boss-fight`) puts 11 slams on the snares, starting at 3.44 s and including the one at 12.384 s. **Load chart from the editor** plays any chart exported from the cue editor for the demo track: its `slam` cues are the attacks and its `warning` cues are the windups.
- **Replay with a simulated render hitch:** after a fight, this replays the same timestamped presses with and without a stalled frame. Timestamp judgement gives identical results. Frame-time judgement shows what would change.
