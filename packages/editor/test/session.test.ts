import { compileChart, NEUTRAL_CALIBRATION, serializeChart, type Calibration, type CompiledChart, type SoundFor } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { AuthoringSession, type TakeRuntime, type Track } from "../src/index.ts";
import { beat, chart, onset, plugin } from "./helpers.ts";

const track = (name = "song.wav"): Track => ({ recording: { name, sha256: name, byteLength: 1, duration: 30 }, buffer: { duration: 30 } as AudioBuffer, mono: new Float32Array(0) });
const analysis = { beats: Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)), onsets: [onset("o-1", 11.02), onset("o-snare", 12.384)] };

/** A runtime that hears a key event at `timestamp / 1000` seconds. */
function fakeRuntime(cal: Calibration = NEUTRAL_CALIBRATION) {
  const log: string[] = [];
  const rt = {
    log,
    chart: null as CompiledChart | null,
    sounds: null as SoundFor | null,
    calibration: cal,
    clock: { heardAt: (ms: number) => ms / 1000 },
    transport: { ctx: {} as AudioContext },
    setBuffer: (b: AudioBuffer | null) => void log.push(`buffer ${b ? "set" : "none"}`),
    setChart(c: CompiledChart | null, s?: SoundFor) { rt.chart = c; rt.sounds = s ?? null; log.push("chart"); },
    seek: async (t: number) => void log.push(`seek ${t}`),
    play: async () => void log.push("play"),
    pause: () => void log.push("pause"),
  };
  return rt satisfies TakeRuntime;
}

const session = () => new AuthoringSession(plugin, { onsetWindow: 0.05, subdivision: 4, minHold: 0.3 }, { analyze: async () => analysis });

describe("AuthoringSession", () => {
  it("opens a track as an empty draft with its analysis markers, analysing each track once", async () => {
    let runs = 0;
    const s = new AuthoringSession(plugin, {}, { analyze: async () => (runs++, analysis) });
    const t = track();
    const draft = await s.open(t);
    expect(draft).toMatchObject({ recording: t.recording, cues: [], beats: analysis.beats });
    await s.open(t);
    expect(runs).toBe(1);
    await s.open(track("other.wav"));
    expect(runs).toBe(2);
  });

  it("plays a take from the start with a click on each beat", async () => {
    const s = session();
    await s.open(track());
    const rt = fakeRuntime();
    await s.startTake(rt, { clicks: "beats" });
    expect(rt.log).toEqual(["buffer set", "chart", "seek 0", "play"]);
    expect(rt.chart!.cues.filter((c) => c.kind === "audition")).toHaveLength(9);
    expect(s.recording).toBe(true);
  });

  it("starts a take from a given song time, which may be before 0 s", async () => {
    const s = session();
    await s.open(track());
    const rt = fakeRuntime();
    await s.startTake(rt, { from: -1.5 });
    expect(rt.log).toEqual(["buffer set", "chart", "seek -1.5", "play"]);
  });

  it("ignores presses heard before earliest and keeps the ones after it", async () => {
    const s = session();
    await s.open(track());
    const rt = fakeRuntime();
    await s.startTake(rt, { earliest: 11 });
    s.key("a", 10_500, "down"); // before earliest: ignored, and so is its release
    s.key("a", 10_550, "up");
    s.key("b", 11_500, "down");
    s.key("b", 11_550, "up");
    const ids = s.finishTake();
    expect(ids).toHaveLength(1);
    expect(s.chart!.cues.map((c) => c.lane)).toEqual(["b"]);
  });

  it("records key presses from their timestamps, calibrated, and adds them as notes when the take ends", async () => {
    const s = session();
    await s.open(track());
    const rt = fakeRuntime({ inputOffsetMs: 20, visualOffsetMs: 0 });
    await s.startTake(rt);
    s.key("a", 12_390, "down"); // heard 12.39 s, calibrated 12.37 s: snaps to the snare onset
    s.key("a", 12_420, "up");
    s.key("b", 10_280, "down"); // calibrated 10.26 s, held to 11.27 s: a two-beat hold
    s.key("b", 11_290, "up");
    const ids = s.finishTake();
    expect(rt.log.at(-1)).toBe("pause");
    expect(s.recording).toBe(false);
    expect(ids).toHaveLength(2);
    const compiled = compileChart(s.chart!, { kinds: plugin.kinds });
    expect(compiled.ok).toBe(true);
    expect(compiled.cues.map((c) => [c.kind, c.lane, +c.start.toFixed(3), +c.end.toFixed(3)])).toEqual([
      ["long", "b", 10.25, 11.25],
      ["note", "a", 12.384, 12.384],
    ]);
  });

  it("ignores keys outside a take", async () => {
    const s = session();
    await s.open(track());
    s.key("a", 12_390, "down");
    expect(s.finishTake()).toEqual([]);
  });

  it("undoes whole takes and clears, and an empty take changes nothing", async () => {
    const s = session();
    await s.open(track());
    const rt = fakeRuntime();
    for (const ms of [11_000, 12_000]) {
      await s.startTake(rt);
      s.key("a", ms, "down");
      s.finishTake();
    }
    await s.startTake(rt);
    s.finishTake();
    expect(s.chart!.cues).toHaveLength(2);
    expect(s.undo()).toBe(true);
    expect(s.chart!.cues).toHaveLength(1);
    s.clear();
    expect(s.chart!.cues).toHaveLength(0);
    expect(s.undo()).toBe(true);
    expect(s.chart!.cues).toHaveLength(1);
    expect(s.undo()).toBe(true);
    expect(s.undo()).toBe(false);
  });

  it("exports the draft through the plugin's checks", async () => {
    const s = session();
    expect(s.export()).toBeNull();
    await s.open(track());
    const rt = fakeRuntime();
    await s.startTake(rt);
    s.key("a", 11_000, "down");
    s.finishTake();
    expect(s.export()).toMatchObject({ ok: true, fileName: "song.chart.json" });
  });
});

describe("AuthoringSession.importDraft", () => {
  /** A take on `t` with one press at 11 s, exported as chart JSON. */
  async function exported(t: Track): Promise<string> {
    const s = session();
    await s.open(t);
    await s.startTake(fakeRuntime());
    s.key("a", 11_000, "down");
    s.finishTake();
    return s.export()!.text;
  }

  it("makes exported chart JSON the draft for its own track without analysing it again", async () => {
    let runs = 0;
    const s = new AuthoringSession(plugin, {}, { analyze: async () => (runs++, analysis) });
    const t = track();
    const out = s.importDraft(t, await exported(t));
    expect(out.ok).toBe(true);
    expect(s.track).toBe(t);
    expect(s.chart!.cues).toHaveLength(1);
    expect(s.chart!.beats).toEqual(analysis.beats);
    expect(await s.open(t)).toBe(s.chart);
    expect(runs).toBe(0);
  });

  it("can be undone back to the draft that was on the same track", async () => {
    const s = session();
    const t = track();
    const text = await exported(t);
    await s.open(t);
    const rt = fakeRuntime();
    for (const ms of [11_000, 12_000]) {
      await s.startTake(rt);
      s.key("a", ms, "down");
      s.finishTake();
    }
    expect(s.importDraft(t, text).ok).toBe(true);
    expect(s.chart!.cues).toHaveLength(1);
    expect(s.undo()).toBe(true);
    expect(s.chart!.cues).toHaveLength(2);
  });

  it("refuses a chart made for other audio, names that audio, and keeps the draft", async () => {
    const s = session();
    const mine = track();
    await s.open(mine);
    const before = s.chart;
    const out = s.importDraft(mine, await exported(track("other.wav")));
    expect(out).toMatchObject({ ok: false, madeFor: "other.wav" });
    expect(s.chart).toBe(before);
  });

  it("refuses text that is not a chart, saying so rather than blaming the audio", () => {
    const s = session();
    for (const text of ["{", "[1, 2]", '{"hello": 1}']) {
      const out = s.importDraft(track(), text);
      expect(out.ok, text).toBe(false);
      if (!out.ok) {
        expect(out.reason, text).toMatch(/not a chart/i);
        expect(out.madeFor, text).toBeUndefined();
      }
    }
    expect(s.chart).toBeNull();
  });

  it("refuses a chart with cue kinds this game does not have", () => {
    const s = session();
    const t = track();
    const text = serializeChart({ ...chart(), recording: t.recording, cues: [{ id: "x-1", kind: "laser", at: { type: "time", time: 11 }, judged: true }] });
    const out = s.importDraft(t, text);
    expect(out).toMatchObject({ ok: false, reason: "This chart is for another game: it has laser cues" });
    expect(s.chart).toBeNull();
  });

  it("refuses while a take is recording", async () => {
    const s = session();
    const t = track();
    const text = await exported(t);
    await s.open(t);
    await s.startTake(fakeRuntime());
    expect(s.importDraft(t, text).ok).toBe(false);
    expect(s.recording).toBe(true);
  });
});
