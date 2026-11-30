/** The parts of AudioContext the clock needs; a fake can stand in for tests. */
export interface AudioClockLike {
  readonly currentTime: number;
  readonly baseLatency?: number;
  readonly outputLatency?: number;
  getOutputTimestamp?(): { contextTime?: number; performanceTime?: number };
}

export interface ClockMapperOptions {
  /** Samples kept for the median. */
  window?: number;
  /** Offset jump (s) treated as a discontinuity, e.g. after suspend/resume. */
  resetThreshold?: number;
}

/**
 * Maps the performance clock (event timestamps, rAF) onto the *audible*
 * audio-context time, i.e. the context time currently leaving the speakers.
 *
 * Uses getOutputTimestamp() when available, otherwise currentTime minus the
 * reported output latency. Raw readings jitter by a render quantum or more, so
 * the mapping is the median of recent (contextTime − performanceTime) offsets.
 */
export class ClockMapper {
  private readonly samples: number[] = [];
  private readonly window: number;
  private readonly resetThreshold: number;
  private cached: number | null = null;
  /** Which source the last sample came from, for diagnostics. */
  source: "output-timestamp" | "latency-estimate" | "none" = "none";

  constructor(
    private readonly ctx: AudioClockLike,
    private readonly perfNow: () => number = () => performance.now(),
    options: ClockMapperOptions = {},
  ) {
    this.window = options.window ?? 31;
    this.resetThreshold = options.resetThreshold ?? 0.05;
  }

  /** Take one reading. Call every frame (and before mapping a batch of events). */
  sample(): void {
    let ctxT: number;
    let perfT: number;
    const ts = this.ctx.getOutputTimestamp?.();
    if (ts && ts.performanceTime && ts.performanceTime > 0 && ts.contextTime !== undefined && ts.contextTime > 0) {
      ctxT = ts.contextTime;
      perfT = ts.performanceTime;
      this.source = "output-timestamp";
    } else {
      ctxT = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
      perfT = this.perfNow();
      this.source = "latency-estimate";
    }
    const offset = ctxT - perfT / 1000;
    const current = this.offset();
    if (current !== null && Math.abs(offset - current) > this.resetThreshold) this.samples.length = 0;
    this.samples.push(offset);
    if (this.samples.length > this.window) this.samples.shift();
    this.cached = null;
  }

  /** Median offset (audible context seconds − performance seconds), or null before any sample. */
  offset(): number | null {
    if (!this.samples.length) return null;
    if (this.cached === null) {
      const s = [...this.samples].sort((a, b) => a - b);
      this.cached = s[s.length >> 1]!;
    }
    return this.cached;
  }

  /** Audible context time at a performance timestamp (ms). */
  audibleContextTime(perfMs: number): number {
    if (this.offset() === null) this.sample();
    return perfMs / 1000 + this.offset()!;
  }

  /** Estimated delay from scheduling (currentTime) to the speaker, seconds. */
  outputDelay(): number {
    return this.ctx.currentTime - this.audibleContextTime(this.perfNow());
  }

  reset(): void {
    this.samples.length = 0;
    this.cached = null;
  }
}

/**
 * Song position as a function of audio-context time. While playing,
 * song = anchorSong + (ctx − anchorCtx). The audio graph is scheduled in
 * context time, so this is the single timing reference for audio and input.
 */
export class SongClock {
  readonly mapper: ClockMapper;
  private playing = false;
  /** Not playing, but still advancing with the context until `end` (the output tail). */
  private runningOut = false;
  private end = Infinity;
  private anchorCtx = 0;
  private anchorSong = 0;

  constructor(
    readonly ctx: AudioClockLike,
    readonly perfNow: () => number = () => performance.now(),
    mapper?: ClockMapper,
  ) {
    this.mapper = mapper ?? new ClockMapper(ctx, perfNow);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Song time `songPos` will be rendered at context time `atCtx`. */
  start(songPos: number, atCtx: number): void {
    this.playing = true;
    this.runningOut = false;
    this.anchorSong = songPos;
    this.anchorCtx = atCtx;
  }

  /**
   * Stop playing but keep advancing: `songPos` is rendered at context time
   * `atCtx`, and the position then holds at `end`. Used for the audio still on
   * its way to the listener after the last sample was rendered.
   */
  runOut(songPos: number, atCtx: number, end: number): void {
    this.playing = false;
    this.runningOut = true;
    this.anchorSong = songPos;
    this.anchorCtx = atCtx;
    this.end = end;
  }

  /** Freeze at a song position. */
  stop(songPos = this.scheduledPosition()): void {
    this.playing = false;
    this.runningOut = false;
    this.anchorSong = songPos;
  }

  songAtContext(ctxTime: number): number {
    if (this.playing) return this.anchorSong + (ctxTime - this.anchorCtx);
    if (this.runningOut) return Math.min(this.end, this.anchorSong + (ctxTime - this.anchorCtx));
    return this.anchorSong;
  }

  contextAtSong(songTime: number): number {
    return this.anchorCtx + (songTime - this.anchorSong);
  }

  /** Song position being rendered now (ahead of what is heard). */
  scheduledPosition(): number {
    return this.songAtContext(this.ctx.currentTime);
  }

  /** Song time the listener hears at a performance timestamp, e.g. KeyboardEvent.timeStamp. */
  heardAt(perfMs: number): number {
    if (!this.playing && !this.runningOut) return this.anchorSong;
    return this.songAtContext(this.mapper.audibleContextTime(perfMs));
  }

  /** Song time the listener hears right now. */
  heard(): number {
    return this.heardAt(this.perfNow());
  }
}
