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
    this.cues = [...cues].sort((a, b) => a.start - b.start || compareIds(a.id, b.id));
    const edges: CueEvent[] = [];
    for (const cue of this.cues) {
      edges.push({ type: "start", cue, time: cue.start });
      if (!cue.instant) edges.push({ type: "end", cue, time: cue.end });
    }
    // Ends before starts at the same time so a back-to-back chain hands over cleanly.
    edges.sort((a, b) => a.time - b.time || (a.type === b.type ? compareIds(a.cue.id, b.cue.id) : a.type === "end" ? -1 : 1));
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

  /** Edges with from < time <= to, or from <= time <= to when `includeFrom` is set. */
  edgesBetween(from: number, to: number, includeFrom = false): CueEvent[] {
    const out: CueEvent[] = [];
    let i = lowerBound(this.edges, from);
    for (; i < this.edges.length && this.edges[i]!.time <= to; i++) {
      const time = this.edges[i]!.time;
      if (time > from || (includeFrom && time === from)) out.push(this.edges[i]!);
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

/** Plain UTF-16 code-unit order, so tie order does not depend on the runtime locale. */
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Index of the first edge with time >= t. */
function lowerBound(edges: CueEvent[], t: number): number {
  let lo = 0;
  let hi = edges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (edges[mid]!.time < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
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
 * effects. A jump backwards, or a forward step longer than `maxStep`
 * (default 1 s, so a render hitch still fires what it skipped; pass
 * `Infinity` to never treat forward motion as a seek), is a seek:
 * the active state is reconstructed and skipped one-shots do not fire.
 * Edges exactly at a seek point fire on the next forward update.
 */
export class CuePlayer {
  private last: number | null = null;
  /** True after a seek until playback moves forward, so edges at the seek point still fire. */
  private fromSeek = false;
  /** Set by interrupt(): the next update is a seek. */
  private interrupted = false;

  constructor(
    private current: CueTimeline,
    private readonly options: { maxStep?: number } = {},
  ) {}

  get timeline(): CueTimeline {
    return this.current;
  }

  get position(): number | null {
    return this.last;
  }

  /**
   * Swap in an edited timeline at the current position. Later updates fire only
   * the new timeline's edges after this position; a pending seek stays inclusive.
   */
  replaceTimeline(timeline: CueTimeline): CueUpdate {
    this.current = timeline;
    return { fired: [], active: this.last === null ? [] : timeline.activeAt(this.last), seeked: true };
  }

  /**
   * Playback was interrupted (tab hidden, audio suspended): the next update is a
   * seek whatever its step, so one-shots crossed meanwhile do not fire.
   */
  interrupt(): void {
    this.interrupted = true;
  }

  seek(t: number): CueUpdate {
    this.last = t;
    this.fromSeek = true;
    this.interrupted = false;
    return { fired: [], active: this.timeline.activeAt(t), seeked: true };
  }

  update(t: number): CueUpdate {
    const maxStep = this.options.maxStep ?? 1;
    // 1 ns tolerance: a step of exactly maxStep must not become a seek through float rounding.
    if (this.interrupted || this.last === null || t < this.last || t - this.last > maxStep + 1e-9) return this.seek(t);
    if (t === this.last) return { fired: [], active: this.timeline.activeAt(t), seeked: false };
    const fired = this.timeline.edgesBetween(this.last, t, this.fromSeek);
    this.fromSeek = false;
    this.last = t;
    return { fired, active: this.timeline.activeAt(t), seeked: false };
  }
}
