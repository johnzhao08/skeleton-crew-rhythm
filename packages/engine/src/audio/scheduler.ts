import type { SongClock } from "../clock/clock.ts";

export interface ScheduledSound {
  /** Song time the sound should start at. */
  time: number;
  /** Create and start the sound at an exact context time; return it for cancellation. */
  play: (when: number) => AudioScheduledSourceNode | void;
}

/**
 * Pure cursor over time-sorted items: hands out each item once as the window
 * moves forward. `reset` re-positions after a seek without emitting the past.
 */
export class LookaheadCursor<T extends { time: number }> {
  private items: T[] = [];
  private index = 0;

  constructor(items: readonly T[] = []) {
    this.setItems(items);
  }

  setItems(items: readonly T[], from = -Infinity): void {
    this.items = [...items].sort((a, b) => a.time - b.time);
    this.reset(from);
  }

  /** Next items will be those with time >= t. */
  reset(t: number): void {
    let lo = 0;
    let hi = this.items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.items[mid]!.time < t) lo = mid + 1;
      else hi = mid;
    }
    this.index = lo;
  }

  /** Items with time < until, not yet taken. */
  take(until: number): T[] {
    const out: T[] = [];
    while (this.index < this.items.length && this.items[this.index]!.time < until) out.push(this.items[this.index++]!);
    return out;
  }
}

/**
 * Schedules one-shot sounds ahead of time on the audio clock (the "two clocks"
 * pattern): a coarse timer looks `lookahead` seconds ahead and starts each sound
 * sample-accurately with source.start(when).
 */
export class SoundScheduler {
  private readonly cursor = new LookaheadCursor<ScheduledSound>();
  /** Nodes started and not yet "ended"; stopped on resync/stop. */
  private readonly pending = new Set<AudioScheduledSourceNode>();
  private timer: ReturnType<typeof setInterval> | null = null;
  lookahead: number;
  interval: number;

  constructor(
    private readonly clock: SongClock,
    options: { lookahead?: number; interval?: number } = {},
  ) {
    this.lookahead = options.lookahead ?? 0.15;
    this.interval = options.interval ?? 25;
  }

  setSounds(sounds: readonly ScheduledSound[]): void {
    this.cancelPending();
    this.cursor.setItems(sounds, this.clock.scheduledPosition());
  }

  /** Call after the transport starts or seeks. Sounds before `songTime` are skipped. */
  resync(songTime: number): void {
    this.cancelPending();
    this.cursor.reset(songTime);
    if (this.clock.isPlaying) this.tick();
  }

  start(): void {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.interval);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.cancelPending();
  }

  tick(): void {
    if (!this.clock.isPlaying) return;
    const now = this.clock.ctx.currentTime;
    const horizon = this.clock.scheduledPosition() + this.lookahead;
    for (const s of this.cursor.take(horizon)) {
      const when = this.clock.contextAtSong(s.time);
      if (when < now - 0.005) continue; // Too late to be on time; drop rather than play late.
      const node = s.play(Math.max(when, now));
      if (node) this.track(node);
    }
  }

  private track(node: AudioScheduledSourceNode): void {
    this.pending.add(node);
    node.addEventListener?.("ended", () => this.pending.delete(node));
  }

  private cancelPending(): void {
    const nodes = [...this.pending];
    this.pending.clear();
    for (const node of nodes) {
      try {
        node.stop();
      } catch {
        /* already stopped */
      }
    }
  }
}
