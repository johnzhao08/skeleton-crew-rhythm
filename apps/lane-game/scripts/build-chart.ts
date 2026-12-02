// Regenerates the bundled charts: analyses each song and lays notes on its drums.
// Run with `npm run chart -w @skeleton-crew/lane-game`. Needs ffmpeg on PATH to decode the FLAC.
//
// "4.35" by sdacfn, CC0, https://opengameart.org/content/435 -> src/song.chart.json
// "Drama" by Tricks & Traps, CC0, https://opengameart.org/content/free-rhythm-game-music-pack-2 -> src/drama.chart.json
// Each shipped file is 66 s (4.35 from the start, Drama from 0:20, where its 130 BPM beat reads clearly),
// mixed to mono, with a 2.5 s fade-out, as FLAC for frame-exact timing.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { newChart } from "@skeleton-crew/editor";
import { analyzeRecording, describeRecording, serializeChart } from "@skeleton-crew/engine";
import { NIGHT_LANES } from "../src/game.ts";

const SAMPLE_RATE = 44100;
const SONGS = [
  { file: "4.35.flac", title: "4.35", chart: "song.chart.json" },
  { file: "drama.flac", title: "Drama", chart: "drama.chart.json" },
];

for (const s of SONGS) {
  const song = new URL(`../public/music/${s.file}`, import.meta.url);
  const bytes = new Uint8Array(readFileSync(song));
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", song.pathname, "-f", "f32le", "-ac", "1", "-ar", String(SAMPLE_RATE), "-"], { maxBuffer: 1 << 28 });
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  const analysis = analyzeRecording(samples, SAMPLE_RATE);
  const recording = await describeRecording(s.file, bytes, samples.length / SAMPLE_RATE, undefined, { sampleRate: SAMPLE_RATE, frames: samples.length });
  const chart = NIGHT_LANES.autoChart(newChart(recording, analysis, s.title));
  const out = new URL(`../src/${s.chart}`, import.meta.url);
  writeFileSync(out, serializeChart(chart));
  console.log(`wrote ${out.pathname}: ${chart.cues.length} notes on ${analysis.beats.length} beats`);
}
