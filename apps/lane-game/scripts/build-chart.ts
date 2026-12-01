// Regenerates src/song.chart.json: analyses the game's song and lays notes on its drums.
// Run with `npm run chart -w @skeleton-crew/lane-game`. Needs ffmpeg on PATH to decode the FLAC.
//
// Song: "4.35" by sdacfn, CC0, https://opengameart.org/content/435
// The shipped file is the first 66 s, mixed to mono, with a 2.5 s fade-out, as FLAC for frame-exact timing.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { newChart } from "@skeleton-crew/editor";
import { analyzeRecording, describeRecording, serializeChart } from "@skeleton-crew/engine";
import { NIGHT_LANES } from "../src/game.ts";

const SONG = new URL("../public/music/4.35.flac", import.meta.url);
const SAMPLE_RATE = 44100;

const bytes = new Uint8Array(readFileSync(SONG));
const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", SONG.pathname, "-f", "f32le", "-ac", "1", "-ar", String(SAMPLE_RATE), "-"], { maxBuffer: 1 << 28 });
const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
const analysis = analyzeRecording(samples, SAMPLE_RATE);
const recording = await describeRecording("4.35.flac", bytes, samples.length / SAMPLE_RATE, undefined, { sampleRate: SAMPLE_RATE, frames: samples.length });

const chart = NIGHT_LANES.autoChart(newChart(recording, analysis, "4.35"));
const out = new URL("../src/song.chart.json", import.meta.url);
writeFileSync(out, serializeChart(chart));
console.log(`wrote ${out.pathname}: ${chart.cues.length} notes on ${analysis.beats.length} beats`);
