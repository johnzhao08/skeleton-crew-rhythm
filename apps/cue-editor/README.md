# Cue Editor

Author cues against a recording, preview them, and export a chart that names the recording it was made for.

```sh
npm run editor   # http://localhost:5174
```

1. **Load demo track** (original percussion, 100 → 128 BPM, snare at 12.384 s) or open your own audio. The editor analyses it and shows suggested beats (top lane) and onsets (bottom lane).
2. Tick **Click beats** or **Click onsets** and play (P or Space) to audition the markers. Click a marker to select it; nudge it with ←/→, delete it with Del, or add one at the playhead with B or O.
3. Select the snare onset at 12.384 s and click **Slam on onset + warning**. The slam is a judged parry cue on that onset, and its warning starts two beats earlier on the beat map. Moving the onset moves both.
4. **Fade on marker** adds a lighting fade on the selected beat or onset. **Flash at playhead** (F) places a cue at an exact time; **Snap to onset** or **Snap to beat** then moves the selected cue onto the nearest marker.
5. **Example lighting sequence** builds a standalone set of fades on the beat map. Select a fade and click **Seek into it**: the preview shows the fade's level at that point straight away, and one-shots skipped by the seek do not fire.
6. **Export chart** saves `<track>.chart.json` with the recording's name, SHA-256, and duration. **Import chart** warns when the loaded audio is a different recording.

The boss fight (`npm run game`) plays charts exported here: slams are its attacks and warnings are its windups.
