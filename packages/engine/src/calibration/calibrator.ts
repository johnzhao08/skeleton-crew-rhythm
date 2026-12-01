import { scheduleClick } from "../audio/click.ts";
import { SoundScheduler } from "../audio/scheduler.ts";
import { Transport } from "../audio/transport.ts";
import { CalibrationStore, type Calibration, type CalibrationProfile } from "./profile.ts";
import { analyzeTaps, clickTrack, type TapAnalysis } from "./tapTest.ts";

/** Plays a click track and maps event timestamps to the heard click time. */
export interface ClickPlayer {
  start(clicks: readonly number[]): Promise<void>;
  stop(): void;
  /** Heard click-track time at an event timestamp (performance.now ms). */
  heardAt(timestamp: number): number;
}

/** A click player on its own transport with no music, so a tap test never moves the song. */
export function clickPlayer(ctx: AudioContext): ClickPlayer {
  const transport = new Transport(ctx);
  const sounds = new SoundScheduler(transport.clock);
  return {
    async start(clicks) {
      sounds.setSounds(clicks.map((t) => ({ time: t, play: (w) => scheduleClick(ctx, w, { frequency: 1200, gain: 0.6 }) })));
      transport.clock.stop(0);
      await transport.play(0);
      sounds.resync(0);
      sounds.start();
    },
    stop() {
      sounds.stop();
      transport.pause();
    },
    heardAt(timestamp) {
      transport.clock.mapper.sample();
      return transport.clock.heardAt(timestamp);
    },
  };
}

export interface TapResult {
  analysis: TapAnalysis;
  /** The input offset to suggest, clamped to the offset limit; null with fewer than four usable taps. */
  suggestedInputOffsetMs: number | null;
}

export interface CalibratorOptions {
  /** Plays the tap test's clicks; give `ctx` for the default player. */
  player?: ClickPlayer;
  ctx?: AudioContext;
  store?: CalibrationStore;
  /** Click track tempo and length. Default 100 BPM, 16 clicks. */
  bpm?: number;
  clicks?: number;
  /** Offsets are clamped to ±limitMs. Default 200. */
  limitMs?: number;
  /** Called when a tap test finishes by itself after its last click. */
  onTapDone?: (result: TapResult) => void;
}

/**
 * The player's calibration for one setup: input and visual offsets, saved per setup,
 * and a tap test that suggests an input offset. Apps draw the controls and call in.
 */
export class Calibrator {
  private readonly store: CalibrationStore;
  private readonly player: ClickPlayer;
  private readonly clicks: number[];
  private readonly bpm: number;
  private readonly limit: number;
  private readonly onTapDone?: (result: TapResult) => void;
  private current: CalibrationProfile;
  private taps: number[] | null = null;
  private timestamps: number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private result: TapResult | null = null;

  constructor(options: CalibratorOptions) {
    if (!options.player && !options.ctx) throw new Error("Calibrator needs a player or an audio context");
    this.player = options.player ?? clickPlayer(options.ctx!);
    this.store = options.store ?? new CalibrationStore();
    this.bpm = options.bpm ?? 100;
    this.clicks = clickTrack(this.bpm, options.clicks ?? 16, 1);
    this.limit = options.limitMs ?? 200;
    this.onTapDone = options.onTapDone;
    this.current = this.store.load(this.store.activeSetup);
  }

  get profile(): Readonly<CalibrationProfile> {
    return this.current;
  }

  get calibration(): Calibration {
    return { inputOffsetMs: this.current.inputOffsetMs, visualOffsetMs: this.current.visualOffsetMs };
  }

  /** False until this setup's profile has been saved once. */
  get saved(): boolean {
    return new Date(this.current.updatedAt).getTime() > 0;
  }

  get tapping(): boolean {
    return this.taps !== null;
  }

  get lastResult(): TapResult | null {
    return this.result;
  }

  private clamp(ms: number): number {
    return Math.max(-this.limit, Math.min(this.limit, Math.round(ms)));
  }

  setOffsets(next: Partial<Calibration>): void {
    this.current = {
      ...this.current,
      ...(next.inputOffsetMs !== undefined ? { inputOffsetMs: this.clamp(next.inputOffsetMs) } : {}),
      ...(next.visualOffsetMs !== undefined ? { visualOffsetMs: this.clamp(next.visualOffsetMs) } : {}),
    };
  }

  /** Switch to a setup's saved profile; a blank name means "default". */
  useSetup(id: string): void {
    const setup = id.trim() || "default";
    this.store.activeSetup = setup;
    this.current = this.store.load(setup);
  }

  save(): void {
    this.current = this.store.save(this.current);
    this.store.activeSetup = this.current.setupId;
  }

  async startTapTest(): Promise<void> {
    this.cancelTapTest();
    this.result = null;
    await this.player.start(this.clicks);
    this.taps = [];
    this.timestamps = [];
    this.timer = setTimeout(() => {
      const r = this.finishTapTest();
      if (r) this.onTapDone?.(r);
    }, (this.clicks[this.clicks.length - 1]! + 0.8) * 1000);
  }

  /** Record a tap from its event timestamp. False when no tap test is running. */
  tap(timestamp: number): boolean {
    if (!this.taps) return false;
    this.timestamps.push(timestamp);
    this.taps.push(this.player.heardAt(timestamp));
    return true;
  }

  /** Stop the clicks and analyse the taps; the raw record is kept on the profile. Null when none is running. */
  finishTapTest(): TapResult | null {
    if (!this.taps) return null;
    const taps = this.taps;
    this.stopClicks();
    const analysis = analyzeTaps(this.clicks, taps);
    this.current = {
      ...this.current,
      lastTapTest: {
        at: new Date().toISOString(),
        bpm: this.bpm,
        clicks: [...this.clicks],
        taps,
        tapTimestamps: this.timestamps,
        medianMs: analysis.medianMs,
        meanMs: analysis.meanMs,
        stdMs: analysis.stdMs,
        used: analysis.used,
        rejected: analysis.rejected,
        mode: "audio",
      },
    };
    this.result = { analysis, suggestedInputOffsetMs: analysis.used < 4 ? null : this.clamp(analysis.suggestedInputOffsetMs) };
    return this.result;
  }

  cancelTapTest(): void {
    if (this.taps) this.stopClicks();
  }

  /** Use the last tap test's suggestion as the input offset. False when there is none. */
  applySuggestion(): boolean {
    const s = this.result?.suggestedInputOffsetMs;
    if (s === null || s === undefined) return false;
    this.setOffsets({ inputOffsetMs: s });
    return true;
  }

  private stopClicks(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.taps = null;
    this.player.stop();
  }
}
