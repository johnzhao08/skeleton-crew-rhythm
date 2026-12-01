import { describe, expect, test } from "vitest";
import { compareHitch, JudgementSession, lockCalibration, NEUTRAL_CALIBRATION, PlaySession, type Calibration, type FrameState, type PlayRuntime, type Target } from "../src/index.ts";

const KEYS = { KeyA: "left", KeyD: "right" };

/** A runtime whose heard song time is `now` seconds and whose key events heard at `timestamp / 1000`. */
function fakeRuntime() {
  const log: string[] = [];
  let session: JudgementSession | null = null;
  let cal: Readonly<Calibration> = NEUTRAL_CALIBRATION;
  const rt = {
    now: 0,
    log,
    get running() { return session !== null; },
    get calibration() { return cal; },
    set calibration(c: Calibration) { if (session) throw new Error("locked"); cal = lockCalibration(c); },
    seek: async (t: number) => void log.push(`seek ${t}`),
    play: async () => void log.push("play"),
    pause: () => void log.push("pause"),
    startRun(targets?: readonly Target[]) { session = new JudgementSession(targets ?? [], cal, undefined, { keyLanes: KEYS }); log.push("startRun"); return session; },
    endRun() { const s = session!; s.advance(rt.now + 10); session = null; log.push("endRun"); return s.judgements(); },
    press: (key: string, ts: number) => session?.record(key, ts, ts / 1000) ?? null,
    release: (key: string, ts: number) => session?.release(key, ts, ts / 1000) ?? null,
    frame: (): FrameState => ({ heard: rt.now, visual: rt.now, playing: true, cues: { fired: [], active: [], seeked: false }, judgement: session ? session.advance(rt.now) : null }),
  };
  return rt satisfies PlayRuntime;
}

const targets: Target[] = [
  { id: "a", time: 1, lane: "left" },
  { id: "b", time: 2, lane: "right" },
  { id: "c", time: 3, lane: "left" },
];
const key = (code: string, ms: number, repeat = false) => ({ code, timeStamp: ms, repeat });

describe("PlaySession", () => {
  test("start locks the calibration, seeks to the lead-in, starts the run and plays", async () => {
    const rt = fakeRuntime();
    const play = new PlaySession(rt, KEYS);
    await play.start(targets, { from: 0.5, calibration: { inputOffsetMs: 20, visualOffsetMs: 0 } });
    expect(rt.log).toEqual(["seek 0.5", "startRun", "play"]);
    expect(play.active).toBe(true);
    expect(rt.calibration.inputOffsetMs).toBe(20);
  });

  test("key returns the lane of a game key, records presses while active and skips repeats and other keys", async () => {
    const rt = fakeRuntime();
    const play = new PlaySession(rt, KEYS);
    expect(play.key(key("KeyA", 1000), "down")).toBe("left");
    await play.start(targets, { from: 0 });
    expect(play.key(key("KeyQ", 1000), "down")).toBeNull();
    play.key(key("KeyA", 1010), "down");
    play.key(key("KeyA", 1050, true), "down");
    play.key(key("KeyA", 1100), "up");
    rt.now = 5;
    const { finals } = play.frame();
    expect(finals.find((j) => j.targetId === "a")).toMatchObject({ verdict: "on-time", errorMs: expect.closeTo(10, 6) });
  });

  test("frame reports each final judgement once, and finish adds the rest closed at the song's end", async () => {
    const rt = fakeRuntime();
    const play = new PlaySession(rt, KEYS);
    await play.start(targets, { from: 0 });
    play.key(key("KeyD", 2000), "down");
    rt.now = 2.5;
    expect(play.frame().finals.map((j) => j.targetId)).toEqual(["a", "b"]);
    expect(play.frame().finals).toEqual([]);
    const rest = play.finish();
    expect(rest.map((j) => [j.targetId, j.verdict])).toEqual([["c", "miss"]]);
    expect(play.active).toBe(false);
    expect(rt.log.slice(-2)).toEqual(["endRun", "pause"]);
  });

  test("stop abandons the run: no further judgements, and the record is kept for replay", async () => {
    const rt = fakeRuntime();
    const play = new PlaySession(rt, KEYS, { now: () => 5000 });
    await play.start(targets, { from: 0 });
    play.key(key("KeyA", 1000), "down");
    play.stop();
    expect(play.active).toBe(false);
    expect(play.frame().finals).toEqual([]);
    expect(play.lastRun).toMatchObject({ targets, startMs: 5000, endMs: 5000 });
    expect(play.lastRun!.inputs.map((i) => i.key)).toEqual(["KeyA"]);
  });

  test("calibration cannot change during a run", async () => {
    const rt = fakeRuntime();
    const play = new PlaySession(rt, KEYS);
    await play.start(targets, { from: 0 });
    expect(() => (rt.calibration = NEUTRAL_CALIBRATION)).toThrow();
  });
});

describe("compareHitch", () => {
  test("judges the same timestamped presses identically through a hitch, unlike frame-time judging", () => {
    const presses = [1000, 2000, 3005].map((t, i) => ({ id: i + 1, key: i === 1 ? "KeyD" : "KeyA", timestamp: t, heard: t / 1000 + 0.5 }));
    const run = { targets: targets.map((t) => ({ ...t, time: t.time + 0.5 })), inputs: presses, startMs: 0, endMs: 4000, calibration: NEUTRAL_CALIBRATION };
    const r = compareHitch(run, 300)!;
    expect(r).toMatchObject({ presses: 3, total: 3, identical: 3 });
    expect(r.changed).toBeGreaterThanOrEqual(1);
  });

  test("returns null for a run with no presses", () => {
    expect(compareHitch({ targets, inputs: [], startMs: 0, endMs: 1, calibration: NEUTRAL_CALIBRATION }, 300)).toBeNull();
  });
});
