import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  InterruptionWatcher, JudgementSession, RhythmRuntime, SongClock,
  type CompiledChart, type CompiledCue, type FrameState, type Judgement, type RuntimeOptions,
} from "../src/index.ts";

// Fakes in the approach of transport.test.ts. The context has no getOutputTimestamp,
// so the clock maps audible time as currentTime − outputLatency.
class FakeSource {
  private ended: (() => void)[] = [];
  buffer: unknown = null;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
  addEventListener = (type: string, fn: () => void) => { if (type === "ended") this.ended.push(fn); };
  fireEnded = () => this.ended.forEach((fn) => fn());
}

const fakeParam = () => ({ value: 1, setValueAtTime() { return this; }, linearRampToValueAtTime() { return this; }, cancelScheduledValues() { return this; } });

/** One event type; `fire` calls the registered listeners. */
class Emitter {
  listeners = new Set<() => void>();
  constructor(private readonly type: string) {}
  addEventListener(type: string, fn: () => void): void { if (type === this.type) this.listeners.add(fn); }
  removeEventListener(type: string, fn: () => void): void { if (type === this.type) this.listeners.delete(fn); }
  protected fire(): void { for (const fn of [...this.listeners]) fn(); }
}

class FakeCtx extends Emitter {
  currentTime = 50;
  state = "running";
  outputLatency = 0.02;
  destination = {};
  sources: FakeSource[] = [];
  constructor() { super("statechange"); }
  resume(): Promise<void> { return Promise.resolve(); }
  createGain() { return { gain: fakeParam(), connect: vi.fn(), disconnect: vi.fn() }; }
  createBufferSource(): FakeSource { const s = new FakeSource(); this.sources.push(s); return s; }
  setState(state: string): void { this.state = state; this.fire(); }
}

class FakeDocument extends Emitter {
  visibilityState: "visible" | "hidden" = "visible";
  constructor() { super("visibilitychange"); }
  set(state: "visible" | "hidden"): void { this.visibilityState = state; this.fire(); }
}

const fakeBuffer = (duration: number) => ({
  duration, length: Math.round(duration * 8000), numberOfChannels: 1, sampleRate: 8000,
  getChannelData: () => new Float32Array(Math.round(duration * 8000)),
});

let ctx: FakeCtx;
let perfMs: number;
const resetWorld = () => { ctx = new FakeCtx(); perfMs = 50_000; };

/** A main-thread freeze: time passes and no timer or frame runs. */
const freeze = (seconds: number) => { ctx.currentTime += seconds; perfMs += seconds * 1000; };

/** Moves audio time, the performance timer and the fake setInterval clock forward together. */
function advance(seconds: number, onStep?: () => void): void {
  const steps = Math.max(1, Math.round(seconds / 0.01));
  for (let i = 0; i < steps; i++) {
    freeze(seconds / steps);
    vi.advanceTimersByTime((seconds / steps) * 1000);
    onStep?.();
  }
}

const makeRuntime = (options: RuntimeOptions = {}): RhythmRuntime =>
  new RhythmRuntime(ctx as any, { buffer: fakeBuffer(10) as any, clock: new SongClock(ctx as any, () => perfMs), ...options });

const cue = (id: string, start: number, extra: Partial<CompiledCue> = {}): CompiledCue => ({
  id, kind: "hit", track: "main", start, end: start, instant: true, judged: false, beat: NaN, data: {}, ...extra,
});

const chartOf = (cues: CompiledCue[]): CompiledChart =>
  ({ chart: {}, grid: null, bars: null, cues, byId: new Map(cues.map((c) => [c.id, c])), issues: [], ok: true }) as unknown as CompiledChart;

/** Every sound the runtime asks to play, with the context time it was asked for. */
function soundLog() {
  const plays: { id: string; when: number }[] = [];
  const soundFor = (c: CompiledCue) => (when: number) => {
    plays.push({ id: c.id, when });
    return { stop: vi.fn(), disconnect: vi.fn(), addEventListener: vi.fn() } as any;
  };
  return { plays, soundFor, ids: () => plays.map((p) => p.id) };
}

function record(rt: RhythmRuntime) {
  const events: { name: string; e: unknown }[] = [];
  for (const name of ["ended", "interrupted", "resumed"] as const) rt.on(name, (e) => events.push({ name, e }));
  return { events, ofName: (n: string) => events.filter((x) => x.name === n) };
}

const firedIds = (f: FrameState) => f.cues.fired.filter((e) => e.cue.instant).map((e) => e.cue.id);

beforeEach(() => { vi.useFakeTimers(); resetWorld(); });
afterEach(() => vi.useRealTimers());

describe("RhythmRuntime: setup", () => {
  test("owns a transport on the given clock and buffer; defaults are neutral and idle", () => {
    const clock = new SongClock(ctx as any, () => perfMs);
    const rt = new RhythmRuntime(ctx as any, { buffer: fakeBuffer(10) as any, clock });
    expect(rt.clock).toBe(clock);
    expect(rt.transport.clock).toBe(clock);
    expect(rt.transport.duration).toBe(10);
    expect(rt.calibration).toEqual({ inputOffsetMs: 0, visualOffsetMs: 0 });
    expect([rt.running, rt.soundsRunning, rt.compiled]).toEqual([false, false, null]);
  });

  test("frame() before play samples the mapper once, reports not playing, and has no judgement", () => {
    const rt = makeRuntime();
    const sample = vi.spyOn(rt.clock.mapper, "sample");
    const f = rt.frame();
    expect(sample).toHaveBeenCalledTimes(1);
    expect([f.playing, f.heard, f.judgement, f.cues.fired, f.cues.active]).toEqual([false, 0, null, [], []]);
  });

  test("setChart stores the chart; a null soundFor result gets no sound; setChart(null) clears everything", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    const chart = chartOf([cue("quiet", 0.5), cue("loud", 0.6)]);
    rt.setChart(chart, (c) => (c.id === "quiet" ? null : log.soundFor(c)));
    expect(rt.compiled).toBe(chart);
    await rt.play(0);
    advance(1);
    expect(log.ids()).toEqual(["loud"]);
    rt.setChart(null);
    expect(rt.compiled).toBeNull();
    expect(rt.frame().cues.active).toEqual([]);
    expect(firedIds(rt.frame())).toEqual([]);
  });
});

describe("RhythmRuntime: sounds and cue edges", () => {
  test("a one-shot sound plays once at contextAtSong(start); its start edge fires once", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("boom", 1)]), log.soundFor);
    await rt.play(0);
    expect(rt.soundsRunning).toBe(true);
    const fired: string[] = [];
    advance(2.5, () => fired.push(...firedIds(rt.frame())));
    expect(log.plays).toHaveLength(1);
    expect(log.plays[0]!.id).toBe("boom");
    expect(log.plays[0]!.when).toBeCloseTo(rt.clock.contextAtSong(1), 6);
    expect(fired).toEqual(["boom"]);
  });

  test("play(from) plays no sound and fires no edge for cues before from", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("old", 1), cue("new", 3.5)]), log.soundFor);
    await rt.play(3);
    const fired: string[] = [];
    advance(1.5, () => fired.push(...firedIds(rt.frame())));
    expect(log.ids()).toEqual(["new"]);
    expect(fired).toEqual(["new"]);
  });

  test("play(from) plays no sound for a cue inside the start-delay pre-roll before from", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    const from = 3;
    rt.setChart(chartOf([cue("pre", from - rt.transport.startDelay / 2), cue("on", from + 0.2)]), log.soundFor);
    await rt.play(from);
    const fired: string[] = [];
    advance(1, () => fired.push(...firedIds(rt.frame())));
    expect(log.ids()).toEqual(["on"]);
    expect(fired).toEqual(["on"]);
  });

  test("a cue exactly at the play position still fires once", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("at", 3)]), log.soundFor);
    await rt.play(3);
    const fired: string[] = [];
    advance(0.5, () => fired.push(...firedIds(rt.frame())));
    expect(fired).toEqual(["at"]);
  });
});

describe("RhythmRuntime: seek", () => {
  test("after seek(t) earlier sounds stay silent, later ones play, and the next frame fires nothing", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("a", 1), cue("b", 3), cue("c", 4.2), cue("d", 5)]), log.soundFor);
    await rt.play(0);
    advance(0.3, () => rt.frame());
    await rt.seek(4);
    const first = rt.frame();
    expect(first.cues.seeked).toBe(true);
    expect(first.cues.fired).toEqual([]);
    const fired: string[] = [];
    advance(1.5, () => fired.push(...firedIds(rt.frame())));
    expect(log.ids()).toEqual(["c", "d"]);
    expect(fired).toEqual(["c", "d"]);
    expect(log.plays[0]!.when).toBeCloseTo(rt.clock.contextAtSong(4.2), 6);
  });

  test("seeking while paused moves the position, starts no scheduler and plays no sound", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("b", 3)]), log.soundFor);
    await rt.seek(2.9);
    advance(1);
    expect([rt.transport.isPlaying, rt.soundsRunning, log.plays]).toEqual([false, false, []]);
    expect(rt.frame().heard).toBeCloseTo(2.9, 9);
  });

  test("a 3 s freeze with no interruption fires the crossed edges in the next frame", async () => {
    const rt = makeRuntime();
    rt.setChart(chartOf([cue("boom", 1.5), cue("later", 2.5), cue("far", 9)]));
    await rt.play(0);
    advance(0.5, () => rt.frame());
    freeze(3);
    const f = rt.frame();
    expect(f.cues.seeked).toBe(false);
    expect(firedIds(f)).toEqual(["boom", "later"]);
  });
});

describe("RhythmRuntime: interruptions", () => {
  function interrupted(options: RuntimeOptions = {}) {
    const doc = new FakeDocument();
    const rt = makeRuntime({ interruptions: new InterruptionWatcher({ document: doc, ctx }), ...options });
    return { doc, rt, rec: record(rt) };
  }

  test("hidden then visible: the next frame is a seek that fires nothing for crossed cues", async () => {
    const { doc, rt, rec } = interrupted();
    rt.setChart(chartOf([cue("boom", 2)]));
    await rt.play(0);
    advance(1, () => rt.frame());
    doc.set("hidden");
    freeze(2);
    doc.set("visible");
    const f = rt.frame();
    expect(f.heard).toBeGreaterThan(2);
    expect(f.cues.seeked).toBe(true);
    expect(f.cues.fired).toEqual([]);
    advance(0.2);
    expect(rt.frame().cues.seeked).toBe(false);
    expect(rec.events).toEqual([{ name: "interrupted", e: { paused: false } }, { name: "resumed", e: {} }]);
  });

  test("with pauseOnInterrupt, hidden pauses and emits interrupted {paused:true}; visible emits resumed {}", async () => {
    const { doc, rt, rec } = interrupted({ pauseOnInterrupt: true });
    await rt.play(0);
    advance(0.5);
    doc.set("hidden");
    expect([rt.transport.isPlaying, rt.soundsRunning]).toEqual([false, false]);
    expect(rec.events).toEqual([{ name: "interrupted", e: { paused: true } }]);
    doc.set("visible");
    expect(rec.events[1]).toEqual({ name: "resumed", e: {} });
  });

  test("a context statechange to suspended behaves like hidden, and running like visible", async () => {
    const { rt, rec } = interrupted();
    rt.setChart(chartOf([cue("boom", 2)]));
    await rt.play(0);
    advance(1, () => rt.frame());
    ctx.setState("suspended");
    freeze(2);
    ctx.setState("running");
    const f = rt.frame();
    expect([f.cues.seeked, f.cues.fired]).toEqual([true, []]);
    expect(rec.events).toEqual([{ name: "interrupted", e: { paused: false } }, { name: "resumed", e: {} }]);
  });

  test("resumed waits until nothing interrupts: visible alone is not enough while suspended", async () => {
    const { doc, rt, rec } = interrupted();
    await rt.play(0);
    doc.set("hidden");
    ctx.setState("suspended");
    doc.set("visible");
    expect(rec.ofName("resumed")).toEqual([]);
    ctx.setState("running");
    expect(rec.ofName("resumed")).toEqual([{ name: "resumed", e: {} }]);
  });
});

describe("RhythmRuntime: end of playback", () => {
  test.each([10, 12])("play(%s) on a 10 s buffer leaves the scheduler stopped and emits ended once", async (from) => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("a", 5)]), log.soundFor);
    const rec = record(rt);
    await rt.play(from);
    expect([rt.soundsRunning, rt.transport.isPlaying]).toEqual([false, false]);
    expect(rec.events).toEqual([{ name: "ended", e: {} }]);
    advance(1);
    expect(log.plays).toEqual([]);
  });

  test("when the source finishes playing, sounds stop and ended is emitted; unsubscribe works", async () => {
    const rt = makeRuntime();
    const rec = record(rt);
    await rt.play(9);
    expect(rt.soundsRunning).toBe(true);
    advance(1);
    ctx.sources[0]!.fireEnded();
    expect(rt.soundsRunning).toBe(false);
    expect(rec.events).toEqual([{ name: "ended", e: {} }]);
  });
});

// Targets at 1, 2, 3 s; "k" pressed 25 ms after target 1 and 105 ms after target 2 (heard time).
// 8 ms steps keep those moments off step boundaries. A frame every `frameEvery` steps; null = one at the end.
async function scoredRun(options: RuntimeOptions = {}, frameEvery: number | null = 2) {
  resetWorld();
  const rt = makeRuntime(options);
  rt.setChart(chartOf([cue("j1", 1, { judged: true }), cue("j2", 2, { judged: true }), cue("j3", 3, { judged: true })]));
  rt.startRun();
  await rt.play(0);
  const presses = [1.025, 2.105];
  const frames: FrameState[] = [];
  let next = 0;
  for (let n = 1; n <= 400; n++) {
    ctx.currentTime += 0.008;
    perfMs += 8;
    vi.advanceTimersByTime(8);
    if (frameEvery !== null && n % frameEvery === 0) frames.push(rt.frame());
    if (next < presses.length && rt.clock.heardAt(perfMs) >= presses[next]!) {
      rt.press("k", perfMs);
      next++;
    }
    if (next === presses.length && rt.clock.heardAt(perfMs) > 2.4) break;
  }
  const last = rt.frame();
  frames.push(last);
  return { rt, frames, last, judgements: rt.endRun() };
}

const summary = (js: Judgement[]) =>
  js.map((j) => ({ id: j.targetId, verdict: j.verdict, errorMs: Number.isNaN(j.errorMs) ? null : Math.round(j.errorMs * 1000) / 1000 }));

describe("RhythmRuntime: scored runs", () => {
  test("startRun locks the calibration until endRun", () => {
    const rt = makeRuntime();
    rt.setChart(chartOf([cue("j1", 1, { judged: true })]));
    expect(rt.startRun()).toBeInstanceOf(JudgementSession);
    expect(rt.running).toBe(true);
    expect(() => { rt.calibration = { inputOffsetMs: 30, visualOffsetMs: 0 }; }).toThrow(Error);
    expect(rt.calibration).toEqual({ inputOffsetMs: 0, visualOffsetMs: 0 });
    rt.endRun();
    expect(rt.running).toBe(false);
    rt.calibration = { inputOffsetMs: 30, visualOffsetMs: 10 };
    expect(rt.calibration).toEqual({ inputOffsetMs: 30, visualOffsetMs: 10 });
  });

  test("startRun throws without a chart or targets, or while a run is active; explicit targets need no chart", () => {
    const rt = makeRuntime();
    expect([rt.press("k", perfMs), rt.release("k", perfMs)]).toEqual([null, null]);
    expect(() => rt.startRun()).toThrow(Error);
    rt.startRun([{ id: "t", time: 1 }]);
    expect(() => rt.startRun([{ id: "u", time: 2 }])).toThrow(Error);
    expect(rt.endRun().map((j) => j.targetId)).toEqual(["t"]);
    rt.setChart(chartOf([cue("j1", 1, { judged: true })]));
    expect(() => rt.startRun()).not.toThrow();
  });

  test("press records the heard time at its own timestamp, not when it was processed", async () => {
    const rt = makeRuntime();
    rt.startRun([{ id: "t", time: 1 }]);
    await rt.play(0);
    advance(1, () => rt.frame());
    const stamp = perfMs - 100;
    const raw = rt.press("k", stamp, "lane-a")!;
    expect([raw.key, raw.timestamp, raw.lane]).toEqual(["k", stamp, "lane-a"]);
    expect(raw.heard).toBeCloseTo(rt.clock.heardAt(stamp), 9);
    expect(rt.clock.heard() - raw.heard).toBeCloseTo(0.1, 6);
    const rel = rt.release("k", perfMs - 50)!;
    expect(rel.type).toBe("release");
    expect(rel.heard).toBeCloseTo(rt.clock.heardAt(perfMs - 50), 9);
  });

  test("judgements come out of frame().judgement and endRun()", async () => {
    const { rt, frames, judgements } = await scoredRun();
    expect(frames.every((f) => f.judgement !== null)).toBe(true);
    const added = frames.flatMap((f) => f.judgement!.added);
    expect(added.find((j) => j.targetId === "j1")).toMatchObject({ verdict: "on-time" });
    expect(added.find((j) => j.targetId === "j2")).toMatchObject({ verdict: "late" });
    expect(judgements.map((j) => [j.targetId, j.verdict])).toEqual([["j1", "on-time"], ["j2", "late"], ["j3", "miss"]]);
    expect(Math.abs(judgements[0]!.errorMs - 29)).toBeLessThan(5);
    expect(Math.abs(judgements[1]!.errorMs - 109)).toBeLessThan(5);
    expect(rt.frame().judgement).toBeNull();
  });

  test("judgements are identical with frames every 16 ms and with one frame at the end", async () => {
    const withFrames = await scoredRun({}, 2);
    const without = await scoredRun({}, null);
    expect(summary(without.judgements)).toEqual(summary(withFrames.judgements));
    expect(summary(withFrames.judgements).map((j) => j.verdict)).toEqual(["on-time", "late", "miss"]);
  });

  test("visual offset changes frame().visual but not judgements; input offset the reverse", async () => {
    const base = await scoredRun();
    const visual = await scoredRun({ calibration: { inputOffsetMs: 0, visualOffsetMs: 80 } });
    const input = await scoredRun({ calibration: { inputOffsetMs: 40, visualOffsetMs: 0 } });
    expect(base.last.visual - base.last.heard).toBeCloseTo(0, 6);
    expect(visual.last.visual - visual.last.heard).toBeCloseTo(0.08, 6);
    expect(summary(visual.judgements)).toEqual(summary(base.judgements));
    expect(input.last.visual - input.last.heard).toBeCloseTo(0, 6);
    // A tap that registers 40 ms late is moved 40 ms earlier.
    for (const i of [0, 1]) expect(summary(input.judgements)[i]!.errorMs!).toBeCloseTo(summary(base.judgements)[i]!.errorMs! - 40, 3);
  });
});

describe("RhythmRuntime: setChart while playing", () => {
  test("keeps the position and does not fire a cue placed exactly at the current position", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("old", 0.3)]), log.soundFor);
    await rt.play(0);
    advance(1, () => rt.frame());
    const here = rt.frame().visual;
    const heardBefore = rt.transport.position();
    rt.setChart(chartOf([cue("here", here), cue("ahead", here + 0.5)]), log.soundFor);
    expect(rt.transport.isPlaying).toBe(true);
    expect(rt.transport.position()).toBeCloseTo(heardBefore, 9);
    const fired: string[] = [];
    advance(1, () => fired.push(...firedIds(rt.frame())));
    expect(fired).toEqual(["ahead"]);
    expect(log.ids().filter((id) => id === "ahead")).toEqual(["ahead"]);
    expect(rt.soundsRunning).toBe(true);
  });
});

describe("RhythmRuntime: dispose", () => {
  function disposable() {
    const doc = new FakeDocument();
    const watcher = new InterruptionWatcher({ document: doc, ctx });
    const rt = makeRuntime({ interruptions: watcher, pauseOnInterrupt: true });
    return { doc, watcher, rt, rec: record(rt) };
  }

  test("pauses, stops sounds, and emits nothing afterwards", async () => {
    const { doc, rt, rec } = disposable();
    const log = soundLog();
    rt.setChart(chartOf([cue("a", 5)]), log.soundFor);
    await rt.play(0);
    advance(0.2);
    rt.dispose();
    expect([rt.transport.isPlaying, rt.soundsRunning]).toEqual([false, false]);
    doc.set("hidden");
    doc.set("visible");
    ctx.setState("suspended");
    ctx.sources[0]!.fireEnded();
    advance(6);
    expect(rec.events).toEqual([]);
    expect(log.plays).toEqual([]);
  });

  test("leaves a watcher it did not create alive; disposing it removes its listeners", () => {
    const { doc, watcher, rt } = disposable();
    rt.dispose();
    const seen = vi.fn();
    watcher.on(seen);
    doc.set("hidden");
    expect(seen).toHaveBeenCalledTimes(1);
    expect([doc.listeners.size, ctx.listeners.size]).toEqual([1, 1]);
    watcher.dispose();
    expect([doc.listeners.size, ctx.listeners.size]).toEqual([0, 0]);
  });
});

describe("RhythmRuntime: start-delay edge cases", () => {
  test("setChart during the start delay does not schedule a sound before the play position", async () => {
    const rt = makeRuntime();
    const log = soundLog();
    rt.setChart(chartOf([cue("on", 3.2)]), log.soundFor);
    await rt.play(3);
    rt.setChart(chartOf([cue("pre", 3 - rt.transport.startDelay / 2), cue("on", 3.2)]), log.soundFor);
    advance(1, () => rt.frame());
    expect(log.ids()).toEqual(["on"]);
  });

  test("the first frame after play at the end reports seeked", async () => {
    const rt = makeRuntime();
    rt.setChart(chartOf([cue("a", 5)]), soundLog().soundFor);
    await rt.play(10);
    expect(rt.frame().cues.seeked).toBe(true);
  });

  test("a delayed first frame after play reports the seek alone and fires the crossed cue on the next frame", async () => {
    const rt = makeRuntime();
    rt.setChart(chartOf([cue("c", 0.5)]), soundLog().soundFor);
    await rt.play(0);
    advance(1);
    const first = rt.frame();
    expect(first.cues.seeked).toBe(true);
    expect(firedIds(first)).toEqual([]);
    expect(firedIds(rt.frame())).toEqual(["c"]);
  });
});
