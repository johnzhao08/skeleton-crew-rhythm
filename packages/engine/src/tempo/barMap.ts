import type { BeatGrid } from "./beatGrid.ts";

/** Tolerance for beat indices that land on a bar line within float error. */
const EPS = 1e-9;

interface Segment {
  /** Grid beat index where this meter starts; beat 1 of bar `bar`. */
  beat: number;
  bar: number;
  beatsPerBar: number;
}

/**
 * Maps song time to bars and beats on top of a beat grid. Each mark starts a
 * new bar at a grid beat and sets the beats per bar until the next mark. A bar
 * cut short by the next mark still counts as one bar. Bars count from 1 at the
 * first mark; earlier times count backwards with the first mark's meter.
 */
export class BarMap {
  private readonly segments: readonly Segment[];

  constructor(
    private readonly grid: BeatGrid,
    marks: readonly { beat: number; beatsPerBar: number }[],
  ) {
    if (marks.length === 0) throw new Error("BarMap needs at least one meter mark");
    for (const m of marks) {
      if (!Number.isFinite(m.beat)) throw new Error(`Meter mark beat ${m.beat} is not finite`);
      if (!Number.isInteger(m.beatsPerBar) || m.beatsPerBar < 1) throw new Error(`Meter mark beatsPerBar ${m.beatsPerBar} is not a positive integer`);
    }
    const sorted = [...marks].sort((a, b) => a.beat - b.beat);
    const segments: Segment[] = [];
    for (const m of sorted) {
      const prev = segments[segments.length - 1];
      if (prev && m.beat - prev.beat < EPS) throw new Error(`Two meter marks share beat ${m.beat}`);
      const bar = prev ? prev.bar + Math.ceil((m.beat - prev.beat) / prev.beatsPerBar - EPS) : 1;
      segments.push({ beat: m.beat, bar, beatsPerBar: m.beatsPerBar });
    }
    this.segments = segments;
  }

  /** Bar and beat at song time t. bar is an integer (1-based from the first mark), beat is 1-based and fractional within the bar. */
  position(t: number): { bar: number; beat: number; beatsPerBar: number } {
    const b = this.grid.beatAt(t);
    let seg = this.segments[0]!;
    for (const s of this.segments) if (s.beat <= b + EPS) seg = s;
    const rel = b - seg.beat;
    const bars = Math.floor(rel / seg.beatsPerBar + EPS);
    const beat = Math.max(1, rel - bars * seg.beatsPerBar + 1);
    return { bar: seg.bar + bars, beat, beatsPerBar: seg.beatsPerBar };
  }

  /** Song time of `beat` (1-based, fractional allowed) in `bar`. */
  timeAt(bar: number, beat = 1): number {
    let seg = this.segments[0]!;
    for (const s of this.segments) if (s.bar <= bar) seg = s;
    return this.grid.timeAt(seg.beat + (bar - seg.bar) * seg.beatsPerBar + (beat - 1));
  }

  /** Start time of the bar containing t. */
  barStart(t: number): number {
    return this.timeAt(this.position(t).bar);
  }
}
