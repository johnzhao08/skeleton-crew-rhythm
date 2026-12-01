import type { Calibration } from "../calibration/profile.ts";
import type { Judgement, JudgementSession, RawInput, Target } from "../input/judge.ts";
import type { RhythmRuntime } from "./runtime.ts";

/** The parts of RhythmRuntime a play session drives. */
export type PlayRuntime = Pick<RhythmRuntime, "running" | "seek" | "play" | "pause" | "startRun" | "endRun" | "press" | "release" | "frame"> & {
  calibration: Readonly<Calibration>;
};

/** A finished or stopped run, kept for the render-hitch replay. */
export interface RunRecord {
  targets: readonly Target[];
  inputs: readonly RawInput[];
  startMs: number;
  endMs: number;
  calibration: Readonly<Calibration>;
}

export interface PlayFrame {
  frame: ReturnType<RhythmRuntime["frame"]>;
  /** Judgements added or revised this frame, for instant feedback. */
  updated: Judgement[];
  /** Judgements that became final this frame, each reported once. */
  finals: Judgement[];
}

/** A key event as the browser delivers it. */
export interface KeyLike {
  code: string;
  timeStamp: number;
  repeat: boolean;
}

/**
 * One scored run of a chart: start it, forward key events, read each frame's
 * judgements, and finish or stop it. Every press is judged from its own event
 * timestamp. Apps decide what a judgement means and draw it.
 */
export class PlaySession {
  private session: JudgementSession | null = null;
  private targets: readonly Target[] = [];
  private reported = new Set<string>();
  private startMs = 0;
  private record: RunRecord | null = null;
  private readonly now: () => number;

  constructor(
    private readonly runtime: PlayRuntime,
    /** Lane for each game key, by key code. */
    private readonly keys: Readonly<Record<string, string>>,
    options: { now?: () => number } = {},
  ) {
    this.now = options.now ?? (() => performance.now());
  }

  get active(): boolean {
    return this.session !== null;
  }

  get lastRun(): RunRecord | null {
    return this.record;
  }

  /** Seek to `from` and play, scoring `targets`. A given `calibration` is set first; either way it is locked for the run. */
  async start(targets: readonly Target[], options: { from: number; calibration?: Calibration }): Promise<void> {
    if (this.session) this.stop();
    if (options.calibration) this.runtime.calibration = options.calibration;
    await this.runtime.seek(options.from);
    this.targets = targets;
    this.reported = new Set();
    this.session = this.runtime.startRun(targets);
    this.startMs = this.now();
    await this.runtime.play();
  }

  /** The lane of a game key, or null for any other key. Presses and releases are recorded while a run is active; held-key repeats are not. */
  key(e: KeyLike, type: "down" | "up"): string | null {
    const lane = Object.hasOwn(this.keys, e.code) ? this.keys[e.code]! : null;
    if (!lane || !this.session) return lane;
    if (type === "down" && !e.repeat) this.runtime.press(e.code, e.timeStamp);
    if (type === "up") this.runtime.release(e.code, e.timeStamp);
    return lane;
  }

  frame(): PlayFrame {
    const frame = this.runtime.frame();
    const j = this.session ? frame.judgement : null;
    return { frame, updated: j ? [...j.added, ...j.revised] : [], finals: j ? this.fresh(j.final) : [] };
  }

  /** The song ended: close every open window and return the final judgements not yet reported. */
  finish(): Judgement[] {
    if (!this.session) return [];
    const closing = this.runtime.endRun();
    this.close();
    return this.fresh(closing);
  }

  /** Abandon the run. Nothing more is judged. */
  stop(): void {
    if (!this.session) return;
    this.runtime.endRun();
    this.close();
  }

  private fresh(js: readonly Judgement[]): Judgement[] {
    const out = js.filter((j) => !this.reported.has(j.targetId));
    for (const j of out) this.reported.add(j.targetId);
    return out;
  }

  private close(): void {
    const s = this.session!;
    this.session = null;
    this.runtime.pause();
    this.record = { targets: this.targets, inputs: [...s.inputs()], startMs: this.startMs, endMs: this.now(), calibration: { ...s.calibration } };
  }
}
