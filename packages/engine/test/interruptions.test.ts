import { describe, expect, test, vi } from "vitest";
import { CuePlayer, CueTimeline, InterruptionWatcher, type CompiledCue, type InterruptionKind } from "../src/index.ts";

// ---------------------------------------------------------------------------
// Fake event sources
// ---------------------------------------------------------------------------

class FakeDocument {
  visibilityState: "visible" | "hidden" = "visible";
  listeners = new Set<() => void>();
  addEventListener(type: string, fn: () => void): void {
    if (type === "visibilitychange") this.listeners.add(fn);
  }
  removeEventListener(type: string, fn: () => void): void {
    if (type === "visibilitychange") this.listeners.delete(fn);
  }
  /** Change the visibility and fire the event. */
  set(state: "visible" | "hidden"): void {
    this.visibilityState = state;
    for (const fn of [...this.listeners]) fn();
  }
}

class FakeContext {
  state = "running";
  listeners = new Set<() => void>();
  addEventListener(type: string, fn: () => void): void {
    if (type === "statechange") this.listeners.add(fn);
  }
  removeEventListener(type: string, fn: () => void): void {
    if (type === "statechange") this.listeners.delete(fn);
  }
  /** Change the state and fire the event. */
  set(state: string): void {
    this.state = state;
    for (const fn of [...this.listeners]) fn();
  }
}

function watch(doc: FakeDocument | null = new FakeDocument(), ctx: FakeContext | null = new FakeContext()) {
  const watcher = new InterruptionWatcher({ document: doc, ctx });
  const kinds: InterruptionKind[] = [];
  watcher.on((e) => kinds.push(e.kind));
  return { watcher, kinds, doc, ctx };
}

// ---------------------------------------------------------------------------
// InterruptionWatcher
// ---------------------------------------------------------------------------

describe("InterruptionWatcher: events", () => {
  test("visibilitychange emits hidden or visible per the new visibilityState", () => {
    const { kinds, doc } = watch();
    doc!.set("hidden");
    doc!.set("visible");
    doc!.set("hidden");
    expect(kinds).toEqual(["hidden", "visible", "hidden"]);
  });

  test("an event is an object with a kind", () => {
    const { watcher, doc } = watch();
    const seen: unknown[] = [];
    watcher.on((e) => seen.push(e));
    doc!.set("hidden");
    expect(seen).toEqual([{ kind: "hidden" }]);
  });

  test('statechange emits "running" for running and "suspended" for any other state', () => {
    const { kinds, ctx } = watch();
    ctx!.set("suspended");
    ctx!.set("running");
    ctx!.set("interrupted");
    ctx!.set("running");
    ctx!.set("closed");
    expect(kinds).toEqual(["suspended", "running", "suspended", "running", "suspended"]);
  });

  test("the same kind is not emitted twice in a row from one source", () => {
    const { kinds, doc, ctx } = watch();
    doc!.set("hidden");
    doc!.set("hidden");
    ctx!.set("suspended");
    ctx!.set("suspended");
    ctx!.set("interrupted"); // still not running, so still "suspended"
    expect(kinds).toEqual(["hidden", "suspended"]);
  });

  test("a repeated kind is emitted again after the source went the other way", () => {
    const { kinds, ctx } = watch();
    ctx!.set("suspended");
    ctx!.set("running");
    ctx!.set("suspended");
    expect(kinds).toEqual(["suspended", "running", "suspended"]);
  });

  test("the two sources are tracked separately", () => {
    const { kinds, doc, ctx } = watch();
    doc!.set("hidden");
    ctx!.set("suspended");
    doc!.set("visible");
    ctx!.set("running");
    expect(kinds).toEqual(["hidden", "suspended", "visible", "running"]);
  });

  test("every subscriber gets each event, and its unsubscribe function stops delivery", () => {
    const { watcher, doc } = watch();
    const a = vi.fn();
    const b = vi.fn();
    const offA = watcher.on(a);
    watcher.on(b);
    doc!.set("hidden");
    offA();
    doc!.set("visible");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });
});

describe("InterruptionWatcher: interrupted", () => {
  test("false while the page is visible and the context is running", () => {
    expect(watch().watcher.interrupted).toBe(false);
  });

  test("true while hidden, false again when visible", () => {
    const { watcher, doc } = watch();
    doc!.set("hidden");
    expect(watcher.interrupted).toBe(true);
    doc!.set("visible");
    expect(watcher.interrupted).toBe(false);
  });

  test("true while the context is not running", () => {
    const { watcher, ctx } = watch();
    ctx!.set("suspended");
    expect(watcher.interrupted).toBe(true);
    ctx!.set("running");
    expect(watcher.interrupted).toBe(false);
  });

  test("stays true until both sources are fine", () => {
    const { watcher, doc, ctx } = watch();
    doc!.set("hidden");
    ctx!.set("suspended");
    doc!.set("visible");
    expect(watcher.interrupted).toBe(true);
    ctx!.set("running");
    expect(watcher.interrupted).toBe(false);
  });

  test("starts true when the page is already hidden or the context is not running", () => {
    const doc = new FakeDocument();
    doc.visibilityState = "hidden";
    expect(new InterruptionWatcher({ document: doc }).interrupted).toBe(true);
    const ctx = new FakeContext();
    ctx.state = "suspended";
    expect(new InterruptionWatcher({ ctx }).interrupted).toBe(true);
  });
});

describe("InterruptionWatcher: missing sources", () => {
  test.each([
    ["no sources", {}],
    ["null sources", { document: null, ctx: null }],
  ])("%s: never interrupted, dispose is safe", (_name, sources) => {
    const watcher = new InterruptionWatcher(sources);
    expect(watcher.interrupted).toBe(false);
    expect(() => watcher.dispose()).not.toThrow();
  });

  test("with only a document, visibility events still arrive", () => {
    const { kinds, doc } = watch(new FakeDocument(), null);
    doc!.set("hidden");
    expect(kinds).toEqual(["hidden"]);
  });

  test("with only a context, state events still arrive", () => {
    const { kinds, ctx } = watch(null, new FakeContext());
    ctx!.set("suspended");
    expect(kinds).toEqual(["suspended"]);
  });
});

describe("InterruptionWatcher: dispose", () => {
  test("removes the listener from both sources", () => {
    const { watcher, doc, ctx } = watch();
    expect(doc!.listeners.size).toBe(1);
    expect(ctx!.listeners.size).toBe(1);
    watcher.dispose();
    expect(doc!.listeners.size).toBe(0);
    expect(ctx!.listeners.size).toBe(0);
  });

  test("drops all subscribers, even if a source still calls a retained handler", () => {
    const { watcher, kinds, doc } = watch();
    const retained = [...doc!.listeners];
    watcher.dispose();
    doc!.visibilityState = "hidden";
    for (const fn of retained) fn();
    expect(kinds).toEqual([]);
  });

  test("events after dispose reach nobody, and a second dispose is safe", () => {
    const { watcher, kinds, doc, ctx } = watch();
    watcher.dispose();
    doc!.set("hidden");
    ctx!.set("suspended");
    expect(kinds).toEqual([]);
    expect(() => watcher.dispose()).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// CuePlayer.interrupt
// ---------------------------------------------------------------------------

const cue = (id: string, start: number, end = start): CompiledCue => ({
  id, kind: id, track: "main", start, end, instant: start === end, judged: false, beat: NaN, data: {},
});

const timeline = new CueTimeline([cue("fade", 2, 4), cue("accent", 3), cue("boom", 5)]);
/** Ids of the one-shot cues in an update's fired edges. */
const ids = (u: { fired: { cue: { id: string; instant: boolean } }[] }) => u.fired.filter((e) => e.cue.instant).map((e) => e.cue.id);

describe("CuePlayer.interrupt", () => {
  test("makes the next update a seek with nothing fired and the active state rebuilt", () => {
    const p = new CuePlayer(timeline);
    p.update(2.5);
    p.interrupt();
    const u = p.update(3.2);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]); // accent at 3 was crossed during the interruption
    expect(u.active.map((a) => a.cue.id)).toEqual(["fade"]);
    expect(u.active[0]!.progress).toBeCloseTo(0.6);
  });

  test("applies to a tiny forward step and to an update at the same time", () => {
    const small = new CuePlayer(timeline);
    small.update(2.5);
    small.interrupt();
    expect(small.update(2.51).seeked).toBe(true);
    const same = new CuePlayer(timeline);
    same.update(2.5);
    same.interrupt();
    expect(same.update(2.5).seeked).toBe(true);
  });

  test("applies to a huge step even when maxStep is Infinity; without it that step fires", () => {
    const free = new CuePlayer(timeline, { maxStep: Infinity });
    free.update(0);
    expect(ids(free.update(6))).toEqual(["accent", "boom"]);
    const skipped = new CuePlayer(timeline, { maxStep: Infinity });
    skipped.update(0);
    skipped.interrupt();
    const u = skipped.update(6);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
  });

  test("only the next update is a seek; later updates are normal and fire edges", () => {
    const p = new CuePlayer(timeline);
    p.update(2.5);
    p.interrupt();
    p.update(2.6);
    const next = p.update(2.9);
    expect(next.seeked).toBe(false);
    expect(ids(p.update(3.1))).toEqual(["accent"]);
  });

  test("the seek point is inclusive: an edge exactly at the interrupted update fires on the next update", () => {
    const p = new CuePlayer(timeline);
    p.update(2.5);
    p.interrupt();
    expect(p.update(3).fired).toEqual([]);
    expect(ids(p.update(3.1))).toEqual(["accent"]);
  });

  test("several interrupts before one update still cause a single seek", () => {
    const p = new CuePlayer(timeline);
    p.update(2.5);
    p.interrupt();
    p.interrupt();
    expect(p.update(2.6).seeked).toBe(true);
    expect(p.update(2.7).seeked).toBe(false);
  });

  test("before any update it is harmless: the first update is a seek anyway", () => {
    const p = new CuePlayer(timeline);
    expect(() => p.interrupt()).not.toThrow();
    const u = p.update(2.5);
    expect(u.seeked).toBe(true);
    expect(u.fired).toEqual([]);
    expect(p.update(2.6).seeked).toBe(false);
  });
});
