import { CueTimeline, createChart, describeRecording, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import bundled from "../src/encounter.chart.json" with { type: "json" };
import { buildEncounter, DEFAULT_SLAM_DAMAGE, loadEncounter, slamDamage } from "../src/encounter.ts";
import { bossPose } from "../src/visuals.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number, band: Marker["band"] = "mid"): Marker => ({ id, kind: "onset", time, strength: 1, band, origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 30 };

/** 120 BPM from 10 s to 14 s; a snare at 12.384 s, a kick at 13.0 s. */
function markers(): { beats: Marker[]; onsets: Marker[] } {
  return {
    beats: Array.from({ length: 9 }, (_, i) => beat(`b-${i}`, 10 + i * 0.5)),
    onsets: [onset("o-snare", 12.384), onset("o-kick", 13.0, "low")],
  };
}

describe("buildEncounter", () => {
  it("snaps a slam to the nearest snare-like onset and starts its warning two beats earlier", () => {
    const chart = buildEncounter(createChart(rec, markers()), [12.4]);
    const enc = loadEncounter(chart);
    expect(enc.ok).toBe(true);
    const [slam] = enc.slams;
    expect(slam!.start).toBeCloseTo(12.384, 9);
    expect(chart.cues.find((c) => c.id === slam!.id)!.at).toEqual({ type: "onset", markerId: "o-snare" });
    const warning = enc.compiled.cues.find((c) => c.kind === "warning")!;
    expect(warning.start).toBeCloseTo(11.384, 6);
    expect(warning.end).toBeCloseTo(12.384, 9);
  });

  it("skips a requested time with no drum onset within 100 ms", () => {
    expect(loadEncounter(buildEncounter(createChart(rec, markers()), [11.0, 13.2])).slams).toHaveLength(0);
  });
});

describe("loadEncounter", () => {
  it("returns judged targets in each slam's direction lane at the slam times", () => {
    const enc = loadEncounter(buildEncounter(createChart(rec, markers()), [12.384]));
    expect(enc.targets).toEqual([{ id: enc.slams[0]!.id, time: enc.slams[0]!.start, lane: "left" }]);
  });

  it("reports an error for a slam that is not judged", () => {
    const chart: Chart = createChart(rec, { cues: [{ id: "s", kind: "slam", at: { type: "time", time: 1 } }] });
    const enc = loadEncounter(chart);
    expect(enc.ok).toBe(false);
    expect(enc.errors.join(" ")).toMatch(/s/);
  });

  it("ignores cue kinds the fight does not use, such as lighting fades", () => {
    const chart: Chart = createChart(rec, {
      cues: [
        { id: "f", kind: "fade", at: { type: "time", time: 1 }, length: { seconds: 1 } },
        { id: "s", kind: "slam", at: { type: "time", time: 2 }, judged: true, lane: "parry" },
      ],
    });
    const enc = loadEncounter(chart);
    expect(enc.ok).toBe(true);
    expect(enc.slams.map((c) => c.id)).toEqual(["s"]);
  });
});

describe("slamDamage", () => {
  it("reads data.damage and falls back to the default", () => {
    const chart: Chart = createChart(rec, {
      cues: [
        { id: "a", kind: "slam", at: { type: "time", time: 1 }, judged: true, data: { damage: 25 } },
        { id: "b", kind: "slam", at: { type: "time", time: 2 }, judged: true },
      ],
    });
    const enc = loadEncounter(chart);
    expect(enc.slams.map(slamDamage)).toEqual([25, DEFAULT_SLAM_DAMAGE]);
  });
});

describe("bossPose", () => {
  const enc = loadEncounter(buildEncounter(createChart(rec, markers()), [12.384]));
  const tl = new CueTimeline(enc.compiled.cues);

  it("idles before the warning, winds up during it and strikes for 300 ms after the slam", () => {
    expect(bossPose(tl, 11).state).toBe("idle");
    const mid = bossPose(tl, 11.884);
    expect(mid.state).toBe("windup");
    expect(mid.progress).toBeCloseTo(0.5, 6);
    expect(bossPose(tl, 12.384).state).toBe("strike");
    expect(bossPose(tl, 12.534).progress).toBeCloseTo(0.5, 6);
    expect(bossPose(tl, 12.7).state).toBe("idle");
  });

  it("depends only on song time, so a seek lands in the same pose", () => {
    const direct = bossPose(tl, 11.9);
    bossPose(tl, 25);
    expect(bossPose(tl, 11.9)).toEqual(direct);
  });
});

/** Node's fs, reached without Node type declarations (the app's tsconfig is browser-only). */
function readFileSync(path: string): Uint8Array {
  const proc = (globalThis as { process?: { getBuiltinModule(id: string): unknown } }).process!;
  return (proc.getBuiltinModule("node:fs") as { readFileSync(path: string): Uint8Array }).readFileSync(path);
}

describe("bundled encounter chart", () => {
  const chart = bundled as Chart;
  const enc = loadEncounter(chart);

  it("is valid, with every slam on a detected onset and its warning two beats earlier on the beat map", () => {
    expect(enc.ok).toBe(true);
    const grid = enc.compiled.grid!;
    for (const slam of enc.slams) {
      const cue = chart.cues.find((c) => c.id === slam.id)!;
      expect(cue.at.type).toBe("onset");
      const warning = enc.compiled.cues.find((c) => c.kind === "warning" && Math.abs(c.end - slam.start) < 1e-9)!;
      expect(grid.beatAt(slam.start) - grid.beatAt(warning.start)).toBeCloseTo(2, 6);
    }
  });

  it("sends at least 60 attacks, from all four directions", () => {
    expect(enc.slams.length).toBeGreaterThanOrEqual(60);
    expect(new Set(enc.targets.map((t) => t.lane))).toEqual(new Set(["up", "down", "left", "right"]));
  });

  it("references the song file the fight plays", async () => {
    const bytes = new Uint8Array(readFileSync(new URL("../public/music/the-9th-circle.flac", import.meta.url).pathname));
    const ref = await describeRecording("the-9th-circle.flac", bytes, chart.recording.duration);
    expect(chart.recording.sha256).toBe(ref.sha256);
    expect(chart.recording.byteLength).toBe(ref.byteLength);
  });
});
