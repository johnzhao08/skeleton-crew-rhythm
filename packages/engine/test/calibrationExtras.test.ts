import { describe, expect, test, vi } from "vitest";
import {
  analyzeTaps,
  clickTrack,
  OutputWatcher,
  profileLatencyMismatch,
  suggestVisualOffsetMs,
  TapTest,
  type CalibrationProfile,
  type DeviceEventSource,
  type OutputChange,
  type SongClock,
  type TapTestRecord,
  CalibrationStore,
} from "../src/index.ts";

/** Fake audio context with a mutable output latency. */
function fakeContext(init: { outputLatency?: number; baseLatency?: number } = {}) {
  return { ...init } as { outputLatency?: number; baseLatency?: number };
}

/** Fake mediaDevices that records listeners and can fire "devicechange". */
function fakeDevices() {
  const listeners = new Set<() => void>();
  const source: DeviceEventSource = {
    addEventListener: (_type, fn) => void listeners.add(fn),
    removeEventListener: (_type, fn) => void listeners.delete(fn),
  };
  return { source, listeners, fire: () => [...listeners].forEach((fn) => fn()) };
}

describe("tap analysis warnings", () => {
  test("taps exactly on the clicks give no warnings", () => {
    const clicks = clickTrack(100, 16, 1);
    expect(analyzeTaps(clicks, clicks.slice()).warnings).toEqual([]);
  });

  test("taps 130 ms early warn near-early-edge", () => {
    const clicks = clickTrack(100, 16, 1);
    const a = analyzeTaps(clicks, clicks.map((c) => c - 0.13));
    expect(a.warnings).toContain("near-early-edge");
    expect(a.warnings).not.toContain("near-late-edge");
  });

  test("taps 100 ms early are outside the 40 ms edge band", () => {
    const clicks = clickTrack(100, 16, 1);
    expect(analyzeTaps(clicks, clicks.map((c) => c - 0.1)).warnings).not.toContain("near-early-edge");
  });

  test("the early edge follows a custom earlyLimitMs", () => {
    const clicks = clickTrack(100, 16, 1);
    // window starts at -300 ms, so -130 ms is nowhere near the edge; -280 ms is
    const far = analyzeTaps(clicks, clicks.map((c) => c - 0.13), { earlyLimitMs: 300 });
    const near = analyzeTaps(clicks, clicks.map((c) => c - 0.28), { earlyLimitMs: 300 });
    expect(far.warnings).not.toContain("near-early-edge");
    expect(near.warnings).toContain("near-early-edge");
  });

  test("taps 430 ms late warn near-late-edge", () => {
    const clicks = clickTrack(100, 16, 1);
    const a = analyzeTaps(clicks, clicks.map((c) => c + 0.43));
    expect(a.warnings).toContain("near-late-edge");
    expect(a.warnings).not.toContain("near-early-edge");
  });

  test("taps 390 ms late are outside the 40 ms edge band", () => {
    const clicks = clickTrack(100, 16, 1);
    expect(analyzeTaps(clicks, clicks.map((c) => c + 0.39)).warnings).not.toContain("near-late-edge");
  });

  test("taps alternating 80 ms either side of a 20 ms bias warn wide-spread", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = clicks.map((c, i) => c + 0.02 + (i % 2 === 0 ? 0.08 : -0.08));
    const a = analyzeTaps(clicks, taps);
    expect(a.stdMs).toBeGreaterThan(60);
    expect(a.warnings).toContain("wide-spread");
    expect(a.warnings).not.toContain("near-early-edge");
    expect(a.warnings).not.toContain("near-late-edge");
  });

  test("a tight spread does not warn wide-spread", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = clicks.map((c, i) => c + 0.02 + (i % 2 === 0 ? 0.01 : -0.01));
    expect(analyzeTaps(clicks, taps).warnings).not.toContain("wide-spread");
  });

  test("tapping only every second click does not warn many-unpaired", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = clicks.filter((_, i) => i % 2 === 0);
    expect(taps).toHaveLength(8);
    expect(analyzeTaps(clicks, taps).warnings).not.toContain("many-unpaired");
  });

  test("a second tap 10 ms after each of 16 on-time taps warns many-unpaired", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = [...clicks, ...clicks.map((c) => c + 0.01)].sort((x, y) => x - y);
    expect(taps).toHaveLength(32);
    expect(analyzeTaps(clicks, taps).warnings).toContain("many-unpaired");
  });

  test("exactly 75% of taps paired does not warn many-unpaired", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = [clicks[0]!, clicks[1]!, clicks[2]!, clicks[2]! + 0.01]; // 3 of 4 paired
    expect(analyzeTaps(clicks, taps).warnings).not.toContain("many-unpaired");
  });

  test("fewer than 75% paired with 4 taps warns many-unpaired", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = [clicks[0]!, clicks[0]! + 0.01, clicks[1]!, clicks[1]! + 0.01]; // 2 of 4 paired
    expect(analyzeTaps(clicks, taps).warnings).toContain("many-unpaired");
  });

  test("with fewer than 4 taps many-unpaired is never reported", () => {
    const clicks = clickTrack(100, 16, 1);
    const taps = [clicks[0]!, clicks[0]! + 0.01, clicks[0]! + 0.02]; // 1 of 3 paired
    expect(analyzeTaps(clicks, taps).warnings).not.toContain("many-unpaired");
  });
});

describe("visual calibration", () => {
  // heardAt maps a performance.now ms timestamp straight to song seconds.
  const clock = { heardAt: (ms: number) => ms / 1000 } as unknown as SongClock;
  const clicks = clickTrack(100, 8, 1);

  function tapped(test: TapTest): TapTestRecord {
    clicks.forEach((c) => test.tap(c * 1000));
    return test.record();
  }

  test("record() defaults to audio mode", () => {
    expect(tapped(new TapTest(clock, clicks, 100)).mode).toBe("audio");
  });

  test("record() writes the visual mode given as the fourth argument", () => {
    expect(tapped(new TapTest(clock, clicks, 100, "visual")).mode).toBe("visual");
  });

  test("record() writes an explicit audio mode", () => {
    expect(tapped(new TapTest(clock, clicks, 100, "audio")).mode).toBe("audio");
  });

  test("a saved profile keeps its lastVisualTest record and output latency", () => {
    const record = tapped(new TapTest(clock, clicks, 100, "visual"));
    const data = new Map<string, string>();
    const store = new CalibrationStore({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) });
    const profile: CalibrationProfile = { setupId: "tv", inputOffsetMs: 30, visualOffsetMs: 45, updatedAt: "", lastVisualTest: record, outputLatency: 0.12 };
    store.save(profile);
    const loaded = store.load("tv");
    expect(loaded.lastVisualTest!.mode).toBe("visual");
    expect(loaded.lastVisualTest!.taps).toEqual(record.taps);
    expect(loaded.outputLatency).toBe(0.12);
  });

  test("suggestVisualOffsetMs subtracts the input offset from the visual tap median", () => {
    expect(suggestVisualOffsetMs(75, 30)).toBe(45);
    expect(suggestVisualOffsetMs(10, 30)).toBe(-20);
  });

  test("suggestVisualOffsetMs rounds to whole milliseconds", () => {
    expect(suggestVisualOffsetMs(75.6, 30)).toBe(46);
    expect(suggestVisualOffsetMs(75.4, 30)).toBe(45);
  });

  test("suggestVisualOffsetMs is the median itself when the input offset is zero", () => {
    expect(suggestVisualOffsetMs(52, 0)).toBe(52);
  });
});

describe("OutputWatcher latency", () => {
  test("latency() prefers outputLatency, then baseLatency, then 0", () => {
    expect(new OutputWatcher(fakeContext({ outputLatency: 0.05, baseLatency: 0.01 })).latency()).toBe(0.05);
    expect(new OutputWatcher(fakeContext({ outputLatency: 0, baseLatency: 0.01 })).latency()).toBe(0.01);
    expect(new OutputWatcher(fakeContext({ baseLatency: 0.01 })).latency()).toBe(0.01);
    expect(new OutputWatcher(fakeContext()).latency()).toBe(0);
  });

  test("latency() follows the context as it changes", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    ctx.outputLatency = 0.2;
    expect(w.latency()).toBe(0.2);
  });

  test("check() is silent while latency stays at the baseline", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const fn = vi.fn();
    w.onChange(fn);
    w.check();
    w.check();
    expect(fn).not.toHaveBeenCalled();
  });

  test("check() notifies a latency change with baseline and current values", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const seen: OutputChange[] = [];
    w.onChange((c) => seen.push(c));
    ctx.outputLatency = 0.15;
    w.check();
    expect(seen).toEqual([{ reason: "latency", from: 0.02, to: 0.15 }]);
  });

  test("check() does not repeat the notification while the departure persists", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const fn = vi.fn();
    w.onChange(fn);
    ctx.outputLatency = 0.15;
    w.check();
    w.check();
    ctx.outputLatency = 0.16; // still departed
    w.check();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("a change of exactly the threshold does not notify, more than it does", () => {
    const ctx = fakeContext(); // baseline 0
    const w = new OutputWatcher(ctx);
    const fn = vi.fn();
    w.onChange(fn);
    ctx.outputLatency = 0.02;
    w.check();
    expect(fn).not.toHaveBeenCalled();
    ctx.outputLatency = 0.021;
    w.check();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("a custom threshold applies", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx, { threshold: 0.1 });
    const fn = vi.fn();
    w.onChange(fn);
    ctx.outputLatency = 0.1; // 80 ms away, inside 100 ms
    w.check();
    expect(fn).not.toHaveBeenCalled();
    ctx.outputLatency = 0.2; // 180 ms away
    w.check();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("a new departure notifies again after latency returns within the threshold", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const seen: OutputChange[] = [];
    w.onChange((c) => seen.push(c));
    ctx.outputLatency = 0.15;
    w.check();
    ctx.outputLatency = 0.03; // back within 20 ms of the 0.02 baseline
    w.check();
    expect(seen).toHaveLength(1);
    ctx.outputLatency = 0.3;
    w.check();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual({ reason: "latency", from: 0.02, to: 0.3 });
  });

  test("acknowledge() takes the current latency as the new baseline", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const seen: OutputChange[] = [];
    w.onChange((c) => seen.push(c));
    ctx.outputLatency = 0.15;
    w.check();
    w.acknowledge();
    w.check();
    expect(seen).toHaveLength(1); // 0.15 is now the baseline
    ctx.outputLatency = 0.3;
    w.check();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual({ reason: "latency", from: 0.15, to: 0.3 });
  });

  test("onChange returns an unsubscribe function", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const kept = vi.fn();
    const dropped = vi.fn();
    w.onChange(kept);
    const off = w.onChange(dropped);
    off();
    ctx.outputLatency = 0.2;
    w.check();
    expect(kept).toHaveBeenCalledTimes(1);
    expect(dropped).not.toHaveBeenCalled();
  });

  test("every subscriber is notified", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const a = vi.fn();
    const b = vi.fn();
    w.onChange(a);
    w.onChange(b);
    ctx.outputLatency = 0.2;
    w.check();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });
});

describe("OutputWatcher devicechange", () => {
  test("subscribes to devicechange on the given mediaDevices", () => {
    const dev = fakeDevices();
    new OutputWatcher(fakeContext(), { mediaDevices: dev.source });
    expect(dev.listeners.size).toBe(1);
  });

  test("a devicechange event notifies with the baseline and current latency", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const dev = fakeDevices();
    const w = new OutputWatcher(ctx, { mediaDevices: dev.source });
    const seen: OutputChange[] = [];
    w.onChange((c) => seen.push(c));
    ctx.outputLatency = 0.12;
    dev.fire();
    expect(seen).toEqual([{ reason: "devicechange", from: 0.02, to: 0.12 }]);
  });

  test("devicechange notifies every time, even when latency is unchanged", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const dev = fakeDevices();
    const w = new OutputWatcher(ctx, { mediaDevices: dev.source });
    const fn = vi.fn();
    w.onChange(fn);
    dev.fire();
    dev.fire();
    dev.fire();
    expect(fn).toHaveBeenCalledTimes(3);
    expect(fn.mock.calls[0]![0]).toEqual({ reason: "devicechange", from: 0.02, to: 0.02 });
  });

  test("dispose() removes the devicechange listener", () => {
    const dev = fakeDevices();
    const w = new OutputWatcher(fakeContext(), { mediaDevices: dev.source });
    w.dispose();
    expect(dev.listeners.size).toBe(0);
  });

  test("dispose() drops all subscribers", () => {
    const ctx = fakeContext({ outputLatency: 0.02 });
    const w = new OutputWatcher(ctx);
    const fn = vi.fn();
    w.onChange(fn);
    w.dispose();
    ctx.outputLatency = 0.3;
    w.check();
    expect(fn).not.toHaveBeenCalled();
  });

  test("works without mediaDevices when it is null or omitted", () => {
    for (const options of [{ mediaDevices: null }, {}, undefined]) {
      const ctx = fakeContext({ outputLatency: 0.02 });
      const w = new OutputWatcher(ctx, options);
      const fn = vi.fn();
      w.onChange(fn);
      ctx.outputLatency = 0.2;
      expect(() => w.check()).not.toThrow();
      expect(fn).toHaveBeenCalledTimes(1);
      expect(() => w.dispose()).not.toThrow();
    }
  });
});

describe("profileLatencyMismatch", () => {
  const profile = (outputLatency?: number): CalibrationProfile => ({ ...({} as CalibrationProfile), outputLatency });

  test("is false when the profile has no outputLatency", () => {
    expect(profileLatencyMismatch(profile(), 0.5)).toBe(false);
  });

  test("is false when the latency is within the default 20 ms threshold", () => {
    expect(profileLatencyMismatch(profile(0.05), 0.06)).toBe(false);
    expect(profileLatencyMismatch(profile(0.05), 0.04)).toBe(false);
  });

  test("is true when the latency differs by more than the default threshold", () => {
    expect(profileLatencyMismatch(profile(0.05), 0.1)).toBe(true);
    expect(profileLatencyMismatch(profile(0.1), 0.05)).toBe(true);
  });

  test("honours a custom threshold", () => {
    expect(profileLatencyMismatch(profile(0.05), 0.1, 0.1)).toBe(false);
    expect(profileLatencyMismatch(profile(0.05), 0.2, 0.1)).toBe(true);
  });

  test("a stored latency of 0 is a number and is compared", () => {
    expect(profileLatencyMismatch(profile(0), 0.1)).toBe(true);
    expect(profileLatencyMismatch(profile(0), 0.01)).toBe(false);
  });
});
