import type { SongClock } from "../clock/clock.ts";
import type { TapTestRecord } from "./profile.ts";

export interface TapPair {
  click: number;
  tap: number;
  errorMs: number;
  rejected: boolean;
}

/**
 * Signs that the suggested offset may be unreliable:
 * - near-early-edge / near-late-edge: the median is within 40 ms of a pairing
 *   window edge, so some taps may have paired with the wrong click.
 * - wide-spread: the standard deviation is over 60 ms.
 * - many-unpaired: with at least 4 taps, under 75% of them paired with a click.
 */
export type TapWarning = "near-early-edge" | "near-late-edge" | "wide-spread" | "many-unpaired";

/** Distance (ms) from a window edge within which the median counts as near it. */
const EDGE_WARNING_MS = 40;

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
  warnings: TapWarning[];
}

/** Float tolerance (s): an error within this of a window edge counts as on that edge. */
const EDGE_TOLERANCE = 1e-9;

/** Evenly spaced click times. */
export function clickTrack(bpm: number, count: number, start = 1): number[] {
  return Array.from({ length: count }, (_, i) => start + (i * 60) / bpm);
}

/**
 * Pair each tap with a click and estimate the combined setup and player bias.
 * A tap pairs with the click whose error (tap - click) lies in
 * [-earlyLimit, interval - earlyLimit), where interval is the mean click
 * spacing. The window is skewed late because output and input latency only
 * ever make taps late: with a symmetric half-beat window, a bias larger than
 * half a beat would pair each tap with the next click and report a large
 * early error instead. Each click takes at most one tap (the first); taps in
 * no window are ignored. Both edges allow 1 ns of float error, so an error of
 * -earlyLimit stays with its click and interval - earlyLimit moves to the
 * next click. The first `discardFirst` pairs are dropped as
 * warm-up, and outliers beyond 3 scaled MADs (at least 40 ms) from the median
 * are rejected.
 */
export function analyzeTaps(
  clicks: readonly number[],
  taps: readonly number[],
  options: { discardFirst?: number; earlyLimitMs?: number } = {},
): TapAnalysis {
  const sortedClicks = [...clicks].sort((a, b) => a - b);
  const interval = sortedClicks.length > 1 ? (sortedClicks[sortedClicks.length - 1]! - sortedClicks[0]!) / (sortedClicks.length - 1) : 1;
  const earlyLimit = (options.earlyLimitMs ?? 150) / 1000;
  const usedClicks = new Set<number>();
  const pairs: TapPair[] = [];
  for (const tap of [...taps].sort((a, b) => a - b)) {
    const match = sortedClicks.findIndex(
      (click) => tap - click >= -earlyLimit - EDGE_TOLERANCE && tap - click < interval - earlyLimit - EDGE_TOLERANCE,
    );
    if (match < 0 || usedClicks.has(match)) continue;
    usedClicks.add(match);
    pairs.push({ click: sortedClicks[match]!, tap, errorMs: (tap - sortedClicks[match]!) * 1000, rejected: false });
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
  const earlyLimitMs = earlyLimit * 1000;
  const warnings: TapWarning[] = [];
  if (errs.length && medianMs < -earlyLimitMs + EDGE_WARNING_MS) warnings.push("near-early-edge");
  if (errs.length && medianMs > interval * 1000 - earlyLimitMs - EDGE_WARNING_MS) warnings.push("near-late-edge");
  if (stdMs > 60) warnings.push("wide-spread");
  if (taps.length >= 4 && pairs.length < 0.75 * taps.length) warnings.push("many-unpaired");
  return {
    pairs,
    used: errs.length,
    rejected: pairs.length - errs.length,
    medianMs,
    meanMs,
    stdMs,
    suggestedInputOffsetMs: Math.round(medianMs),
    quality: errs.length < 8 ? "too-few" : stdMs > 35 ? "noisy" : "good",
    warnings,
  };
}

/**
 * Collects taps against a click track using event timestamps. In "visual" mode
 * the player taps to flashes instead of clicks, which measures display plus
 * input delay (see suggestVisualOffsetMs).
 */
export class TapTest {
  readonly taps: number[] = [];
  readonly timestamps: number[] = [];

  constructor(
    private readonly clock: SongClock,
    readonly clicks: readonly number[],
    readonly bpm: number,
    readonly mode: "audio" | "visual" = "audio",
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
      mode: this.mode,
    };
  }
}

/**
 * Visual offset from a visual tap test. Tapping to a flash measures display
 * delay plus input delay; subtracting the input offset leaves the display
 * delay, which is the visual offset.
 */
export function suggestVisualOffsetMs(visualTapMedianMs: number, inputOffsetMs: number): number {
  return Math.round(visualTapMedianMs - inputOffsetMs);
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
