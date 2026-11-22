import { describe, expect, test } from "vitest";
import { ClockMapper, SongClock, type AudioClockLike } from "../src/clock/clock.ts";

/** A fake audio context: context time = perf/1000 − 0.2, speaker 30 ms behind. */
function fakeCtx(perf: { now: number }, jitter = 0, withTimestamp = true): AudioClockLike {
  let k = 0;
  return {
    get currentTime() {
      return perf.now / 1000 - 0.2;
    },
    outputLatency: 0.03,
    getOutputTimestamp: withTimestamp
      ? () => {
          const j = ((k++ % 5) - 2) * jitter;
          return { contextTime: perf.now / 1000 - 0.2 - 0.03 + j, performanceTime: perf.now };
        }
      : undefined,
  };
}

describe("ClockMapper", () => {
  test("maps timestamps to audible context time despite jitter", () => {
    const perf = { now: 10_000 };
    const ctx = fakeCtx(perf, 0.003);
    const m = new ClockMapper(ctx, () => perf.now);
    for (let i = 0; i < 40; i++) {
      perf.now += 16;
      m.sample();
    }
    expect(m.audibleContextTime(perf.now)).toBeCloseTo(perf.now / 1000 - 0.23, 6);
    expect(m.outputDelay()).toBeCloseTo(0.03, 6);
  });

  test("falls back to outputLatency without getOutputTimestamp", () => {
    const perf = { now: 5000 };
    const m = new ClockMapper(fakeCtx(perf, 0, false), () => perf.now);
    m.sample();
    expect(m.source).toBe("latency-estimate");
    expect(m.audibleContextTime(perf.now)).toBeCloseTo(4.8 - 0.03, 9);
  });
});

describe("SongClock", () => {
  test("heard song time trails the scheduled position by the output delay", () => {
    const perf = { now: 10_000 };
    const ctx = fakeCtx(perf);
    const clock = new SongClock(ctx, () => perf.now);
    clock.start(12, ctx.currentTime); // song 12 s renders now
    perf.now += 1000;
    clock.mapper.sample();
    expect(clock.scheduledPosition()).toBeCloseTo(13, 9);
    expect(clock.heard()).toBeCloseTo(13 - 0.03, 6);
    // An event 50 ms ago is mapped from its own timestamp.
    expect(clock.heardAt(perf.now - 50)).toBeCloseTo(13 - 0.08, 6);
    expect(clock.contextAtSong(13)).toBeCloseTo(ctx.currentTime, 9);
  });

  test("holds position while stopped", () => {
    const perf = { now: 0 };
    const clock = new SongClock(fakeCtx(perf), () => perf.now);
    clock.stop(4.2);
    perf.now += 500;
    expect(clock.heard()).toBe(4.2);
  });
});
