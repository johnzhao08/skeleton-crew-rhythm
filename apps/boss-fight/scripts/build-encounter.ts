// Regenerates src/encounter.chart.json: analyses the demo track and authors the encounter on its snares.
// Run with `npm run encounter -w @skeleton-crew/boss-fight`.
import { writeFileSync } from "node:fs";
import { analyzeRecording, createChart, describeRecording, serializeChart } from "@skeleton-crew/engine";
import { encodeWav, generateDemoTrack } from "@skeleton-crew/engine/fixtures";
import { buildEncounter } from "../src/encounter.ts";

/** Snare hits to slam on: three in the 100 BPM section, then the 128 BPM section after the fill, ending on the last fill. */
const SLAM_TIMES = [3.44, 5.84, 8.24, 12.384, 14.259, 16.134, 18.009, 19.884, 21.759, 23.634, 24.923];

const demo = generateDemoTrack({ sampleRate: 44100 });
const wav = encodeWav(demo.samples, demo.sampleRate);
const analysis = analyzeRecording(demo.samples, demo.sampleRate);
const recording = await describeRecording("demo-percussion.wav", wav, demo.duration, undefined, {
  sampleRate: demo.sampleRate,
  frames: demo.samples.length,
});
const base = createChart(recording, { title: "The Drum Lich", beats: analysis.beats, onsets: analysis.onsets });
const chart = buildEncounter(base, SLAM_TIMES);
const out = new URL("../src/encounter.chart.json", import.meta.url);
writeFileSync(out, serializeChart(chart));
console.log(`wrote ${out.pathname}: ${chart.cues.length} cues`);
