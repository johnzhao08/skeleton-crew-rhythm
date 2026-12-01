import { describe, expect, test } from "vitest";
import { analyzeRecording } from "../src/index.ts";

// 20 s excerpts (from 1:00) of CC0 tracks from "Free Rhythm Game Music Pack 2" by Tricks & Traps,
// https://opengameart.org/content/free-rhythm-game-music-pack-2. The tempos are the artist's own. See tracks/CREDITS.md.
const TRACKS = [
  { file: "drama.wav", bpm: 130 },
  { file: "extended.wav", bpm: 120 },
  // Drum and bass: without a hint the tracker hears the 116 BPM half-bar pulse, so the creator gives the tempo.
  { file: "ripped_apart.wav", bpm: 174, hint: 174 },
];

// Node globals are read untyped so the engine tsconfig needs no @types/node.
const nodeProcess = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;

/** Mono 16-bit PCM WAV to float samples. */
function readWav(file: string): { samples: Float32Array; sampleRate: number } {
  const fs = nodeProcess!.getBuiltinModule!("node:fs") as { readFileSync(path: URL): Uint8Array };
  const bytes = fs.readFileSync(new URL(`./tracks/${file}`, import.meta.url));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  let sampleRate = 0;
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === "fmt ") sampleRate = view.getUint32(at + 12, true);
    if (tag(at) === "data") {
      const samples = new Float32Array(size / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(at + 8 + i * 2, true) / 32768;
      return { samples, sampleRate };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error(`${file} has no data chunk`);
}

describe("EDM tracks", () => {
  for (const { file, bpm, hint } of TRACKS) {
    test(`${file}: beats follow the stated ${bpm} BPM and onsets split kicks from higher drums`, { timeout: 60_000 }, () => {
      const { samples, sampleRate } = readWav(file);
      const result = analyzeRecording(samples, sampleRate, hint ? { tempoHint: hint } : {});
      const times = result.beats.map((b) => b.time);

      // Beats cover the excerpt at the stated tempo.
      expect(times.length).toBeGreaterThanOrEqual(Math.floor((20 * bpm) / 60) - 4);
      const intervals = times.slice(1).map((t, i) => 60 / (t - times[i]!));
      intervals.sort((a, b) => a - b);
      expect(intervals[Math.floor(intervals.length * 0.05)]!).toBeGreaterThanOrEqual(bpm * 0.99);
      expect(intervals[Math.floor(intervals.length * 0.95)]!).toBeLessThanOrEqual(bpm * 1.01);

      // Onsets separate kicks from the snares and hats above them, so apps can snap cues to drums.
      expect(result.onsets.length).toBeGreaterThan(times.length / 2);
      expect(result.onsets.some((o) => o.band === "low")).toBe(true);
      expect(result.onsets.some((o) => o.band === "mid" || o.band === "high")).toBe(true);
    });
  }
});
