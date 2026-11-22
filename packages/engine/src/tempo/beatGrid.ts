/**
 * A beat grid maps song time (seconds in the recording) to a fractional beat
 * index and back. It is built from beat marker times, so beat-based intervals
 * follow tempo changes: "two beats earlier" is measured on the local tempo.
 *
 * Between markers time is linear. Before the first and after the last marker
 * the edge interval is extrapolated.
 */
export class BeatGrid {
  readonly times: readonly number[];

  constructor(times: readonly number[]) {
    if (times.length < 2) throw new Error("BeatGrid needs at least two beats");
    for (let i = 1; i < times.length; i++) {
      if (!(times[i]! > times[i - 1]!)) {
        throw new Error(`Beat times must increase strictly (index ${i})`);
      }
    }
    this.times = Object.freeze([...times]);
  }

  /** Build a grid from tempo segments, e.g. 100 BPM then 128 BPM from 9.6 s. */
  static fromTempo(
    segments: readonly { startTime: number; bpm: number }[],
    endTime: number,
    firstBeat = segments[0]?.startTime ?? 0,
  ): BeatGrid {
    if (segments.length === 0) throw new Error("Need at least one tempo segment");
    const sorted = [...segments].sort((a, b) => a.startTime - b.startTime);
    const times: number[] = [];
    let t = firstBeat;
    while (t <= endTime + 1e-9) {
      times.push(t);
      let seg = sorted[0]!;
      for (const s of sorted) if (s.startTime <= t + 1e-9) seg = s;
      t += 60 / seg.bpm;
    }
    return new BeatGrid(times);
  }

  get length(): number {
    return this.times.length;
  }

  /** Index i such that times[i] <= t < times[i+1], clamped to [0, n-2]. */
  private segmentAt(t: number): number {
    const ts = this.times;
    let lo = 0;
    let hi = ts.length - 2;
    if (t <= ts[0]!) return 0;
    if (t >= ts[ts.length - 1]!) return ts.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ts[mid]! <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Fractional beat index at song time t. */
  beatAt(t: number): number {
    const i = this.segmentAt(t);
    const a = this.times[i]!;
    const b = this.times[i + 1]!;
    return i + (t - a) / (b - a);
  }

  /** Song time of fractional beat index. */
  timeAt(beat: number): number {
    const n = this.times.length;
    const i = Math.min(Math.max(Math.floor(beat), 0), n - 2);
    const a = this.times[i]!;
    const b = this.times[i + 1]!;
    return a + (beat - i) * (b - a);
  }

  /** Move a song time by a number of beats on the local tempo. */
  shift(t: number, beats: number): number {
    return this.timeAt(this.beatAt(t) + beats);
  }

  /** Local tempo in BPM at time t. */
  bpmAt(t: number): number {
    const i = this.segmentAt(t);
    return 60 / (this.times[i + 1]! - this.times[i]!);
  }

  /** Nearest grid position at a beat subdivision (1 = beats, 2 = eighths, ...). */
  snap(t: number, subdivision = 1): { beat: number; time: number } {
    const beat = Math.round(this.beatAt(t) * subdivision) / subdivision;
    return { beat, time: this.timeAt(beat) };
  }

  /** True when t lies inside the marked range (no extrapolation). */
  covers(t: number): boolean {
    return t >= this.times[0]! && t <= this.times[this.times.length - 1]!;
  }
}
