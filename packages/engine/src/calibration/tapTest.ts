import type { SongClock } from "../clock/clock.ts";
import type { TapTestRecord } from "./profile.ts";

export interface TapPair {
  click: number;
  tap: number;
  errorMs: number;
  rejected: boolean;
}

export interface TapAnalysis {
  pairs: TapPair[];
  used: number;
  rejected: number;
  medianMs: number;
  meanMs: number;
  stdMs: number;
  /** Suggested input offset: the median, robust to stray taps. */
  suggestedInputOffsetMs: number;
  /** Rough quality: "good" when consistent and enough taps. */
  quality: "good" | "noisy" | "too-few";
}

/** Evenly spaced click times. */
export function clickTrack(bpm: number, count: number, start = 1): number[] {
  return Array.from({ length: count }, (_, i) => start + (i * 60) / bpm);
}

/**
 * Pair each tap with its nearest click and estimate the combined setup and
 * player bias. Taps further than half a beat from any click are ignored, the
 * first `discardFirst` pairs are dropped as warm-up, and outliers beyond
 * 3 scaled MADs (at least 40 ms) from the median are rejected.
 */
export function analyzeTaps(clicks: readonly number[], taps: readonly number[], options: { discardFirst?: number } = {}): TapAnalysis {
  const sortedClicks = [...clicks].sort((a, b) => a - b);
  const interval = sortedClicks.length > 1 ? (sortedClicks[sortedClicks.length - 1]! - sortedClicks[0]!) / (sortedClicks.length - 1) : 1;
  const usedClicks = new Set<number>();
  const pairs: TapPair[] = [];
  for (const tap of [...taps].sort((a, b) => a - b)) {
    let best = -1;
    for (let i = 0; i < sortedClicks.length; i++) {
      if (best < 0 || Math.abs(sortedClicks[i]! - tap) < Math.abs(sortedClicks[best]! - tap)) best = i;
    }
    if (best < 0 || Math.abs(sortedClicks[best]! - tap) > interval / 2 || usedClicks.has(best)) continue;
    usedClicks.add(best);
    pairs.push({ click: sortedClicks[best]!, tap, errorMs: (tap - sortedClicks[best]!) * 1000, rejected: false });
  }
  const discard = options.discardFirst ?? 2;
  for (let i = 0; i < Math.min(discard, pairs.length - 4); i++) pairs[i]!.rejected = true;

  const med0 = median(pairs.filter((p) => !p.rejected).map((p) => p.errorMs));
  const mad = median(pairs.filter((p) => !p.rejected).map((p) => Math.abs(p.errorMs - med0))) * 1.4826;
  const limit = Math.max(40, 3 * mad);
  for (const p of pairs) if (Math.abs(p.errorMs - med0) > limit) p.rejected = true;

  const errs = pairs.filter((p) => !p.rejected).map((p) => p.errorMs);
  const meanMs = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0;
  const stdMs = errs.length > 1 ? Math.sqrt(errs.reduce((a, e) => a + (e - meanMs) ** 2, 0) / (errs.length - 1)) : 0;
  const medianMs = median(errs);
  return {
    pairs,
    used: errs.length,
    rejected: pairs.length - errs.length,
    medianMs,
    meanMs,
    stdMs,
    suggestedInputOffsetMs: Math.round(medianMs),
    quality: errs.length < 8 ? "too-few" : stdMs > 35 ? "noisy" : "good",
  };
}

/** Collects taps against a click track using event timestamps. */
export class TapTest {
  readonly taps: number[] = [];
  readonly timestamps: number[] = [];

  constructor(
    private readonly clock: SongClock,
    readonly clicks: readonly number[],
    readonly bpm: number,
  ) {}

  /** Record a tap from an event timestamp (performance.now ms). */
  tap(eventTimestamp: number): void {
    this.timestamps.push(eventTimestamp);
    this.taps.push(this.clock.heardAt(eventTimestamp));
  }

  analyze(): TapAnalysis {
    return analyzeTaps(this.clicks, this.taps);
  }

  record(): TapTestRecord {
    const a = this.analyze();
    return {
      at: new Date().toISOString(),
      bpm: this.bpm,
      clicks: [...this.clicks],
      taps: [...this.taps],
      tapTimestamps: [...this.timestamps],
      medianMs: a.medianMs,
      meanMs: a.meanMs,
      stdMs: a.stdMs,
      used: a.used,
      rejected: a.rejected,
    };
  }
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
