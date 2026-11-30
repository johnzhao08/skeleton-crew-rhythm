import { SoundScheduler, type ScheduledSound } from "../audio/scheduler.ts";
import { Transport } from "../audio/transport.ts";
import { lockCalibration, NEUTRAL_CALIBRATION, visualSongTime, type Calibration } from "../calibration/profile.ts";
import { targetsFromCues, type CompiledChart } from "../chart/compile.ts";
import type { CompiledCue } from "../chart/types.ts";
import { SongClock } from "../clock/clock.ts";
import { CuePlayer, CueTimeline, type CueUpdate } from "../cues/timeline.ts";
import {
  DEFAULT_WINDOWS,
  JudgementSession,
  type Judgement,
  type JudgementSessionOptions,
  type JudgementUpdate,
  type JudgeWindows,
  type RawInput,
  type Target,
} from "../input/judge.ts";
import type { InterruptionKind, InterruptionWatcher } from "./interruptions.ts";

export interface RuntimeOptions {
  buffer?: AudioBuffer | null;
  /** Default NEUTRAL_CALIBRATION. */
  calibration?: Calibration;
  /** Default DEFAULT_WINDOWS. */
  windows?: JudgeWindows;
  /** keyLanes and finalizeAfter for scored runs. */
  judgement?: JudgementSessionOptions;
  /** Default new SongClock(ctx). */
  clock?: SongClock;
  /** Default null: no interruption handling. */
  interruptions?: InterruptionWatcher | null;
  /** Pause playback when the page is hidden or the context suspends. Default false. */
  pauseOnInterrupt?: boolean;
}

export interface FrameState {
  /** Song time the listener hears now. */
  heard: number;
  /** Song time to draw (heard plus the visual offset). */
  visual: number;
  playing: boolean;
  cues: CueUpdate;
  /** Judgement changes when a run is active, else null. */
  judgement: JudgementUpdate | null;
}

export type SoundFor = (cue: CompiledCue) => ScheduledSound["play"] | null;

type RuntimeEvent = "ended" | "interrupted" | "resumed";
type RuntimeListener = (e: { paused?: boolean }) => void;

/**
 * Wires one Transport, SoundScheduler, CuePlayer and scored run together in the
 * right order, so seeks resync sounds and cues and a frame samples the clock once.
 */
export class RhythmRuntime {
  readonly transport: Transport;
  private readonly sounds: SoundScheduler;
  private player: CuePlayer | null = null;
  private chart: CompiledChart | null = null;
  private cal: Readonly<Calibration>;
  private readonly windows: JudgeWindows;
  private readonly judgementOptions: JudgementSessionOptions;
  private session: JudgementSession | null = null;
  private soundsActive = false;
  /** Song position the transport last started playing from. */
  private playedFrom = 0;
  /**
   * Visual start of the last play or seek. During the start delay the heard (and visual) time is
   * still before it; cue updates are held at this floor so pre-roll cues never fire.
   */
  private cueFloor: number | null = null;
  /** The first frame after a play or seek reports seeked, so apps rebuild their visual state. */
  private reportSeek = false;
  /** Song position of the last play or seek; sounds before it are never scheduled. */
  private soundFloor = -Infinity;
  private readonly watcher: InterruptionWatcher | null;
  private readonly pauseOnInterrupt: boolean;
  private readonly listeners = new Map<RuntimeEvent, Set<RuntimeListener>>();
  private readonly unsubscribe: (() => void)[] = [];

  constructor(ctx: AudioContext, options: RuntimeOptions = {}) {
    this.transport = new Transport(ctx, options.buffer ?? null, options.clock ?? new SongClock(ctx));
    this.sounds = new SoundScheduler(this.transport.clock);
    this.cal = lockCalibration(options.calibration ?? NEUTRAL_CALIBRATION);
    this.windows = options.windows ?? DEFAULT_WINDOWS;
    this.judgementOptions = options.judgement ?? {};
    this.watcher = options.interruptions ?? null;
    this.pauseOnInterrupt = options.pauseOnInterrupt ?? false;
    this.unsubscribe.push(
      this.transport.on("play", (from) => {
        this.playedFrom = from;
      }),
      this.transport.on("ended", () => {
        this.stopSounds();
        this.emit("ended", {});
      }),
    );
    if (this.watcher) this.unsubscribe.push(this.watcher.on((e) => this.onInterruption(e.kind)));
  }

  get clock(): SongClock {
    return this.transport.clock;
  }

  get compiled(): CompiledChart | null {
    return this.chart;
  }

  get calibration(): Readonly<Calibration> {
    return this.cal;
  }

  /** Throws while a scored run is active: calibration is locked for the run. */
  set calibration(c: Calibration) {
    if (this.session) throw new Error("Calibration is locked while a scored run is active");
    this.cal = lockCalibration(c);
  }

  get running(): boolean {
    return this.session !== null;
  }

  get soundsRunning(): boolean {
    return this.soundsActive;
  }

  setBuffer(buffer: AudioBuffer | null): void {
    this.transport.setBuffer(buffer);
    this.stopSounds();
  }

  setChart(compiled: CompiledChart | null, soundFor?: SoundFor): void {
    this.chart = compiled;
    if (!compiled) {
      this.player = null;
      this.sounds.setSounds([]);
      return;
    }
    const timeline = new CueTimeline(compiled.cues);
    // An edited chart at the current position: only edges after it fire.
    if (this.player && this.player.position !== null) this.player.replaceTimeline(timeline);
    else this.player = new CuePlayer(timeline, { maxStep: Infinity });
    const list: ScheduledSound[] = [];
    if (soundFor) {
      for (const cue of compiled.cues) {
        const play = soundFor(cue);
        if (play) list.push({ time: cue.start, play });
      }
    }
    this.sounds.setSounds(list);
    // During the start delay the scheduled position is still before the play position.
    if (this.transport.isPlaying) this.sounds.resync(Math.max(this.clock.scheduledPosition(), this.soundFloor));
  }

  async play(from?: number): Promise<void> {
    await this.transport.play(from);
    if (this.transport.isPlaying) {
      // Resync from the requested start, not the scheduled position, which sits one start delay earlier.
      this.soundFloor = this.playedFrom;
      this.sounds.resync(this.playedFrom);
      this.startSounds();
      this.cueFloor = visualSongTime(this.playedFrom, this.cal);
      this.player?.seek(this.cueFloor);
      this.reportSeek = true;
    } else {
      this.player?.seek(visualSongTime(this.transport.position(), this.cal));
      this.reportSeek = true;
    }
  }

  pause(): void {
    this.cueFloor = null;
    this.transport.pause();
    this.stopSounds();
  }

  async seek(t: number): Promise<void> {
    await this.transport.seek(t);
    this.soundFloor = t;
    this.sounds.resync(t);
    if (this.transport.isPlaying) this.startSounds();
    const visual = visualSongTime(t, this.cal);
    this.cueFloor = this.transport.isPlaying ? visual : null;
    this.player?.seek(visual);
    this.reportSeek = true;
  }

  /** Start a scored run with the current calibration locked. Targets default to the chart's judged cues. */
  startRun(targets?: readonly Target[]): JudgementSession {
    if (this.session) throw new Error("A scored run is already active");
    if (!targets && !this.chart) throw new Error("startRun needs a chart or explicit targets");
    const list = targets ?? targetsFromCues(this.chart!.cues);
    this.session = new JudgementSession(list, this.cal, this.windows, this.judgementOptions);
    return this.session;
  }

  /** Close every open window, return the run's judgements and end the run. */
  endRun(): Judgement[] {
    const session = this.session;
    if (!session) return [];
    session.advance(this.transport.position() + 10);
    this.session = null;
    return session.judgements();
  }

  press(key: string, timestamp: number, lane?: string): RawInput | null {
    return this.session?.record(key, timestamp, this.clock.heardAt(timestamp), lane) ?? null;
  }

  release(key: string, timestamp: number, lane?: string): RawInput | null {
    return this.session?.release(key, timestamp, this.clock.heardAt(timestamp), lane) ?? null;
  }

  /** Call once per rendered frame. */
  frame(): FrameState {
    this.clock.mapper.sample();
    const heard = this.transport.position();
    const visual = visualSongTime(heard, this.cal);
    let cues: CueUpdate;
    if (this.reportSeek) {
      // The first frame after a play or seek only reports the seek, at the start position, so a
      // late first frame never mixes "seeked" with fired edges; the next frame crosses them.
      this.reportSeek = false;
      const at = this.cueFloor ?? visual;
      cues = { ...(this.player ? this.player.update(at) : { fired: [], active: [] }), fired: [], seeked: true };
    } else {
      let cueTime = visual;
      if (this.cueFloor !== null) {
        if (visual < this.cueFloor) cueTime = this.cueFloor;
        else this.cueFloor = null;
      }
      cues = this.player ? this.player.update(cueTime) : { fired: [], active: [], seeked: false };
    }
    const judgement = this.session ? this.session.advance(heard) : null;
    return { heard, visual, playing: this.transport.isPlaying, cues, judgement };
  }

  on(event: RuntimeEvent, fn: RuntimeListener): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  /** Stop playback and detach from the transport and the watcher. A passed-in watcher stays alive. */
  dispose(): void {
    this.pause();
    for (const off of this.unsubscribe.splice(0)) off();
    this.listeners.clear();
  }

  private onInterruption(kind: InterruptionKind): void {
    if (kind === "hidden" || kind === "suspended") {
      this.player?.interrupt();
      const pause = this.pauseOnInterrupt && this.transport.isPlaying;
      if (pause) this.pause();
      this.emit("interrupted", { paused: pause });
    } else if (!this.watcher!.interrupted) {
      this.emit("resumed", {});
    }
  }

  private startSounds(): void {
    this.sounds.start();
    this.soundsActive = true;
  }

  private stopSounds(): void {
    this.sounds.stop();
    this.soundsActive = false;
  }

  private emit(event: RuntimeEvent, e: { paused?: boolean }): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) fn(e);
  }
}
