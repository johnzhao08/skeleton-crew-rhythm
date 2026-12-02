import type { Chart, CueLength } from "@skeleton-crew/engine";
import { beatIndex, placeHit, snapTime, type SnapOptions, type Snapped } from "./edits.ts";
import type { EditorPlugin } from "./plugin.ts";

/** A press recorded while the song plays, in song time. `end` is the release, absent while still held. */
export interface Tap {
  lane: string;
  time: number;
  end?: number;
}

/**
 * Collects presses and releases per lane while a creator plays along. The app
 * converts each event's own timestamp to song time before calling in, so a late
 * frame never moves a tap.
 */
export class TapRecorder {
  private readonly done: Tap[] = [];
  private readonly held = new Map<string, number>();

  press(lane: string, time: number): void {
    if (!this.held.has(lane)) this.held.set(lane, time);
  }

  release(lane: string, time: number): void {
    const start = this.held.get(lane);
    if (start === undefined) return;
    this.held.delete(lane);
    this.done.push({ lane, time: start, end: time });
  }

  /** Every tap so far in time order; a press still held has no end. */
  taps(): Tap[] {
    const open = [...this.held].map(([lane, time]) => ({ lane, time }));
    return [...this.done, ...open].sort((a, b) => a.time - b.time);
  }

  clear(): void {
    this.done.length = 0;
    this.held.clear();
  }
}

export interface RecordOptions extends SnapOptions {
  /** A tap held at least this long, seconds, becomes a hold. Default 0.2. */
  minHold?: number;
  /** Song time, seconds, before which no hit may land. A tap that snaps to before it is dropped. */
  earliest?: number;
}

function snappedTime(chart: Chart, s: Snapped): number {
  if (s.at.type === "time") return s.at.time;
  const id = (s.at as { markerId: string }).markerId;
  const list = s.at.type === "onset" ? chart.onsets : chart.beats;
  const i = list.findIndex((m) => m.id === id);
  if (s.at.type === "onset" || !s.offsetBeats) return list[i]!.time;
  const next = chart.beats[i + 1] ?? list[i]!;
  return list[i]!.time + s.offsetBeats * (next.time - list[i]!.time);
}

/** Length of a hold from `start` to the release, in beats on the grid when both ends are on the beat map. */
function holdLength(chart: Chart, start: number, end: number, n: number): CueLength {
  const a = beatIndex(chart.beats, start);
  const b = beatIndex(chart.beats, end);
  if (a !== null && b !== null && n > 0) {
    const beats = Math.round((b - a) * n) / n;
    if (beats > 0) return { beats };
  }
  return { seconds: Math.round((end - start) * 1000) / 1000 };
}

/** Turn recorded taps into hits: each start is snapped, and a long enough press becomes a hold. */
export function recordTaps(chart: Chart, plugin: EditorPlugin, taps: readonly Tap[], options: RecordOptions = {}): { chart: Chart; ids: string[] } {
  const minHold = options.minHold ?? 0.2;
  const seen = new Set<string>();
  const ids: string[] = [];
  let next = chart;
  for (const tap of [...taps].sort((a, b) => a.time - b.time)) {
    const snapped = snapTime(chart, tap.time, options);
    if (options.earliest !== undefined && snappedTime(chart, snapped) < options.earliest) continue;
    const key = `${tap.lane}|${JSON.stringify(snapped)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const held = tap.end !== undefined && tap.end - tap.time >= minHold;
    const length = held ? holdLength(chart, snappedTime(chart, snapped), tap.end!, options.subdivision ?? 4) : undefined;
    const placed = placeHit(next, plugin, { ...snapped, lane: tap.lane, ...(length ? { length } : {}) });
    next = placed.chart;
    ids.push(...placed.ids);
  }
  return { chart: next, ids };
}
