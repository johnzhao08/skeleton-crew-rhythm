import { describe, expect, test } from "vitest";
import { analyzeRecording } from "../src/index.ts";

// Opt-in: SC_TRACKS="/path/a.f32=150,/path/b.f32=128,/path/a.f32=75:75" (":hint" passes a tempo hint) where each file is raw little-endian
// float32 mono 44.1 kHz audio. Without it the whole suite is skipped.
const SAMPLE_RATE = 44100;
// Node globals are read untyped so the engine tsconfig needs no @types/node.
const nodeProcess = (globalThis as { process?: { env: Record<string, string | undefined>; getBuiltinModule?: (id: string) => unknown } }).process;
const spec = nodeProcess?.env.SC_TRACKS?.trim() ?? "";

interface TrackSpec {
  path: string;
  bpm: number;
  /** Optional tempo hint passed to the analysis ("path=bpm:hint"). */
  hint?: number;
}

function parseTracks(value: string): TrackSpec[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const at = entry.lastIndexOf("=");
      const [bpm, hint] = entry.slice(at + 1).split(":");
      return { path: entry.slice(0, at), bpm: Number(bpm), ...(hint ? { hint: Number(hint) } : {}) };
    });
}

function readFloat32(path: string): Float32Array {
  const fs = nodeProcess!.getBuiltinModule!("node:fs") as { readFileSync(path: string): Uint8Array };
  const bytes = fs.readFileSync(path);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}

function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))]!;
}

describe.skipIf(spec === "")("real tracks (SC_TRACKS)", () => {
  for (const { path, bpm: expected, hint } of parseTracks(spec)) {
    test(`${path} stays near ${expected} BPM${hint ? ` with tempo hint ${hint}` : ""}`, { timeout: 120_000 }, () => {
      const result = analyzeRecording(readFloat32(path), SAMPLE_RATE, hint ? { tempoHint: hint } : {});
      const beatTimes = result.beats.map((b) => b.time);
      const segments = (result.tempo as { segments?: { start: number; end: number; bpm: number; steady: boolean }[] }).segments ?? [];

      const matching = segments.filter((s) => s.steady && Math.abs(s.bpm - expected) <= 0.5);
      const covered = beatTimes.filter((t) => matching.some((s) => t >= s.start - 1e-3 && t <= s.end + 1e-3)).length;
      const share = beatTimes.length > 0 ? covered / beatTimes.length : 0;

      const beatBpm: number[] = [];
      for (let i = 1; i < beatTimes.length; i++) beatBpm.push(60 / (beatTimes[i]! - beatTimes[i - 1]!));
      beatBpm.sort((a, b) => a - b);
      const p5 = beatBpm.length > 0 ? percentile(beatBpm, 0.05) : NaN;
      const p95 = beatBpm.length > 0 ? percentile(beatBpm, 0.95) : NaN;

      let tempoMin = Infinity;
      let tempoMax = -Infinity;
      for (const v of result.tempo.bpm) {
        if (v < tempoMin) tempoMin = v;
        if (v > tempoMax) tempoMax = v;
      }

      console.info(
        `${path}: expected ${expected} | beats ${beatTimes.length} | steady-match share ${(share * 100).toFixed(1)}% ` +
          `(${matching.length}/${segments.length} segments) | beat bpm p5-p95 ${p5.toFixed(1)}-${p95.toFixed(1)} | tempo bpm ${tempoMin.toFixed(1)}-${tempoMax.toFixed(1)}`,
      );

      expect(share).toBeGreaterThanOrEqual(0.9);
      expect(p5).toBeGreaterThanOrEqual(expected * 0.99);
      expect(p95).toBeLessThanOrEqual(expected * 1.01);
      expect(tempoMin).toBeGreaterThanOrEqual(expected * 0.98);
      expect(tempoMax).toBeLessThanOrEqual(expected * 1.02);
    });
  }
});
