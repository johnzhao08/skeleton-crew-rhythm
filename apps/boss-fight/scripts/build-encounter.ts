// Regenerates a boss's chart: analyses its song and authors the encounter on its beats.
// Run with `npm run encounter -w @skeleton-crew/boss-fight -- star|maestro` (default star). Needs ffmpeg on PATH to decode the FLAC.
//
// Songs:
// - star: "The 9th Circle" by Joth, CC0 1.0, https://opengameart.org/content/the-9th-circle
//   The shipped file is the first 66 s, mixed to mono, with a 2.5 s fade-out, as FLAC for frame-exact timing.
// - maestro: "Ghostpocalypse - 7 Master" Kevin MacLeod (incompetech.com)
//   Licensed under Creative Commons: By Attribution 4.0 License https://creativecommons.org/licenses/by/4.0/
//   Source https://incompetech.com/music/royalty-free/music.html (ISRC USUAN1100662).
//   The shipped file is mixed to mono and faded out from 109.5 s, as FLAC for frame-exact timing.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { placeHit } from "@skeleton-crew/editor";
import { analyzeRecording, createChart, describeRecording, nearestMarker, serializeChart, type AnalysisOptions, type Chart } from "@skeleton-crew/engine";
import { FIGHT, type Direction } from "../src/game.ts";

interface Encounter {
  file: string;
  title: string;
  out: string;
  analysis?: AnalysisOptions;
  /** Attack times and sides, read off the song's beats. */
  requests: (beats: number[]) => { time: number; lane: Direction }[];
}

/** Which beats of each bar attack, by section. The song is a steady 120 BPM in 4/4. */
function starBeatsInBar(bar: number): number[] {
  if (bar === 0) return []; // the first bar sets the tempo; a warning there would start before the song
  if (bar < 4) return [0]; // intro: one attack a bar
  if (bar < 8) return [0, 2];
  if (bar < 16) return bar % 2 ? [0, 2, 3] : [0, 2];
  if (bar < 24) return bar % 2 ? [0, 1, 2, 3] : [0, 2, 3];
  if (bar < 31) return [0, 1, 2, 3];
  return [0];
}

/** Direction phrases, one per four bars, read in order across the attacks of those bars. */
const STAR_PHRASES: Direction[][] = [
  ["down", "up", "left", "right"],
  ["left", "right", "left", "right", "down", "up", "down", "up"],
  ["down", "left", "down", "right", "up", "left", "up", "right"],
  ["left", "left", "right", "right", "up", "down", "up", "down"],
  ["down", "up", "left", "right", "right", "left", "up", "down"],
  ["left", "up", "right", "down"],
  ["up", "up", "down", "down", "left", "right", "left", "right"],
  ["right", "down", "left", "up", "left", "down", "right", "up"],
];

function starRequests(beats: number[]) {
  const requests: { time: number; lane: Direction }[] = [];
  for (let bar = 0; bar * 4 < beats.length; bar++) {
    const phrase = STAR_PHRASES[Math.floor(bar / 4) % STAR_PHRASES.length]!;
    let k = (bar % 4) * starBeatsInBar(bar).length;
    for (const b of starBeatsInBar(bar)) {
      const time = beats[bar * 4 + b];
      if (time !== undefined) requests.push({ time, lane: phrase[k++ % phrase.length]! });
    }
  }
  return requests;
}

/**
 * Which beats of a bar attack, by the time the bar starts. The song is about 160 BPM in 4/4,
 * so a two-beat windup is 0.75 s: the maestro starts sparse and rests through the quiet break.
 */
function maestroBeatsInBar(bar: number, start: number): number[] {
  if (start < 1.5) return []; // the first bar sets the tempo
  if (start < 12) return [0]; // intro: one attack a bar
  if (start < 27) return [0, 2]; // one attack every two beats
  if (start < 51) return bar % 2 ? [0, 2, 3] : [0, 2]; // off-beat pairs on odd bars
  if (start < 55) return [0, 1, 2, 3]; // the build: every beat
  if (start < 72) return []; // the quiet break
  if (start < 100) return bar % 4 === 3 ? [0, 1, 2] : [0, 1, 2, 3]; // densest, resting at the end of each phrase
  return []; // the fade
}

/** Sweeps and call-and-response pairs, one phrase per four bars. */
const MAESTRO_PHRASES: Direction[][] = [
  ["up", "right", "down", "left"], // clockwise
  ["up", "left", "down", "right"], // counter-clockwise
  ["left", "right", "right", "left", "up", "down", "down", "up"], // call and response
  ["down", "left", "up", "right"], // clockwise from below
  ["right", "left", "left", "right", "down", "up", "up", "down"],
  ["left", "up", "right", "down", "right", "up", "left", "down"], // sweep over and back
  ["right", "right", "down", "down", "left", "left", "up", "up"], // clockwise in pairs
  ["up", "left", "down", "right", "up", "right", "down", "left"], // counter-clockwise, then clockwise
];

function maestroRequests(beats: number[]) {
  const requests: { time: number; lane: Direction }[] = [];
  let phraseIndex = -1;
  let k = 0;
  for (let bar = 0; bar * 4 < beats.length; bar++) {
    const index = Math.floor(bar / 4) % MAESTRO_PHRASES.length;
    if (index !== phraseIndex) [phraseIndex, k] = [index, 0];
    const phrase = MAESTRO_PHRASES[index]!;
    for (const b of maestroBeatsInBar(bar, beats[bar * 4]!)) {
      const time = beats[bar * 4 + b];
      if (time !== undefined) requests.push({ time, lane: phrase[k++ % phrase.length]! });
    }
  }
  return requests;
}

const ENCOUNTERS: Record<string, Encounter> = {
  star: { file: "the-9th-circle.flac", title: "The 9th Circle", out: "encounter.chart.json", requests: starRequests },
  // Unhinted, the tracker locks at two thirds of the tempo (about 108 BPM); the hint finds about 161 BPM.
  maestro: { file: "ghostpocalypse-master.flac", title: "Ghostpocalypse - 7 Master", out: "maestro.chart.json", analysis: { tempoHint: 160 }, requests: maestroRequests },
};

const id = process.argv[2] ?? "star";
const encounter = ENCOUNTERS[id];
if (!encounter) throw new Error(`unknown boss "${id}"; expected ${Object.keys(ENCOUNTERS).join(" or ")}`);

const SONG = new URL(`../public/music/${encounter.file}`, import.meta.url);
const SAMPLE_RATE = 44100;

const bytes = new Uint8Array(readFileSync(SONG));
const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", SONG.pathname, "-f", "f32le", "-ac", "1", "-ar", String(SAMPLE_RATE), "-"], { maxBuffer: 1 << 28 });
const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
const analysis = analyzeRecording(samples, SAMPLE_RATE, encounter.analysis);
const recording = await describeRecording(encounter.file, bytes, samples.length / SAMPLE_RATE, undefined, {
  sampleRate: SAMPLE_RATE,
  frames: samples.length,
});
const requests = encounter.requests(analysis.beats.map((b) => b.time));

// Each attack lands on the drum hit nearest its beat, within 100 ms, at 8 damage.
let chart: Chart = createChart(recording, { title: encounter.title, beats: analysis.beats, onsets: analysis.onsets });
const drums = chart.onsets.filter((o) => o.band !== undefined);
const used = new Set<string>();
for (const { time, lane } of requests) {
  const m = nearestMarker(drums, time, 0.1);
  if (!m || used.has(m.id)) continue;
  used.add(m.id);
  chart = placeHit(chart, FIGHT.plugin, { at: { type: "onset", markerId: m.id }, lane }).chart;
}
chart = { ...chart, cues: chart.cues.map((c) => (c.kind === "slam" ? { ...c, data: { damage: 8 } } : c)) };
const out = new URL(`../src/${encounter.out}`, import.meta.url);
writeFileSync(out, serializeChart(chart));
console.log(`wrote ${out.pathname}: ${used.size} slams from ${requests.length} requests`);
