import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Calibrator, CalibrationStore, clickTrack, type ClickPlayer, type KeyValueStorage } from "../src/index.ts";

function memoryStorage(): KeyValueStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** Plays nothing; heard song time is the timestamp in seconds, so a tap at ms = click * 1000 is dead on. */
function fakePlayer() {
  const p = { started: [] as number[][], stopped: 0, heardAt: (ms: number) => ms / 1000 };
  const player: ClickPlayer = {
    start: async (clicks) => void p.started.push([...clicks]),
    stop: () => void p.stopped++,
    heardAt: (ms) => p.heardAt(ms),
  };
  return { p, player };
}

const make = (extra: Partial<ConstructorParameters<typeof Calibrator>[0]> = {}) => {
  const { p, player } = fakePlayer();
  const store = new CalibrationStore(memoryStorage());
  return { p, store, cal: new Calibrator({ player, store, ...extra }) };
};

/** Tap every click `lateMs` late. */
const tapAll = (cal: Calibrator, lateMs: number) => {
  for (const c of clickTrack(100, 16, 1)) cal.tap(c * 1000 + lateMs);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Calibrator: offsets and setups", () => {
  test("starts on the store's active setup with neutral offsets, unsaved", () => {
    const { cal } = make();
    expect(cal.profile).toMatchObject({ setupId: "default", inputOffsetMs: 0, visualOffsetMs: 0 });
    expect(cal.saved).toBe(false);
  });

  test("rounds offsets and clamps them to ±200 ms", () => {
    const { cal } = make();
    cal.setOffsets({ inputOffsetMs: 12.6 });
    cal.setOffsets({ visualOffsetMs: -950 });
    expect(cal.calibration).toEqual({ inputOffsetMs: 13, visualOffsetMs: -200 });
  });

  test("saves to the setup and reloads it when the setup is chosen again", () => {
    const { cal, store } = make();
    cal.setOffsets({ inputOffsetMs: 40 });
    cal.save();
    expect(cal.saved).toBe(true);
    cal.useSetup("headphones");
    expect(cal.profile).toMatchObject({ setupId: "headphones", inputOffsetMs: 0 });
    expect(store.activeSetup).toBe("headphones");
    cal.useSetup("  ");
    expect(cal.profile).toMatchObject({ setupId: "default", inputOffsetMs: 40 });
  });
});

describe("Calibrator: tap test", () => {
  test("plays 16 clicks at 100 BPM on its own player and takes taps only while running", async () => {
    const { cal, p } = make();
    expect(cal.tap(1000)).toBe(false);
    await cal.startTapTest();
    expect(p.started).toEqual([clickTrack(100, 16, 1)]);
    expect(cal.tapping).toBe(true);
    expect(cal.tap(1000)).toBe(true);
  });

  test("finishes with the taps' median error as the suggested input offset, and keeps the raw record", async () => {
    const { cal, p } = make();
    await cal.startTapTest();
    tapAll(cal, 30);
    const r = cal.finishTapTest()!;
    // The first two taps are warm-up and are not used.
    expect(r.analysis.used).toBe(14);
    expect(r.suggestedInputOffsetMs).toBe(30);
    expect(cal.tapping).toBe(false);
    expect(p.stopped).toBe(1);
    expect(cal.profile.lastTapTest?.taps).toHaveLength(16);
    // The suggestion is only applied on request.
    expect(cal.calibration.inputOffsetMs).toBe(0);
    expect(cal.applySuggestion()).toBe(true);
    expect(cal.calibration.inputOffsetMs).toBe(30);
  });

  test("suggests nothing with fewer than four usable taps", async () => {
    const { cal } = make();
    await cal.startTapTest();
    cal.tap(1000);
    cal.tap(1600);
    expect(cal.finishTapTest()!.suggestedInputOffsetMs).toBeNull();
    expect(cal.applySuggestion()).toBe(false);
  });

  test("clamps the suggestion to the offset limit", async () => {
    const { cal } = make();
    await cal.startTapTest();
    tapAll(cal, 260);
    expect(cal.finishTapTest()!.suggestedInputOffsetMs).toBe(200);
  });

  test("finishes by itself 0.8 s after the last click and reports the result", async () => {
    const done = vi.fn();
    const { cal } = make({ onTapDone: done });
    await cal.startTapTest();
    tapAll(cal, 0);
    const last = clickTrack(100, 16, 1).at(-1)!;
    vi.advanceTimersByTime((last + 0.8) * 1000 - 1);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ suggestedInputOffsetMs: 0 }));
    expect(cal.tapping).toBe(false);
  });

  test("cancel stops the clicks, keeps no result and never reports", async () => {
    const done = vi.fn();
    const { cal, p } = make({ onTapDone: done });
    await cal.startTapTest();
    tapAll(cal, 0);
    cal.cancelTapTest();
    vi.advanceTimersByTime(60_000);
    expect(done).not.toHaveBeenCalled();
    expect(p.stopped).toBe(1);
    expect(cal.lastResult).toBeNull();
    expect(cal.finishTapTest()).toBeNull();
  });
});
