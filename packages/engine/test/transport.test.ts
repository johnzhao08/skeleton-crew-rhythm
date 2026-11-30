import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SongClock, SoundScheduler, Transport } from "../src/index.ts";

// ---------------------------------------------------------------------------
// Fakes. The engine may only learn that a node finished through
// addEventListener("ended", fn). The context has no getOutputTimestamp, so the
// clock maps audible time as currentTime − outputLatency.
// ---------------------------------------------------------------------------

class FakeSource {
  buffer: unknown = null;
  startCalls: { when: number; offset: number | undefined }[] = [];
  stopCalls = 0;
  /** The `when` argument of each stop() call (undefined if stop() was called bare). */
  stopWhens: (number | undefined)[] = [];
  private endedListeners: (() => void)[] = [];
  /** When true, stop() fires "ended" synchronously, as a worst case for re-entrancy. */
  endsOnStop = false;

  connect = vi.fn();
  disconnect = vi.fn();

  start(when?: number, offset?: number): void {
    this.startCalls.push({ when: when ?? 0, offset });
  }

  stop(when?: number): void {
    this.stopCalls++;
    this.stopWhens.push(when);
    if (this.endsOnStop) this.fireEnded();
  }

  addEventListener(type: string, fn: () => void): void {
    if (type === "ended") this.endedListeners.push(fn);
  }

  removeEventListener(type: string, fn: () => void): void {
    if (type === "ended") this.endedListeners = this.endedListeners.filter((f) => f !== fn);
  }

  /** Test helper: the audio thread reports the node finished. */
  fireEnded(): void {
    for (const fn of [...this.endedListeners]) fn();
  }
}

type ParamCall =
  | { type: "set"; value: number; time: number }
  | { type: "ramp"; value: number; time: number }
  | { type: "cancel"; time: number };

/** A fake AudioParam that records scheduling calls. It does not simulate the ramps. */
class FakeParam {
  value = 1;
  calls: ParamCall[] = [];

  setValueAtTime(value: number, time: number): this {
    this.calls.push({ type: "set", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.calls.push({ type: "ramp", value, time });
    return this;
  }

  cancelScheduledValues(time: number): this {
    this.calls.push({ type: "cancel", time });
    return this;
  }
}

class FakeCtx {
  currentTime = 50;
  state = "running";
  outputLatency = 0;
  destination = {};
  sources: FakeSource[] = [];
  gains: { gain: FakeParam; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];

  resume(): Promise<void> {
    return Promise.resolve();
  }

  createGain() {
    const node = { gain: new FakeParam(), connect: vi.fn(), disconnect: vi.fn() };
    this.gains.push(node);
    return node;
  }

  createBufferSource(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
}

function fakeBuffer(duration: number, sampleRate = 8000) {
  const length = Math.round(duration * sampleRate);
  return {
    duration,
    length,
    numberOfChannels: 1,
    sampleRate,
    getChannelData: () => new Float32Array(length),
  };
}

/** A fake node returned by a scheduled sound's play(when). */
function fakeNode() {
  let listener: (() => void) | null = null;
  return {
    stop: vi.fn(),
    disconnect: vi.fn(),
    addEventListener: (type: string, fn: () => void) => {
      if (type === "ended") listener = fn;
    },
    fireEnded: () => listener?.(),
  };
}

let ctx: FakeCtx;
let perfMs: number;

/** Moves audio time and the performance timer forward together. */
function advance(seconds: number, onStep?: () => void): void {
  const steps = Math.max(1, Math.round(seconds / 0.01));
  for (let i = 0; i < steps; i++) {
    ctx.currentTime += seconds / steps;
    perfMs += (seconds / steps) * 1000;
    onStep?.();
  }
}

function makeTransport(duration: number | null = 10): Transport {
  const clock = new SongClock(ctx as any, () => perfMs);
  const buffer = duration === null ? null : (fakeBuffer(duration) as any);
  return new Transport(ctx as any, buffer, clock);
}

function record(transport: Transport) {
  const events: { event: string; t: number }[] = [];
  for (const event of ["play", "pause", "seek", "ended"] as const) {
    transport.on(event, (t) => events.push({ event, t }));
  }
  return {
    events,
    count: (event: string) => events.filter((e) => e.event === event).length,
    last: (event: string) => events.filter((e) => e.event === event).at(-1)?.t,
  };
}

/** The transport's gain parameter (the only gain node the transport creates). */
function gainParam(): FakeParam {
  expect(ctx.gains.length).toBeGreaterThan(0);
  return ctx.gains[0]!.gain;
}

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;

beforeEach(() => {
  ctx = new FakeCtx();
  perfMs = 50_000;
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// 1. Playing at or past the end
// ---------------------------------------------------------------------------

describe("Transport: play at or past the end", () => {
  test.each([10, 12])("play(%s) on a 10 s buffer creates no source and stays stopped", async (from) => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(from);
    expect(ctx.sources).toHaveLength(0);
    expect(transport.isPlaying).toBe(false);
    expect(transport.position()).toBe(10);
    expect(rec.count("play")).toBe(0);
  });

  test.each([10, 12])('play(%s) on a 10 s buffer emits "ended" once with 10', async (from) => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(from);
    expect(rec.count("ended")).toBe(1);
    expect(rec.last("ended")).toBe(10);
  });

  test("without a buffer, play(0) runs the clock freely", async () => {
    const transport = makeTransport(null);
    await transport.play(0);
    advance(1);
    expect(transport.isPlaying).toBe(true);
    expect(ctx.sources).toHaveLength(0);
    // startDelay (0.06 s) is allowed to shave a little off the second of travel.
    const pos = transport.position();
    expect(pos).toBeGreaterThan(0.85);
    expect(pos).toBeLessThan(1.05);
  });
});

// ---------------------------------------------------------------------------
// 2. End of track comes from the audio source, not timers
// ---------------------------------------------------------------------------

describe("Transport: end of track", () => {
  test("timers alone never end playback", async () => {
    vi.useFakeTimers();
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    vi.advanceTimersByTime(60_000);
    expect(rec.count("ended")).toBe(0);
    expect(transport.isPlaying).toBe(true);
  });

  test('the source firing "ended" ends the transport once, at the duration', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    expect(ctx.sources).toHaveLength(1);
    ctx.sources[0]!.fireEnded();
    expect(rec.count("ended")).toBe(1);
    expect(rec.last("ended")).toBe(10);
    expect(transport.isPlaying).toBe(false);
    expect(transport.position()).toBe(10);
  });

  test('a repeated "ended" from the same source does not emit twice', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    ctx.sources[0]!.fireEnded();
    ctx.sources[0]!.fireEnded();
    expect(rec.count("ended")).toBe(1);
  });

  test('"ended" from a source stopped by pause() is ignored', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    advance(1);
    transport.pause();
    ctx.sources[0]!.fireEnded();
    expect(rec.count("ended")).toBe(0);
    expect(transport.isPlaying).toBe(false);
  });

  test('"ended" fired synchronously inside stop() during pause() is ignored', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    ctx.sources[0]!.endsOnStop = true;
    advance(1);
    transport.pause();
    expect(rec.count("ended")).toBe(0);
    expect(transport.isPlaying).toBe(false);
  });

  test('"ended" from a source replaced by seek() is ignored and playback continues', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    advance(1);
    await transport.seek(5);
    expect(ctx.sources).toHaveLength(2);
    ctx.sources[0]!.fireEnded();
    expect(rec.count("ended")).toBe(0);
    expect(transport.isPlaying).toBe(true);
  });

  test('"ended" fired synchronously inside stop() during seek() is ignored', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    ctx.sources[0]!.endsOnStop = true;
    advance(1);
    await transport.seek(5);
    expect(rec.count("ended")).toBe(0);
    expect(transport.isPlaying).toBe(true);
  });

  test('after seek(), the new source ending does end the transport', async () => {
    const transport = makeTransport(10);
    const rec = record(transport);
    await transport.play(0);
    await transport.seek(5);
    ctx.sources[1]!.fireEnded();
    expect(rec.count("ended")).toBe(1);
    expect(rec.last("ended")).toBe(10);
    expect(transport.isPlaying).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. Pause freezes at what was heard
// ---------------------------------------------------------------------------

describe("Transport: pause position", () => {
  test("pause() keeps the heard position and does not jump by the output latency", async () => {
    ctx.outputLatency = 0.2;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2);
    const before = transport.position();
    transport.pause();
    expect(transport.isPlaying).toBe(false);
    expect(Math.abs(transport.position() - before)).toBeLessThan(0.001);
  });

  test("the paused position stays frozen while time passes", async () => {
    ctx.outputLatency = 0.2;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2);
    const before = transport.position();
    transport.pause();
    advance(1);
    expect(Math.abs(transport.position() - before)).toBeLessThan(0.001);
  });

  test("play() after pause() starts the new source at the scheduled position at the pause", async () => {
    ctx.outputLatency = 0.2;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2);
    // What had already been sent to the speakers when pause() was called.
    const scheduledAtPause = transport.clock.scheduledPosition();
    transport.pause();
    advance(1);
    await transport.play();
    expect(ctx.sources).toHaveLength(2);
    const start = ctx.sources[1]!.startCalls[0]!;
    expect(start).toBeDefined();
    expect(start.offset).toBeDefined();
    expect(Math.abs(start.offset! - scheduledAtPause)).toBeLessThan(0.001);
  });

  test("the first source starts startDelay (60 ms) after play() is called", async () => {
    const transport = makeTransport(10);
    const t0 = ctx.currentTime;
    await transport.play(0);
    const start = ctx.sources[0]!.startCalls[0]!;
    expect(start.when).toBeCloseTo(t0 + 0.06, 3);
    expect(start.offset ?? 0).toBeCloseTo(0, 6);
  });
});

// ---------------------------------------------------------------------------
// 4. SoundScheduler keeps sounds cancellable until they end
// ---------------------------------------------------------------------------

describe("SoundScheduler: cancelling sounds that are already playing", () => {
  const SOUND_TIME = 1;

  /** Plays the transport, ticks until the sound has been handed to play(), then moves past its start. */
  async function setup() {
    const transport = makeTransport(10);
    const scheduler = new SoundScheduler(transport.clock, { lookahead: 0.15, interval: 25 });
    const node = fakeNode();
    const play = vi.fn((_when: number) => node as any);
    scheduler.setSounds([{ time: SOUND_TIME, play }]);
    await transport.play(0);
    scheduler.start();
    // Tick as the interval would, until the sound has been scheduled.
    advance(1.2, () => scheduler.tick());
    expect(play).toHaveBeenCalledTimes(1);
    const when = play.mock.calls[0]![0];
    // Move audio time beyond the sound's start so it is now audibly playing.
    advance(0.3, () => scheduler.tick());
    expect(ctx.currentTime).toBeGreaterThan(when);
    expect(node.stop).not.toHaveBeenCalled();
    return { transport, scheduler, node, play, when };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
  });

  test("the sound is scheduled at its context time", async () => {
    const { transport, when } = await setup();
    expect(when).toBeCloseTo(transport.clock.contextAtSong(SOUND_TIME), 3);
  });

  test("resync() stops a sound that has started but not ended", async () => {
    const { scheduler, node } = await setup();
    scheduler.resync(0.5);
    expect(node.stop).toHaveBeenCalled();
  });

  test("stop() stops a sound that has started but not ended", async () => {
    const { scheduler, node } = await setup();
    scheduler.stop();
    expect(node.stop).toHaveBeenCalled();
  });

  test('resync() does not stop a node that has fired "ended"', async () => {
    const { scheduler, node } = await setup();
    node.fireEnded();
    scheduler.resync(0.5);
    expect(node.stop).not.toHaveBeenCalled();
  });

  test('stop() does not stop a node that has fired "ended"', async () => {
    const { scheduler, node } = await setup();
    node.fireEnded();
    scheduler.stop();
    expect(node.stop).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 5. Resume continues from what was already sent to the speakers
// ---------------------------------------------------------------------------

describe("Transport: gapless resume", () => {
  const LATENCY = 0.2;

  /** Plays from 0 with 0.2 s output latency, runs 2.2 s, then pauses with no argument. */
  async function pauseAfterRun() {
    ctx.outputLatency = LATENCY;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2.2);
    const heard = transport.position();
    const scheduled = transport.clock.scheduledPosition();
    transport.pause();
    return { transport, heard, scheduled };
  }

  test("the heard and scheduled positions at the pause differ by the output latency", async () => {
    const { heard, scheduled } = await pauseAfterRun();
    expect(Math.abs(scheduled - heard - LATENCY)).toBeLessThan(0.001);
  });

  test("pause() with no argument shows the heard position and stops playing", async () => {
    const { transport, heard } = await pauseAfterRun();
    expect(transport.isPlaying).toBe(false);
    expect(Math.abs(transport.position() - heard)).toBeLessThan(0.001);
  });

  test("play() after pause() starts one output latency after the heard position", async () => {
    const { transport, heard } = await pauseAfterRun();
    advance(1);
    await transport.play();
    const start = ctx.sources[1]!.startCalls[0]!;
    expect(start.offset).toBeDefined();
    expect(Math.abs(start.offset! - (heard + LATENCY))).toBeLessThan(0.001);
  });

  test("the resume offset does not depend on how long the transport stayed paused", async () => {
    const { transport, scheduled } = await pauseAfterRun();
    advance(30);
    await transport.play();
    const start = ctx.sources[1]!.startCalls[0]!;
    expect(Math.abs(start.offset! - scheduled)).toBeLessThan(0.001);
  });

  test("the first position() after resuming is not ahead of the paused position", async () => {
    const { transport, heard } = await pauseAfterRun();
    advance(1);
    await transport.play();
    expect(transport.isPlaying).toBe(true);
    expect(transport.position()).toBeLessThanOrEqual(heard + 0.001);
  });

  test("position() never goes backwards while playing after a resume", async () => {
    const { transport } = await pauseAfterRun();
    advance(1);
    await transport.play();
    let last = transport.position();
    let steps = 0;
    advance(1, () => {
      const p = transport.position();
      expect(p).toBeGreaterThanOrEqual(last - 1e-9);
      last = p;
      steps++;
    });
    expect(steps).toBeGreaterThan(10);
    expect(last).toBeGreaterThan(0);
  });

  test("pause(at) shows `at` and play() starts the new source exactly at `at`", async () => {
    ctx.outputLatency = LATENCY;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2.2);
    transport.pause(3);
    expect(transport.isPlaying).toBe(false);
    expect(transport.position()).toBeCloseTo(3, 9);
    advance(1);
    expect(transport.position()).toBeCloseTo(3, 9);
    await transport.play();
    const start = ctx.sources.at(-1)!.startCalls[0]!;
    expect(start.offset).toBeCloseTo(3, 9);
  });

  test("seek(t) while paused shows t and play() starts the new source exactly at t", async () => {
    ctx.outputLatency = LATENCY;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2.2);
    transport.pause();
    await transport.seek(4);
    expect(transport.position()).toBeCloseTo(4, 9);
    advance(1);
    expect(transport.position()).toBeCloseTo(4, 9);
    await transport.play();
    const start = ctx.sources.at(-1)!.startCalls[0]!;
    expect(start.offset).toBeCloseTo(4, 9);
  });
});

// ---------------------------------------------------------------------------
// 6. Click-free stop and start
// ---------------------------------------------------------------------------

describe("Transport: click-free stop and start", () => {
  test("fadeTime defaults to 0.005 s", () => {
    const transport = makeTransport(10);
    expect(transport.fadeTime).toBe(0.005);
  });

  test("starting a source sets the gain to 0 at the start time and ramps to the level over fadeTime", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    const when = ctx.sources[0]!.startCalls[0]!.when;
    const calls = gainParam().calls;
    const zero = calls.findIndex((c) => c.type === "set" && c.value === 0 && near(c.time, when));
    const ramp = calls.findIndex(
      (c) => c.type === "ramp" && near(c.value, 1) && near(c.time, when + transport.fadeTime),
    );
    expect(zero).toBeGreaterThanOrEqual(0);
    expect(ramp).toBeGreaterThan(zero);
  });

  test("the fade-in ramps to the volume level set before playing", async () => {
    const transport = makeTransport(10);
    transport.volume = 0.5;
    await transport.play(0);
    const when = ctx.sources[0]!.startCalls[0]!.when;
    const ramp = gainParam().calls.find((c) => c.type === "ramp" && near(c.time, when + transport.fadeTime));
    expect(ramp).toBeDefined();
    expect(ramp!.type === "ramp" && ramp!.value).toBeCloseTo(0.5, 9);
  });

  test("the fade-in length follows fadeTime", async () => {
    const transport = makeTransport(10);
    transport.fadeTime = 0.02;
    await transport.play(0);
    const when = ctx.sources[0]!.startCalls[0]!.when;
    const ramp = gainParam().calls.find((c) => c.type === "ramp" && near(c.value, 1));
    expect(ramp).toBeDefined();
    expect(ramp!.time).toBeCloseTo(when + 0.02, 6);
  });

  test("pause() ramps the gain to 0 over fadeTime from the current time", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    transport.pause();
    const after = gainParam().calls.slice(mark);
    const ramp = after.find((c) => c.type === "ramp");
    expect(ramp).toBeDefined();
    expect(ramp!.type === "ramp" && ramp!.value).toBe(0);
    expect(ramp!.time).toBeCloseTo(now + transport.fadeTime, 6);
  });

  test("the fade-out starts from the current level at the current time", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    transport.pause();
    const after = gainParam().calls.slice(mark);
    const rampAt = after.findIndex((c) => c.type === "ramp");
    const anchor = after.slice(0, rampAt).find((c) => c.type === "set" && near(c.time, now));
    expect(anchor).toBeDefined();
    expect(anchor!.type === "set" && anchor!.value).toBeCloseTo(1, 9);
  });

  test("pause() stops the source at currentTime + fadeTime", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const now = ctx.currentTime;
    transport.pause();
    const src = ctx.sources[0]!;
    expect(src.stopCalls).toBeGreaterThanOrEqual(1);
    expect(src.stopWhens.at(-1)).toBeDefined();
    expect(src.stopWhens.at(-1)!).toBeCloseTo(now + transport.fadeTime, 6);
  });

  test("the fade-out and the stop time follow fadeTime", async () => {
    const transport = makeTransport(10);
    transport.fadeTime = 0.05;
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    transport.pause();
    const ramp = gainParam().calls.slice(mark).find((c) => c.type === "ramp");
    expect(ramp!.time).toBeCloseTo(now + 0.05, 6);
    expect(ctx.sources[0]!.stopWhens.at(-1)!).toBeCloseTo(now + 0.05, 6);
  });

  test("seek() while playing fades out and stops the old source at currentTime + fadeTime", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    await transport.seek(5);
    const fadeOut = gainParam()
      .calls.slice(mark)
      .find((c) => c.type === "ramp" && c.value === 0);
    expect(fadeOut).toBeDefined();
    expect(fadeOut!.time).toBeCloseTo(now + transport.fadeTime, 6);
    expect(ctx.sources[0]!.stopWhens.at(-1)).toBeDefined();
    expect(ctx.sources[0]!.stopWhens.at(-1)!).toBeCloseTo(now + transport.fadeTime, 6);
  });

  test("seek() while playing fades the new source in", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    await transport.seek(5);
    const when = ctx.sources[1]!.startCalls[0]!.when;
    const after = gainParam().calls.slice(mark);
    const zero = after.findIndex((c) => c.type === "set" && c.value === 0 && near(c.time, when));
    const ramp = after.findIndex((c) => c.type === "ramp" && near(c.value, 1) && near(c.time, when + transport.fadeTime));
    expect(zero).toBeGreaterThanOrEqual(0);
    expect(ramp).toBeGreaterThan(zero);
  });

  test("play() while already playing fades out and stops the old source at currentTime + fadeTime", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    await transport.play(5);
    const fadeOut = gainParam()
      .calls.slice(mark)
      .find((c) => c.type === "ramp" && c.value === 0);
    expect(fadeOut).toBeDefined();
    expect(fadeOut!.time).toBeCloseTo(now + transport.fadeTime, 6);
    expect(ctx.sources[0]!.stopWhens.at(-1)).toBeDefined();
    expect(ctx.sources[0]!.stopWhens.at(-1)!).toBeCloseTo(now + transport.fadeTime, 6);
  });

  test("setBuffer() while playing fades out and stops the old source at currentTime + fadeTime", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    transport.setBuffer(fakeBuffer(20) as any);
    const fadeOut = gainParam()
      .calls.slice(mark)
      .find((c) => c.type === "ramp" && c.value === 0);
    expect(fadeOut).toBeDefined();
    expect(fadeOut!.time).toBeCloseTo(now + transport.fadeTime, 6);
    expect(ctx.sources[0]!.stopWhens.at(-1)).toBeDefined();
    expect(ctx.sources[0]!.stopWhens.at(-1)!).toBeCloseTo(now + transport.fadeTime, 6);
  });

  test("position() right after pause() is the heard position at the pause call", async () => {
    ctx.outputLatency = 0.2;
    const transport = makeTransport(10);
    transport.fadeTime = 0.05;
    await transport.play(0);
    advance(2);
    const heard = transport.position();
    transport.pause();
    expect(Math.abs(transport.position() - heard)).toBeLessThan(0.001);
  });

  test("setting volume while playing applies the level immediately", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    const mark = gainParam().calls.length;
    const now = ctx.currentTime;
    transport.volume = 0.4;
    const param = gainParam();
    const viaValue = near(param.value, 0.4);
    const viaSchedule = param.calls
      .slice(mark)
      .some((c) => c.type === "set" && near(c.value, 0.4) && c.time <= now + 1e-6);
    expect(viaValue || viaSchedule).toBe(true);
  });

  test("the volume set while playing is the level of the next fade-in", async () => {
    const transport = makeTransport(10);
    await transport.play(0);
    advance(1);
    transport.volume = 0.4;
    transport.pause();
    advance(1);
    const mark = gainParam().calls.length;
    await transport.play();
    const when = ctx.sources[1]!.startCalls[0]!.when;
    const ramp = gainParam()
      .calls.slice(mark)
      .find((c) => c.type === "ramp" && near(c.time, when + transport.fadeTime));
    expect(ramp).toBeDefined();
    expect(ramp!.type === "ramp" && ramp!.value).toBeCloseTo(0.4, 9);
  });
});

// ---------------------------------------------------------------------------
// 7. Smooth end of track
// ---------------------------------------------------------------------------

describe("Transport: smooth end of track", () => {
  const LATENCY = 0.2;
  const DURATION = 10;

  test('"ended" delivered later than the output latency never lets the position pass the duration', async () => {
    ctx.outputLatency = LATENCY;
    const transport = makeTransport(DURATION);
    await transport.play(0);
    while (transport.clock.scheduledPosition() < DURATION - 0.005) advance(0.01);
    let last = transport.position();
    for (let i = 0; i < 40; i++) {
      advance(0.01);
      const p = transport.position();
      expect(p).toBeLessThanOrEqual(DURATION);
      expect(p).toBeGreaterThanOrEqual(last - 1e-9);
      last = p;
    }
    ctx.sources[0]!.fireEnded();
    expect(transport.position()).toBeGreaterThanOrEqual(last - 1e-9);
    expect(transport.position()).toBeLessThanOrEqual(DURATION);
  });

  test('"ended" delivered late does not move the position backwards or restart the tail', async () => {
    ctx.outputLatency = LATENCY;
    const transport = makeTransport(DURATION);
    await transport.play(0);
    while (transport.clock.scheduledPosition() < DURATION - 0.005) advance(0.01);
    // The main thread delivers "ended" 150 ms after the last sample rendered.
    advance(0.15);
    const before = transport.position();
    ctx.sources[0]!.fireEnded();
    expect(transport.position()).toBeGreaterThanOrEqual(before - 1e-6);
    advance(0.06);
    expect(transport.position()).toBeCloseTo(DURATION, 6);
  });

  /** Plays to the point where the last sample is scheduled (heard 9.8) and fires "ended". */
  async function playToEnded() {
    ctx.outputLatency = LATENCY;
    const transport = makeTransport(DURATION);
    const rec = record(transport);
    await transport.play(0);
    // The scheduled position reaches the duration when it is within 1 step of 10.0.
    while (transport.clock.scheduledPosition() < DURATION - 0.005) advance(0.01);
    ctx.sources[0]!.fireEnded();
    return { transport, rec };
  }

  test('"ended" is emitted once with the duration and isPlaying becomes false', async () => {
    const { transport, rec } = await playToEnded();
    expect(rec.count("ended")).toBe(1);
    expect(rec.last("ended")).toBe(DURATION);
    expect(transport.isPlaying).toBe(false);
  });

  test('position() right after "ended" is the heard position, one output latency before the end', async () => {
    const { transport } = await playToEnded();
    expect(Math.abs(transport.position() - (DURATION - LATENCY))).toBeLessThan(0.002);
  });

  test("position() keeps rising with the audio clock after the end", async () => {
    const { transport } = await playToEnded();
    const before = transport.position();
    advance(0.1);
    expect(Math.abs(transport.position() - (before + 0.1))).toBeLessThan(0.002);
    expect(Math.abs(transport.position() - (DURATION - LATENCY + 0.1))).toBeLessThan(0.002);
  });

  test("position() reaches exactly the duration after the tail has played out", async () => {
    const { transport } = await playToEnded();
    advance(0.1);
    advance(0.5);
    expect(transport.position()).toBe(DURATION);
  });

  test("position() stays at the duration afterwards", async () => {
    const { transport } = await playToEnded();
    advance(1);
    expect(transport.position()).toBe(DURATION);
    advance(30);
    expect(transport.position()).toBe(DURATION);
  });

  test("position() never exceeds the duration and never goes backwards through the tail", async () => {
    const { transport } = await playToEnded();
    let last = transport.position();
    advance(1, () => {
      const p = transport.position();
      expect(p).toBeLessThanOrEqual(DURATION);
      expect(p).toBeGreaterThanOrEqual(last - 1e-9);
      // No jump: at most one 10 ms step of audio time between readings.
      expect(p - last).toBeLessThan(0.0105);
      last = p;
    });
  });

  test('"ended" is not emitted again while the tail plays out', async () => {
    const { rec } = await playToEnded();
    advance(2);
    expect(rec.count("ended")).toBe(1);
  });

  test("play() with no argument right after a natural end starts no source, emits ended again, no play", async () => {
    const { transport, rec } = await playToEnded();
    const plays = rec.count("play");
    await transport.play();
    expect(ctx.sources).toHaveLength(1);
    expect(rec.count("ended")).toBe(2);
    expect(rec.count("play")).toBe(plays);
    expect(transport.isPlaying).toBe(false);
  });

  test("play() with no argument after the tail has played out starts no source, emits ended again, no play", async () => {
    const { transport, rec } = await playToEnded();
    advance(1);
    const plays = rec.count("play");
    await transport.play();
    expect(ctx.sources).toHaveLength(1);
    expect(rec.count("ended")).toBe(2);
    expect(rec.last("ended")).toBe(DURATION);
    expect(rec.count("play")).toBe(plays);
    expect(transport.isPlaying).toBe(false);
    expect(transport.position()).toBe(DURATION);
  });
});
