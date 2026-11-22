# Rhythm engine steering

- The audio timeline is the only timing reference. Never judge or schedule from `requestAnimationFrame` time.
- Chart times are seconds in the recording. Player calibration never changes a chart; it only changes how inputs and visuals are mapped onto song time.
- Judge each input from its own event timestamp. The frame that processes it must not change the result.
- Keep `packages/engine` free of app rules (health, damage, visuals). Apps register cue kinds and decide what a judgement means.
- Every engine behaviour in the brief's table has a unit test in `packages/engine/test`.
