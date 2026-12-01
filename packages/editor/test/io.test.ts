import { CHART_FORMAT, serializeChart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { auditionCues, exportChart, importChart, newChart, placeHit } from "../src/index.ts";
import { beat, chart, onset, plugin } from "./helpers.ts";

const recording = { name: "Night Drive.flac", sha256: "ab", byteLength: 1, duration: 30 };

describe("newChart", () => {
  it("starts an empty chart on the recording with the analysis markers", () => {
    const beats = [beat("b-0", 1)];
    const onsets = [onset("o-0", 1.01)];
    const c = newChart(recording, { beats, onsets }, "Night Drive");
    expect(c).toMatchObject({ format: CHART_FORMAT, title: "Night Drive", recording, beats, onsets, cues: [] });
  });
});

describe("exportChart", () => {
  it("serialises a valid chart with a file name taken from the recording", () => {
    const c = placeHit(chart(), plugin, { at: { type: "time", time: 5 }, lane: "a" }).chart;
    const out = exportChart(plugin, c);
    expect(out.ok).toBe(true);
    expect(out.fileName).toBe("song.chart.json");
    expect(JSON.parse(out.text).cues).toHaveLength(1);
  });

  it("reports the plugin's validation errors instead of exporting", () => {
    const c = chart();
    c.cues.push({ id: "bad", kind: "note", at: { type: "time", time: 5 } }); // a note must be judged
    const out = exportChart(plugin, c);
    expect(out.ok).toBe(false);
    expect(out.errors.join(" ")).toMatch(/bad/);
    expect(out.text).toBe("");
  });
});

describe("importChart", () => {
  it("parses a chart and checks it against the loaded recording", () => {
    const text = serializeChart(chart());
    expect(importChart(text, chart().recording).match).toEqual({ ok: true });
    const other = importChart(text, { ...chart().recording, sha256: "cd" });
    expect(other.match.ok).toBe(false);
    expect(other.chart.cues).toEqual([]);
  });

  it("repairs fields it can and reports what changed", () => {
    const raw = JSON.parse(serializeChart(chart()));
    delete raw.cues;
    const out = importChart(JSON.stringify(raw), chart().recording);
    expect(out.chart.cues).toEqual([]);
    expect(out.changes.length).toBeGreaterThan(0);
  });

  it("throws on text that is not a chart", () => {
    expect(() => importChart("{", chart().recording)).toThrow();
  });
});

describe("auditionCues", () => {
  it("makes one unjudged, instant click cue per marker, in time order, pitched by kind and band", () => {
    const markers: Marker[] = [
      { ...onset("o-hi", 2), band: "high" },
      beat("b-0", 1),
      { ...onset("o-lo", 3), band: "low" },
    ];
    const cues = auditionCues(markers);
    expect(cues.map((c) => [c.id, c.start, c.kind, c.judged, c.instant])).toEqual([
      ["audition-b-0", 1, "audition", false, true],
      ["audition-o-hi", 2, "audition", false, true],
      ["audition-o-lo", 3, "audition", false, true],
    ]);
    const freq = (id: string) => Number(cues.find((c) => c.id === id)!.data.frequency);
    expect(freq("audition-o-lo")).toBeLessThan(freq("audition-o-hi"));
    expect(freq("audition-b-0")).not.toBe(freq("audition-o-lo"));
  });
});
