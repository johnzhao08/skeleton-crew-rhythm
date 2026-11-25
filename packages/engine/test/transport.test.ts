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
  private endedListeners: (() => void)[] = [];
  /** When true, stop() fires "ended" synchronously, as a worst case for re-entrancy. */
  endsOnStop = false;

  connect = vi.fn();
  disconnect = vi.fn();

  start(when?: number, offset?: number): void {
    this.startCalls.push({ when: when ?? 0, offset });
  }

  stop(): void {
    this.stopCalls++;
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

class FakeCtx {
  currentTime = 50;
  state = "running";
  outputLatency = 0;
  destination = {};
  sources: FakeSource[] = [];

  resume(): Promise<void> {
    return Promise.resolve();
  }

  createGain() {
    return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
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

  test("play() after pause() starts the new source at the paused position", async () => {
    ctx.outputLatency = 0.2;
    const transport = makeTransport(10);
    await transport.play(0);
    advance(2);
    const before = transport.position();
    transport.pause();
    advance(1);
    await transport.play();
    expect(ctx.sources).toHaveLength(2);
    const start = ctx.sources[1]!.startCalls[0]!;
    expect(start).toBeDefined();
    expect(start.offset).toBeDefined();
    expect(Math.abs(start.offset! - before)).toBeLessThan(0.001);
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
