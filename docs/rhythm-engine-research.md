# Rhythm engine timing research

November 21, 2026 · This research supports a Kiroween Skeleton Crew entry: one timing skeleton that powers two distinct desktop apps. It covers research only and makes no implementation decisions beyond the architecture options at the end. Companion to [kiroween-2026-research.md](kiroween-2026-research.md).

**Evidence labels used below**

- **[Code]** comes from reading open-source code at a pinned commit, linked to exact lines.
- **[Docs]** comes from an official statement, patch note or developer interview.
- **[Reported]** comes from third-party reverse engineering or community observation. It is not verified here.
- **[Inference]** is my reasoning from the evidence. It is not a claim about how any product works.

**Pinned sources**

| Project | Commit | Commit date | Code licence |
| --- | --- | --- | --- |
| [ppy/osu](https://github.com/ppy/osu/tree/349866d3724f4d9ff46fdfa08b712214f1280de3) (osu!lazer) | `349866d3` | 2026-11-20 | MIT. Game resources are under a [separate licence](https://github.com/ppy/osu-resources). |
| [ppy/osu-framework](https://github.com/ppy/osu-framework/tree/40e3e14f5df4ad7ef14b104b81b7297316493d75) | `40e3e14f` | 2026-11-18 | MIT |
| [FunkinCrew/Funkin](https://github.com/FunkinCrew/Funkin/tree/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac) | `94ee0f2a` | 2026-11-02 | Apache 2.0 for code. Assets and trademarks are [separate](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/LICENSE.md). |

Geometry Dash, Just Shapes & Beats and Undertale are closed-source. Nothing below describes their internals unless a developer said so, and each claim about them carries a label.

## Key conclusions

1. **The two open engines solve different problems.**
   - Friday Night Funkin' (FNF) treats the music position as the clock and uses OS input timestamps to correct each hit after the fact.
   - osu!lazer builds a layered clock stack. Gameplay time advances in bounded steps that every gameplay object observes. That design pays off for replays, seeking and rewind, which osu! needs and FNF largely does not.
2. **Neither engine timestamps input in the same way.** FNF subtracts how long ago the key was pressed, measured with a native nanosecond timer ([Code](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L3108-L3118)). osu!lazer judges at the gameplay clock's `Time.Current` for the update frame that handles the input ([Code](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/Objects/Drawables/DrawableHitObject.cs#L758-L767)). It relies on a high update rate instead: by default the update loop runs at four times the display refresh rate, capped at 1000 Hz. That default is read from code; the 4 ms granularity it gives on a 60 Hz display is inference.
3. **Both engines keep several separate offset terms and smooth the clock against the audio.** They differ in how:
   - FNF eases its clock toward the music time with exponential easing and snaps back past 65 ms of drift.
   - osu! interpolates with an 80 ms drift-recovery half-life. It falls back to the raw source time past about 33 ms of error.
4. **Both engines suggest an offset from the player's own hit errors.**
   - osu! uses the **median** hit error and damps the suggestion when the player is inconsistent.
   - FNF's calibration screen uses the **mean** of tap differences.
5. **Of the closed games, Geometry Dash is the one with timing claims worth citing.** Official 2.208 notes add "Click Between / On Steps". A bot developer reports a 240 ticks-per-second physics model from decompiled code.
6. **Just Shapes & Beats and Undertale contribute authoring philosophy, not timing internals.**
   - The Just Shapes & Beats developer tapped keys to the beat to place enemies.
   - Undertale was built around composable "bite-sized bullet patterns".
7. **For a two-app Skeleton Crew entry, the most defensible skeleton is a deterministic, audio-anchored timeline.** It would combine a typed event log, timestamped input and replay verification. Two very different apps could share it without either one being a reskin (options A–C below).

## Friday Night Funkin' (official source)

### Clock: music position, eased

- **[Code]** `Conductor.update()` reads `FlxG.sound.music.time`, adds `combinedOffset`, then derives step, beat and measure from a list of tempo changes. It dispatches `onStepHit`, `onBeatHit` and `onMeasureHit` when the integer value changes. [Conductor.hx#L422-L515](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/Conductor.hx#L422-L515)
- **[Code]** The playing state does not feed the raw music time in directly. A source comment says Lime loses precision when reporting the playback position. Within `CONDUCTOR_DRIFT_THRESHOLD = 65` ms, the Conductor eases toward the music time with `1 - exp(-(42 * playbackRate) * elapsed)`. Beyond that, it falls back to a direct update and logs "are you lagging?". [PlayState.hx#L1165-L1187](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L1165-L1187) · [thresholds L717-L731](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L717-L731)
- **[Code]** Within a frame, `getTimeWithDelta()` adds elapsed frame time to the song position. Note rendering uses it: `getNoteY = PIXELS_PER_MS * (getTimeWithDelta() - strumTime) * scrollSpeed`. [Conductor.hx#L523-L526](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/Conductor.hx#L523-L526) · [GRhythmUtil.hx#L122-L126](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/util/GRhythmUtil.hx#L122-L126)
- **[Code]** The instrumental and vocal tracks are compared on each beat. If either track drifts more than `RESYNC_THRESHOLD = 40` ms, both are paused, sought and restarted. [PlayState.hx#L1906-L1921](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L1906-L1921) · [resyncVocals L2724-L2742](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L2724-L2742)

### Offsets

- **[Code]** `combinedOffset = instrumentalOffset + formatOffset + globalOffset`. These are a per-chart offset, an offset for the audio format and the user's offset. [Conductor.hx#L250-L299](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/Conductor.hx#L250-L299)
- **[Code]** For MP3, `formatOffset` is set to `MP3_DELAY_MS = 528 / 44100 * 1000` (about 12 ms). [Constants.hx#L430](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/util/Constants.hx#L430) · [PlayState.hx#L1156-L1163](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L1156-L1163)
- **[Code observation]** An `audioVisualOffset` getter exists, and the doc comment on `update()` says it is applied. At this commit, however, `combinedOffset` excludes it. A repository search found no consumer outside `Conductor.hx` and `Save.hx`. It appears to be defined but not yet applied. That is a useful warning: offset terms that are separate in documentation can quietly diverge in code.

### Input: timestamped events, queued, judged retroactively

- **[Code]** `PreciseInputManager` subscribes to Lime's `onKeyDownPrecise` and `onButtonDownPrecise`, which carry an `Int64` timestamp. `getCurrentTimestamp()` uses Lime's native timer. A source comment says the timer is less precise on standard HTML5 builds and points to COOP/COEP headers. [PreciseInputManager.hx#L100-L161](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/input/PreciseInputManager.hx#L100-L161)
- **[Code]** The key callback "does the minimal possible work". It only pushes the event into `inputPressQueue`. `processInputQueue()` drains the queue once per update, groups hittable notes by lane and picks the first note that is not low priority. [PlayState.hx#L2781-L2796](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L2781-L2796) · [L3023-L3104](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L3023-L3104)
- **[Code]** The judgement subtracts how long ago the key was pressed: `noteDiff = songPosition - note.time - (now - input.timestamp)`. [PlayState.hx#L3108-L3118](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/PlayState.hx#L3108-L3118)
  - **[Inference]** This removes most of the delay before the frame handles the input. It still inherits any error in the eased `songPosition`.

### Scoring and judgement

- **[Code]** The PBOT1 scoring system has these windows: perfect under 5 ms, sick up to 45 ms, good up to 90 ms, bad up to 135 ms, shit up to 160 ms, and a miss beyond 160 ms.
- **[Code]** Score follows a logistic curve, `500 * (1 - 1/(1+exp(-0.08*(|t|-54.99)))) + 9`. A miss scores −100.
- **[Code]** `HIT_WINDOW_MS = 160` also sets the window for missed notes and the culling window. [Scoring.hx#L99-L203](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/play/scoring/Scoring.hx#L99-L203) · [Constants.hx#L361](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/util/Constants.hx#L361)

### Chart data and events

- **[Code]** Tempo changes are stored as `{t, b, bpm, n, d, bt}`: timestamp, beat, BPM, time signature and beat tuplets. Notes are stored as `{t, d, l, k, p}`: time, lane and strumline, hold length, kind and parameters. Events are stored as `{t, e, v}`: time, kind and a JSON value. [SongData.hx#L157-L200](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/data/song/SongData.hx#L157-L200) · [events L677-L720](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/data/song/SongData.hx#L677-L720) · [notes L1047-L1100](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/data/song/SongData.hx#L1047-L1100)
- **[Code]** `SongEventRegistry.queryEvents()` scans events in time order from a cached index and returns every event at or before the current time that has not fired. Event kinds are resolved to handlers that scripts can register, so a song can add new event types without changing the engine. Skipped events have separate handling for seeks. [SongEventRegistry.hx#L137-L171](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/data/event/SongEventRegistry.hx#L137-L171)

### Calibration

- **[Code]** The offset menu runs a local `Conductor` forced to 100 BPM and asks the player to "Press any key to the beat!". It reports the mean of the tap differences and their standard deviation as "consistency". The global offset range is −1500 to 1500 ms. [OffsetMenu.hx#L164-L259](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/ui/options/OffsetMenu.hx#L164-L259) · [L435-L460](https://github.com/FunkinCrew/Funkin/blob/94ee0f2a9386d80e445be39ee2ed4b4a630cfbac/source/funkin/ui/options/OffsetMenu.hx#L435-L460)

## osu!lazer (official source)

### Clock stack

- **[Code]** `FramedBeatmapClock` is documented as "the single source-of-truth for beatmap timing". It composes these layers in order:
  1. `DecouplingFramedClock`
  2. `InterpolatingFramedClock` (`DriftRecoveryHalfLife = 80`)
  3. Platform offset
  4. User global offset
  5. User per-beatmap offset

  [FramedBeatmapClock.cs#L70-L96](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Beatmaps/FramedBeatmapClock.cs#L70-L96)
- **[Code]** The decoupling layer lets time run before 0 and after the track ends. That covers lead-ins and outros without an audio track. [DecouplingFramedClock.cs](https://github.com/ppy/osu-framework/blob/40e3e14f5df4ad7ef14b104b81b7297316493d75/osu.Framework/Timing/DecouplingFramedClock.cs)
- **[Code]** The interpolating layer advances with a stopwatch and damps continuously toward the source time.
  - Each half-life halves the remaining error.
  - When the error exceeds `AllowableErrorMilliseconds` (default about 33.3 ms, scaled by rate), interpolation is bypassed.
  - A source comment explains the purpose: on Windows the audio system reports positions in 5–10 ms intervals.

  [InterpolatingFramedClock.cs#L15-L46](https://github.com/ppy/osu-framework/blob/40e3e14f5df4ad7ef14b104b81b7297316493d75/osu.Framework/Timing/InterpolatingFramedClock.cs#L15-L46) · [L129-L140](https://github.com/ppy/osu-framework/blob/40e3e14f5df4ad7ef14b104b81b7297316493d75/osu.Framework/Timing/InterpolatingFramedClock.cs#L129-L140)
- **[Code]** The platform offset on Windows is +15 ms, or a net −10 ms with experimental WASAPI. Other platforms use 0. The source comment says the reason on Windows is not fully understood. [FramedBeatmapClock.cs#L131-L158](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Beatmaps/FramedBeatmapClock.cs#L131-L158)
- **[Code]** `OffsetCorrectionClock` multiplies its offset by the playback rate. A user offset therefore stays a constant real-time delay at 1.5× or 0.75× speed. [OffsetCorrectionClock.cs#L39-L43](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Screens/Play/OffsetCorrectionClock.cs#L39-L43)
  - **[Inference]** FNF's offsets are added in song time. At this commit they are not rate-adjusted in `combinedOffset`.

### Frame stability: bounded time steps, catch-up, guards

- **[Code]** `FrameStabilityContainer` feeds gameplay children a manual clock.
  - When the target time is more than 1.2 × 16.67 ms away, time advances by at most one 60 fps frame per pass.
  - Passes repeat up to `max_catchup_milliseconds = 10` of CPU time.
  - During frame-stable catch-up, gameplay can observe intermediate times instead of jumping directly to the target. The first update has an explicit direct-seek path, and the catch-up limit can leave gameplay behind the reference clock.

  [FrameStabilityContainer.cs#L106-L123](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/UI/FrameStabilityContainer.cs#L106-L123) · [L254-L279](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/UI/FrameStabilityContainer.cs#L254-L279)
  - The class summary says "a minimum of 50 frames per clock second". The code constant is a 60 fps frame time. The comment and the code differ slightly.
- **[Code]** Outside replays and debug builds, a jump of more than 500 ms from the reference clock is ignored as a probably invalid BASS time. The code links an upstream BASS forum thread. [L161-L182](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/UI/FrameStabilityContainer.cs#L158-L182)

### Judgement, rewind and replay

- **[Code]** `UpdateResult()` returns early while the clock is rewinding. Otherwise it calls `CheckForResult(userTriggered, Time.Current - HitObject.GetEndTime())`. `ApplyResult` stores `RawTime = Time.Current` and the effective gameplay rate. [DrawableHitObject.cs#L726-L767](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/Objects/Drawables/DrawableHitObject.cs#L726-L767)
- **[Code]** `Playfield` keeps a stack of judged entries. When time moves before an entry's `RawTime`, the entry is popped and reverted, newest first. This is what makes seeking and rewinding correct for scoring. [Playfield.cs#L276-L286](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/UI/Playfield.cs#L276-L286)
- **[Code]** `HitWindows.WindowFor` is half the window, so the hittable range is twice that value. A miss is applied automatically once `CanBeHit` fails. Each ruleset defines its own windows. For osu!standard, the GREAT window ranges across difficulty values 80, 50 and 20, and the final value is floored minus 0.5. [HitWindows.cs#L77-L109](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/Scoring/HitWindows.cs#L77-L109) · [OsuHitWindows.cs#L12-L43](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game.Rulesets.Osu/Scoring/OsuHitWindows.cs#L12-L43)
- **[Code]** `ReplayRecorder` writes a frame whenever a key is pressed or released. Between key changes, it writes position frames at up to 60 per second, scaled by the playback rate. [ReplayRecorder.cs#L30-L99](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Rulesets/UI/ReplayRecorder.cs#L30-L99)
- **[Code]** Input handlers are drained into pending inputs once per update frame. `InputManager` adds no separate event timestamp. [InputManager.cs#L545-L565](https://github.com/ppy/osu-framework/blob/40e3e14f5df4ad7ef14b104b81b7297316493d75/osu.Framework/Input/InputManager.cs#L545-L565)
  - **[Code]** The default frame limiter is `Limit2x`. With it, the update rate is four times the refresh rate, capped at `DEFAULT_ACTIVE_HZ = 1000`. [FrameworkConfigManager.cs#L42](https://github.com/ppy/osu-framework/blob/40e3e14f5df4ad7ef14b104b81b7297316493d75/osu.Framework/Configuration/FrameworkConfigManager.cs#L42) · [GameHost.cs#L1335-L1391](https://github.com/ppy/osu-framework/blob/40e3e14f5df4ad7ef14b104b81b7297316493d75/osu.Framework/Platform/GameHost.cs#L1335-L1391)
  - **[Inference]** Judgement time is quantized to the update tick, which is about 4 ms at 60 Hz and 1 ms at 250 Hz or higher. osu! relies on a fast update loop; FNF corrects each hit with its OS timestamp.

### Beat-synced visuals and offset suggestion

- **[Code]** `BeatSyncedContainer` fires `OnNewBeat` with an optional `EarlyActivationMilliseconds`. Its documentation warns that the event itself can fire away from the beat and offers a `MISTIMED_ALLOWANCE` guard. [BeatSyncedContainer.cs#L13-L60](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Graphics/Containers/BeatSyncedContainer.cs#L13-L60)
- **[Code]** The beatmap offset suggestion uses the median hit error from the last play.
  - A note warns when the play has fewer than 50 usable hit events.
  - When unstable rate is 90 or higher, the adjustment is damped by `exp(-0.0116 * (UR - 90))`.

  [BeatmapOffsetControl.cs#L253-L264](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Screens/Play/PlayerSettings/BeatmapOffsetControl.cs#L253-L264) · [L371-L385](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Screens/Play/PlayerSettings/BeatmapOffsetControl.cs#L371-L385)
- **[Code]** The global audio offset suggestion averages `GlobalAudioOffset - AverageHitError` across the session's plays. [SessionAverageHitErrorTracker.cs#L14-L70](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Configuration/SessionAverageHitErrorTracker.cs#L14-L70) · [AudioOffsetAdjustControl.cs#L150-L156](https://github.com/ppy/osu/blob/349866d3724f4d9ff46fdfa08b712214f1280de3/osu.Game/Overlays/Settings/Sections/Audio/AudioOffsetAdjustControl.cs#L150-L156)

## FNF and osu!lazer compared

| Concern | FNF | osu!lazer |
| --- | --- | --- |
| Time source | Music position, eased; snaps past 65 ms | Decoupled track → interpolated (80 ms half-life, ~33 ms bypass) → offsets |
| Input time | OS nanosecond timestamp; latency subtracted at judgement | Update-frame `Time.Current`; update loop up to 1000 Hz |
| Lag or seek | Skipped-note handling flags passed notes; events have their own handling for skips | Bounded sub-steps with a 10 ms catch-up budget; hit objects see every intermediate step |
| Rewind | Not a core feature | Judged-entry stack reverted in reverse order |
| Replay | Not a core feature | Recorder writes a frame on every key change plus 60 Hz position frames |
| Offsets | Chart + format + user (song time) | Platform + global + per-beatmap (global and platform terms rate-adjusted) |
| Calibration | Tap to a 100 BPM beat; mean and standard deviation | Per-map median with unstable-rate damping; session average for the global offset |
| Extensibility | Scripted `{t,e,v}` event kinds; note kinds | Rulesets: separate hit objects, windows and scoring on the same clock |

## Closed-source games: what can be cited

**Geometry Dash** (RobTop Games)

- **[Docs]** Update 2.208 (Steam build dated January 19, 2026) lists "More precise gameplay options: Click Between / On Steps". [SteamDB patch notes](https://steamdb.info/patchnotes/21558586/). SteamDB refused automated fetches, so this wording comes from search excerpts. Check it in a browser before quoting.
- **[Reported]** Community coverage describes the two options:
  - "Click Between Steps" turns on sub-steps so clicks land between default steps, at some performance cost.
  - "Click On Steps" lets each physics step take a click regardless of refresh rate, which helps below 240 Hz.

  [Vortex Gaming](https://vortexgaming.io/en/postdetail/646513)
- **[Reported]** The developer of the Silicate bot describes "RobTop's 240tps cap" and a step-count variable for "how much of a fraction the current dt is to 1/240". The post cites the author's own IDA decompilation of `GJBaseGameLayer::update`. [catflowers.substack.com, June 13, 2025](https://catflowers.substack.com/p/60tps-in-22-is-a-lie)
- **[Reported]** Before 2.208, the unofficial draw-divide mod separated rendering from physics. [matcool/draw-divide](https://github.com/matcool/draw-divide)
- **[Inference]** Geometry Dash is a fixed-step physics game played to music, not a game that judges hits against a beat. Its timing lesson concerns input sampling within a fixed step, which is the same tension as osu!'s update-tick quantization.

**Just Shapes & Beats** (Berzerk Studio)

- **[Docs]** The developer said, "I've created a level editor to help me place the enemy on beat," by "binding a key on my keyboard to a specific enemy, and tapping that key to the beat". He chose to edit every level manually rather than generate levels procedurally. His rules: "it has to follow the music, and the player needs to know what is coming up." [Game Developer, July 19, 2018](https://gamedeveloper.com/design/how-jams-become-levels-in-the-co-op-bullet-hell-musical-i-just-shapes-beats-i-)
- **Unknown.** I found no primary source for the engine, chart format or audio-sync method. The game has no player judgement windows; the player dodges hazards rather than hitting notes.
- **[Inference]** The sound itself only sets the pace. The real requirement is reliable advance warning before each hazard (telegraphing). A dodge game can therefore tolerate more scheduling error than a game that judges hits.

**Undertale** (Toby Fox)

- **[Docs]** Toby Fox said: "I created the battle engine before I made any other aspect of the game." He described it as "a system of bite-sized bullet patterns", inspired by Touhou and WarioWare, in which "when enemies attack together, their bullet patterns combine." [Game Developer, October 30, 2015](https://gamedeveloper.com/design/game-design-deep-dive-i-undertale-i-s-action-based-rpg-battles) · Engine: GameMaker [(Wikipedia)](https://en.wikipedia.org/wiki/Undertale)
- **[Reported]** Community discussion suggests a 30 fps room speed, with timing in frame steps rather than seconds. I found no developer confirmation. [Steam discussion](https://steamcommunity.com/app/391540/discussions/0/487870763312845241)
- **[Inference]** Undertale is relevant here only as a model for composing short pattern units. It offers no evidence about synchronization with music.

## Browser and desktop platform facts that matter

These come from the standards, not from the games. They are listed because the existing plan is browser-first, possibly inside a desktop shell.

- `AudioContext.currentTime` advances on the audio hardware clock. `getOutputTimestamp()` returns a pair of times, `{contextTime, performanceTime}`, that maps audio time to `performance.now()`. `baseLatency` and `outputLatency` estimate the delay from scheduling to the speaker. Support for `outputLatency` varies, so the engine should detect it and fall back to user calibration. [W3C Web Audio API](https://www.w3.org/TR/webaudio/#AudioContext) · [MDN getOutputTimestamp](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp)
- `KeyboardEvent.timeStamp` is a high-resolution timestamp on the same timeline as `performance.now()`. This is the browser equivalent of FNF's precise input timestamp. Browsers coarsen the timer unless the page is cross-origin isolated. That matches the COOP/COEP comment in FNF's source. [MDN Event.timeStamp](https://developer.mozilla.org/en-US/docs/Web/API/Event/timeStamp) · [web.dev COOP/COEP](https://web.dev/articles/coop-coep)
- **[Inference]** A browser engine can therefore do what FNF does. It can convert each key event's timestamp into song time through the audio timestamp pair, without waiting for the next `requestAnimationFrame`. It can also schedule audio sample-accurately with `AudioBufferSourceNode.start(when)`.

## Architecture options for two distinct apps

Skeleton Crew needs one reusable skeleton and two separate working apps ([rules](https://kiroween.devpost.com/rules)). The bar the user set: sophistication must come from architecture that both apps actually exercise. Every option below shares these layers:

- `TimeSource`: hardware audio clock, smoothed as in osu!, with an offset stack (platform, user, content), each term rate-aware.
- `TempoMap`: FNF-style tempo changes with beat, time signature and tuplets; converts both ways between milliseconds and beats.
- `InputTimeline`: OS or DOM event timestamps converted to song time at arrival.
- `EventLog`: typed `{t, kind, value}` records with handlers registered by each app.

The two apps share these layers and differ in their rules and presentation.

### A. Deterministic, replay-first simulation (osu! and Geometry Dash lineage)

- **Skeleton**
  - A fixed-step simulation, such as 1 kHz or 240 Hz, driven by `TimeSource`. Steps are bounded like osu!'s frame stability, so a stall never skips a step.
  - Inputs become timestamped commands placed at their exact sub-step.
  - Judgements are pushed to a stack that can be reverted.
  - A replay is the input log plus the content hash.
- **App 1: haunted-organ lane game.** The player hits against judgement windows. It shows a hit-error histogram and an offset suggestion: median with dispersion damping, as in osu!.
- **App 2: dodge-to-the-beat survival.** Telegraphed hazards are composed from short pattern units, in the Just Shapes & Beats and Undertale spirit. It has no hit windows; collisions are resolved in the fixed-step simulation.
- **Shared proof.**
  - Rewinding and scrubbing reverts judgements and hazard collisions identically.
  - A recorded run replays bit-identically in both apps.
  - A Kiro hook runs golden-replay tests on save.
- **Cost.** It is the most to build. It is justified only if rewind and replay appear in the demo.

### B. Timestamp-corrected conductor and chart compiler (FNF lineage, simplest that stays rigorous)

- **Skeleton**
  - The smoothed audio clock plus event-timestamp correction: `diff = songTime(event.timeStamp) - note.t`.
  - A chart compiler turns beat-addressed authoring into absolute milliseconds through `TempoMap`, then validates it: overlapping notes, events past the end, BPM-change edges.
  - The scripted event registry is copied from FNF.
- **App 1: rhythm game.** It judges hits with a logistic score curve.
- **App 2: tap-to-author recorder.** It is Just Shapes & Beats' "tap a key to the beat" workflow made into a tool. Taps are captured at timestamp precision, snapped to a chosen beat division, and the result is exported as the chart App 1 plays. The recorder doubles as a calibration screen that reports mean and standard deviation, as in FNF.
- **Shared proof.** A chart authored in App 2 plays in App 1 with measured error shown. The authoring and judging paths share the same timestamp math.
- **Risk.** Judges may read an editor plus a player as one product. The recorder needs its own audience, such as musicians or teachers, to count as a distinct app.

### C. Cue-timeline runtime for non-game timing, plus a game

- **Skeleton:** the same timing core as B, plus a seekable cue timeline. On a seek, reconstruct active cue state at the destination and schedule future cues. Suppress one-shot side effects during reconstruction. For example, show a fade halfway through when seeking into it, then fire its upcoming accent at the intended downbeat. Use lookahead for audio and render visual state from the current song position. [Web Audio scheduling guide](https://web.dev/articles/audio-scheduling)
- **App 1: séance metronome or stage-cue runner.** A non-game tool fires light, sound and caption cues on a tempo map. Its views measure drift and latency. This links to the Rewind Kit idea in the companion file.
- **App 2: rhythm game.** It runs on the same cue runtime.
- **Shared proof.**
  - Measured audio and visual drift is shown live in both apps.
  - The same chart drives cues in one app and judgements in the other.
  - Seeking mid-show behaves correctly in both.
- **Strength.** It gives the clearest two-different-apps story. The sophistication is visible in measurements rather than claimed.

**Recommendation.** **A** is the richest architecture if the demo leads with rewind and replay. **C** is the strongest Skeleton Crew narrative for roughly the same core effort as B. Avoid claiming any Geometry Dash, Just Shapes & Beats or Undertale internals in the write-up beyond the developer quotes above. Avoid reusing their names or look; FNF assets and trademarks are not covered by its Apache licence.

## Open questions to verify early

- Measure `outputLatency` and `getOutputTimestamp()` behaviour in the target desktop shell (Electron, Tauri or a plain browser) on macOS and Windows.
- Measure timestamp resolution on the target browsers. Consider cross-origin isolation if the default precision proves insufficient for the intended judgement windows.
- Decide whether rate changes (practice slow-down) are in scope. If they are, adopt osu!'s rate-adjusted offsets from the start.
