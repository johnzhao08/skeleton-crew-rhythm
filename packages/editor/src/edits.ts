import { nearestMarker, type Anchor, type Chart, type Cue, type Marker } from "@skeleton-crew/engine";
import type { EditorPlugin, Hit } from "./plugin.ts";

/**
 * Chart edits. Each returns a new chart and leaves its input untouched, so an
 * app can keep the previous chart for undo.
 */

const withCues = (chart: Chart, cues: Cue[]): Chart => ({ ...chart, cues });
const ms = (t: number) => Math.round(t * 1000) / 1000;

/** Lowest `${prefix}${n}` id not used by a cue in the chart. */
export function nextCueId(chart: Chart, prefix: string): string {
  const used = new Set(chart.cues.map((c) => c.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export interface SnapOptions {
  /** Snap to an onset this close, seconds; 0 turns onset snapping off. Default 0.05. */
  onsetWindow?: number;
  /** Otherwise snap to the nearest 1/n of a beat; 0 turns grid snapping off. Default 4. */
  subdivision?: number;
}

export interface Snapped {
  at: Anchor;
  offsetBeats?: number;
}

/** Index of the last beat at or before t, or -1 when t is outside the beat map. */
function beatBefore(beats: readonly Marker[], t: number): number {
  if (beats.length < 2 || t < beats[0]!.time || t > beats[beats.length - 1]!.time) return -1;
  let i = 0;
  while (i + 2 < beats.length && beats[i + 1]!.time <= t) i++;
  return i;
}

/** Fractional beat index of t on the chart's beat markers, or null outside the beat map. */
export function beatIndex(beats: readonly Marker[], t: number): number | null {
  const i = beatBefore(beats, t);
  if (i < 0) return null;
  return i + (t - beats[i]!.time) / (beats[i + 1]!.time - beats[i]!.time);
}

/** Where a cue placed at song time t should anchor: a nearby onset, else a beat subdivision, else the exact time. */
export function snapTime(chart: Chart, t: number, options: SnapOptions = {}): Snapped {
  const window = options.onsetWindow ?? 0.05;
  const n = options.subdivision ?? 4;
  const onset = window > 0 ? nearestMarker(chart.onsets, t, window) : null;
  if (onset) return { at: { type: "onset", markerId: onset.id } };
  const index = n > 0 ? beatIndex(chart.beats, t) : null;
  if (index === null) return { at: { type: "time", time: ms(t) } };
  const q = Math.round(index * n) / n;
  const whole = Math.floor(q + 1e-9);
  const offset = q - whole;
  const marker = chart.beats[whole]!;
  return offset > 1e-9 ? { at: { type: "beat", markerId: marker.id }, offsetBeats: offset } : { at: { type: "beat", markerId: marker.id } };
}

/** Add the cues the plugin makes for one hit. */
export function placeHit(chart: Chart, plugin: EditorPlugin, hit: Hit): { chart: Chart; ids: string[] } {
  let next = chart;
  const id = (prefix: string) => {
    const fresh = nextCueId(next, prefix);
    // Reserve the id so the plugin's next request gets a different one.
    next = withCues(next, [...next.cues, { id: fresh, kind: "", at: { type: "time", time: 0 } }]);
    return fresh;
  };
  const cues = plugin.place(hit, id);
  return { chart: withCues(chart, [...chart.cues, ...cues]), ids: cues.map((c) => c.id) };
}

/**
 * Re-anchor a cue to the nearest onset or beat marker within `maxDistance` seconds of
 * its current start, dropping its offsets so it lands on the marker. `start` is the
 * cue's compiled start; without it, only a time-anchored cue can be snapped.
 */
export function snapCue(chart: Chart, cueId: string, kind: "onset" | "beat", maxDistance = 0.25, start?: number): { chart: Chart; markerId: string | null } {
  const cue = chart.cues.find((c) => c.id === cueId);
  if (!cue) throw new Error(`No cue ${cueId}`);
  const t = start ?? (cue.at.type === "time" ? cue.at.time + (cue.offsetSeconds ?? 0) : undefined);
  if (t === undefined) throw new Error(`Cue ${cueId} needs its compiled start to snap`);
  const marker = nearestMarker(kind === "onset" ? chart.onsets : chart.beats, t, maxDistance);
  if (!marker) return { chart, markerId: null };
  const { offsetBeats: _b, offsetSeconds: _s, ...rest } = cue;
  const snapped: Cue = { ...rest, at: { type: kind, markerId: marker.id } };
  return { chart: withCues(chart, chart.cues.map((c) => (c.id === cueId ? snapped : c))), markerId: marker.id };
}

/** Remove a cue and, transitively, every cue anchored to it, so the chart never points at a missing cue. */
export function removeCue(chart: Chart, cueId: string): Chart {
  const refers = (a: Anchor | undefined, id: string) => a?.type === "cue" && a.cueId === id;
  const gone = new Set<string>();
  const queue = [cueId];
  while (queue.length) {
    const id = queue.pop()!;
    if (gone.has(id)) continue;
    gone.add(id);
    for (const c of chart.cues) if (refers(c.at, id) || (c.length && "until" in c.length && refers(c.length.until, id))) queue.push(c.id);
  }
  return withCues(chart, chart.cues.filter((c) => !gone.has(c.id)));
}
