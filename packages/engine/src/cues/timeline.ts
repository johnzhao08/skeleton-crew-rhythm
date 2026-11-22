import type { CompiledCue } from "../chart/types.ts";

export interface ActiveCue {
  cue: CompiledCue;
  /** 0 at start, 1 at end. Instant cues are never active. */
  progress: number;
  /** Seconds since the cue started. */
  elapsed: number;
}

export interface CueEvent {
  type: "start" | "end";
  cue: CompiledCue;
  /** Scheduled song time of this edge. */
  time: number;
}

/**
 * Immutable, queryable view of compiled cues. Visual state is a pure function
 * of song time (`activeAt`), so seeking reconstructs it for free.
 */
export class CueTimeline {
  readonly cues: readonly CompiledCue[];
  private readonly edges: CueEvent[];

  constructor(cues: readonly CompiledCue[]) {
    this.cues = [...cues].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    const edges: CueEvent[] = [];
    for (const cue of this.cues) {
      edges.push({ type: "start", cue, time: cue.start });
      if (!cue.instant) edges.push({ type: "end", cue, time: cue.end });
    }
    // Ends before starts at the same time so a back-to-back chain hands over cleanly.
    edges.sort((a, b) => a.time - b.time || (a.type === b.type ? a.cue.id.localeCompare(b.cue.id) : a.type === "end" ? -1 : 1));
    this.edges = edges;
  }

  /** Cues with a span covering t: start <= t < end. */
  activeAt(t: number, filter?: (c: CompiledCue) => boolean): ActiveCue[] {
    const out: ActiveCue[] = [];
    for (const cue of this.cues) {
      if (cue.start > t) break;
      if (cue.instant || t >= cue.end) continue;
      if (filter && !filter(cue)) continue;
      out.push({ cue, progress: (t - cue.start) / (cue.end - cue.start), elapsed: t - cue.start });
    }
    return out;
  }

  /** Edges with from < time <= to. */
  edgesBetween(from: number, to: number): CueEvent[] {
    const out: CueEvent[] = [];
    let i = lowerBound(this.edges, from);
    for (; i < this.edges.length && this.edges[i]!.time <= to; i++) {
      if (this.edges[i]!.time > from) out.push(this.edges[i]!);
    }
    return out;
  }

  /** Most recent cue of a track that started at or before t (for "last value wins" tracks). */
  latest(t: number, track: string): CompiledCue | undefined {
    let found: CompiledCue | undefined;
    for (const cue of this.cues) {
      if (cue.start > t) break;
      if (cue.track === track) found = cue;
    }
    return found;
  }

  /** Next cue starting strictly after t. */
  next(t: number, filter?: (c: CompiledCue) => boolean): CompiledCue | undefined {
    return this.cues.find((c) => c.start > t && (!filter || filter(c)));
  }
}

function lowerBound(edges: CueEvent[], t: number): number {
  let lo = 0;
  let hi = edges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (edges[mid]!.time <= t) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

export interface CueUpdate {
  /** Edges crossed since the last update during continuous playback. */
  fired: CueEvent[];
  active: ActiveCue[];
  /** True when this update was a seek: active state rebuilt, nothing fired. */
  seeked: boolean;
}

/**
 * Stateful runner that turns song positions into fired edges for one-shot
 * effects. A jump backwards (or further than `maxStep`, off by default, so a
 * render hitch still fires what it skipped) is treated as a seek:
 * the active state is reconstructed and skipped one-shots do not fire.
 */
export class CuePlayer {
  private last: number | null = null;

  constructor(
    readonly timeline: CueTimeline,
    private readonly options: { maxStep?: number } = {},
  ) {}

  get position(): number | null {
    return this.last;
  }

  seek(t: number): CueUpdate {
    this.last = t;
    return { fired: [], active: this.timeline.activeAt(t), seeked: true };
  }

  update(t: number): CueUpdate {
    const maxStep = this.options.maxStep ?? Infinity;
    if (this.last === null || t < this.last || t - this.last > maxStep) return this.seek(t);
    const fired = this.timeline.edgesBetween(this.last, t);
    this.last = t;
    return { fired, active: this.timeline.activeAt(t), seeked: false };
  }
}
