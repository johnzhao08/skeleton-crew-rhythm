import type { TempoSegment } from "./beats.ts";

/** The segment with start <= t <= end; the first one wins on a shared boundary. Undefined in gaps and outside. */
export function segmentAt(segments: readonly TempoSegment[], t: number): TempoSegment | undefined {
  return segments.find((s) => t >= s.start && t <= s.end);
}

/**
 * Tempo at time t: the segment bpm, or for a segment with bpmEnd the tempo
 * interpolated linearly by time between start and end. Undefined outside segments.
 */
export function tempoAt(segments: readonly TempoSegment[], t: number): { bpm: number; steady: boolean } | undefined {
  const s = segmentAt(segments, t);
  if (!s) return undefined;
  if (s.bpmEnd === undefined || !(s.end > s.start)) return { bpm: s.bpm, steady: s.steady };
  const u = (t - s.start) / (s.end - s.start);
  return { bpm: s.bpm + (s.bpmEnd - s.bpm) * u, steady: s.steady };
}
