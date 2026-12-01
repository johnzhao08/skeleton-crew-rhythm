// Regenerates src/encounter.chart.json: analyses the fight's song and authors the encounter on its beats.
// Run with `npm run encounter -w @skeleton-crew/boss-fight`. Needs ffmpeg on PATH to decode the FLAC.
//
// Song: "The 9th Circle" by Joth, CC0, https://opengameart.org/content/the-9th-circle
// The shipped file is the first 66 s, mixed to mono, with a 2.5 s fade-out, as FLAC for frame-exact timing.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { placeHit } from "@skeleton-crew/editor";
import { analyzeRecording, createChart, describeRecording, nearestMarker, serializeChart, type Chart } from "@skeleton-crew/engine";
import { FIGHT, type Direction } from "../src/game.ts";

const SONG = new URL("../public/music/the-9th-circle.flac", import.meta.url);
const SAMPLE_RATE = 44100;

const bytes = new Uint8Array(readFileSync(SONG));
const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", SONG.pathname, "-f", "f32le", "-ac", "1", "-ar", String(SAMPLE_RATE), "-"], { maxBuffer: 1 << 28 });
const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
const analysis = analyzeRecording(samples, SAMPLE_RATE);
const recording = await describeRecording("the-9th-circle.flac", bytes, samples.length / SAMPLE_RATE, undefined, {
  sampleRate: SAMPLE_RATE,
  frames: samples.length,
});

/** Which beats of each bar attack, by section. The song is a steady 120 BPM in 4/4. */
function beatsInBar(bar: number): number[] {
  if (bar === 0) return []; // the first bar sets the tempo; a warning there would start before the song
  if (bar < 4) return [0]; // intro: one attack a bar
  if (bar < 8) return [0, 2];
  if (bar < 16) return bar % 2 ? [0, 2, 3] : [0, 2];
  if (bar < 24) return bar % 2 ? [0, 1, 2, 3] : [0, 2, 3];
  if (bar < 31) return [0, 1, 2, 3];
  return [0];
}

/** Direction phrases, one per four bars, read in order across the attacks of those bars. */
const PHRASES: Direction[][] = [
  ["down", "up", "left", "right"],
  ["left", "right", "left", "right", "down", "up", "down", "up"],
  ["down", "left", "down", "right", "up", "left", "up", "right"],
  ["left", "left", "right", "right", "up", "down", "up", "down"],
  ["down", "up", "left", "right", "right", "left", "up", "down"],
  ["left", "up", "right", "down"],
  ["up", "up", "down", "down", "left", "right", "left", "right"],
  ["right", "down", "left", "up", "left", "down", "right", "up"],
];

const beats = analysis.beats.map((b) => b.time);
const requests: { time: number; lane: Direction }[] = [];
for (let bar = 0; bar * 4 < beats.length; bar++) {
  const phrase = PHRASES[Math.floor(bar / 4) % PHRASES.length]!;
  let k = (bar % 4) * beatsInBar(bar).length;
  for (const b of beatsInBar(bar)) {
    const time = beats[bar * 4 + b];
    if (time !== undefined) requests.push({ time, lane: phrase[k++ % phrase.length]! });
  }
}

// Each attack lands on the drum hit nearest its beat, within 100 ms, at 8 damage.
let chart: Chart = createChart(recording, { title: "The 9th Circle", beats: analysis.beats, onsets: analysis.onsets });
const drums = chart.onsets.filter((o) => o.band !== undefined);
const used = new Set<string>();
for (const { time, lane } of requests) {
  const m = nearestMarker(drums, time, 0.1);
  if (!m || used.has(m.id)) continue;
  used.add(m.id);
  chart = placeHit(chart, FIGHT.plugin, { at: { type: "onset", markerId: m.id }, lane }).chart;
}
chart = { ...chart, cues: chart.cues.map((c) => (c.kind === "slam" ? { ...c, data: { damage: 8 } } : c)) };
const out = new URL("../src/encounter.chart.json", import.meta.url);
writeFileSync(out, serializeChart(chart));
console.log(`wrote ${out.pathname}: ${used.size} slams from ${requests.length} requests`);
