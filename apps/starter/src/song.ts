import { createChart, sha256HexSync, type Chart, type Cue, type Marker } from "@skeleton-crew/engine";
import { generateDemoTrack, type DemoTrack } from "@skeleton-crew/engine/fixtures";

/**
 * The engine's generated drum loop at a steady 96 BPM: eight bars and a final downbeat.
 * It is built in code, so the starter ships no audio file and needs no licence.
 */
export function starterTrack(): DemoTrack {
  return generateDemoTrack({ bpmA: 96, bpmB: 96, barsA: 4, barsB: 4 });
}

/** Beats left empty at the start, so the player hears the tempo before the first note. */
const COUNT_IN = 4;

/**
 * A chart for the track: one note on every beat after the count-in, alternating F and J.
 * Each note is anchored to a beat marker, so its time comes from the recording, not from code.
 */
export function starterChart(track: Pick<DemoTrack, "beats" | "duration" | "sampleRate" | "samples">): Chart {
  const beats: Marker[] = track.beats.map((time, i) => ({ id: `b${i}`, kind: "beat", time, strength: 1, origin: "detected" }));
  const cues: Cue[] = beats.slice(COUNT_IN).map((b, i) => ({
    id: `n${i + 1}`,
    kind: "note",
    at: { type: "beat", markerId: b.id },
    judged: true,
    lane: i % 2 === 0 ? "left" : "right",
  }));
  const recording = {
    name: "starter-drums (generated)",
    sha256: sha256HexSync(new Uint8Array(track.samples.buffer, track.samples.byteOffset, track.samples.byteLength)),
    byteLength: track.samples.byteLength,
    duration: track.duration,
    sampleRate: track.sampleRate,
    frames: track.samples.length,
  };
  return createChart(recording, { title: "Starter drums", beats, cues });
}
