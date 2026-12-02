import { inputSongTime, scheduleClick, type AnalysisProgress, type AnalysisResult, type Calibration, type Chart, type RhythmRuntime, type SoundFor } from "@skeleton-crew/engine";
import { analyzeTrack, auditionCues, compileFor, exportChart, newChart, type Track } from "./io.ts";
import type { EditorPlugin } from "./plugin.ts";
import { recordTaps, TapRecorder, type RecordOptions } from "./record.ts";

/** The parts of RhythmRuntime a take plays on. */
export type TakeRuntime = Pick<RhythmRuntime, "setBuffer" | "setChart" | "seek" | "play" | "pause"> & {
  calibration: Readonly<Calibration>;
  clock: Pick<RhythmRuntime["clock"], "heardAt">;
  transport: { ctx: BaseAudioContext };
};

export interface AuthoringOptions {
  /** Builds the analysis worker (Vite needs the app to make it from its own URL). */
  worker?: () => Worker;
  /** Replaces the analysis, e.g. in tests. */
  analyze?: (track: Track, onProgress?: (p: AnalysisProgress) => void) => Promise<Pick<AnalysisResult, "beats" | "onsets">>;
}

/**
 * A creator's authoring session on one track: a draft chart built from takes the
 * creator plays along to, with undo, clear and export. The app draws the controls
 * and forwards key events; the plugin decides what a hit becomes.
 */
export class AuthoringSession {
  private current: { track: Track; chart: Chart } | null = null;
  private history: Chart[] = [];
  private take: { recorder: TapRecorder; runtime: TakeRuntime; earliest: number } | null = null;
  private readonly analyze: NonNullable<AuthoringOptions["analyze"]>;

  constructor(
    private readonly plugin: EditorPlugin,
    private readonly options: RecordOptions,
    settings: AuthoringOptions = {},
  ) {
    this.analyze = settings.analyze ?? ((track, onProgress) => analyzeTrack(track, { worker: settings.worker, onProgress }));
  }

  get track(): Track | null {
    return this.current?.track ?? null;
  }

  get chart(): Chart | null {
    return this.current?.chart ?? null;
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  get recording(): boolean {
    return this.take !== null;
  }

  /** The draft for `track`, analysing it the first time it is opened. */
  async open(track: Track, onProgress?: (p: AnalysisProgress) => void): Promise<Chart> {
    if (this.current?.track === track) return this.current.chart;
    const result = await this.analyze(track, onProgress);
    this.current = { track, chart: newChart(track.recording, result, track.recording.name.replace(/\.[^.]+$/, "")) };
    this.history = [];
    return this.current.chart;
  }

  /**
   * Play the track with the draft's cues, optionally clicking on beats or onsets, and record
   * keys until `finishTake`. `sound` plays the plugin's own cues. `from` is the song time to
   * start at (default 0; before 0 s is silence), and presses before `earliest` are ignored.
   */
  async startTake(
    runtime: TakeRuntime,
    options: { clicks?: "beats" | "onsets" | "none"; sound?: SoundFor; from?: number; earliest?: number } = {},
  ): Promise<void> {
    if (!this.current) throw new Error("Open a track before recording a take");
    if (this.take) this.finishTake();
    const compiled = compileFor(this.plugin, this.current.chart);
    const markers = options.clicks === "beats" ? this.current.chart.beats : options.clicks === "onsets" ? this.current.chart.onsets : [];
    const ctx = runtime.transport.ctx;
    runtime.setBuffer(this.current.track.buffer);
    runtime.setChart({ ...compiled, cues: [...compiled.cues, ...auditionCues(markers)] }, (c) =>
      c.kind === "audition" ? (w) => scheduleClick(ctx, w, { frequency: Number(c.data.frequency), gain: 0.25 }) : (options.sound?.(c) ?? null),
    );
    this.take = { recorder: new TapRecorder(), runtime, earliest: options.earliest ?? -Infinity };
    await runtime.seek(options.from ?? 0);
    await runtime.play();
  }

  /** A lane key went down or up at an event timestamp. Ignored outside a take. */
  key(lane: string, timestamp: number, type: "down" | "up"): void {
    if (!this.take) return;
    const { runtime, recorder, earliest } = this.take;
    const t = inputSongTime(runtime.clock.heardAt(timestamp), runtime.calibration);
    if (type === "down") {
      if (t >= earliest) recorder.press(lane, t);
    } else recorder.release(lane, t);
  }

  /** Stop the take and add its notes to the draft. Returns the new cue ids. */
  finishTake(): string[] {
    if (!this.take || !this.current) return [];
    const { recorder, runtime, earliest } = this.take;
    this.take = null;
    runtime.pause();
    const options = Number.isFinite(earliest) ? { ...this.options, earliest } : this.options;
    const { chart, ids } = recordTaps(this.current.chart, this.plugin, recorder.taps(), options);
    if (ids.length) this.change(chart);
    return ids;
  }

  undo(): boolean {
    if (!this.current || !this.history.length) return false;
    this.current.chart = this.history.pop()!;
    return true;
  }

  clear(): void {
    if (this.current?.chart.cues.length) this.change({ ...this.current.chart, cues: [] });
  }

  /** The draft as chart JSON, or the errors that stop it exporting. Null with no draft. */
  export(): ReturnType<typeof exportChart> | null {
    return this.current ? exportChart(this.plugin, this.current.chart) : null;
  }

  private change(chart: Chart): void {
    this.history.push(this.current!.chart);
    this.current!.chart = chart;
  }
}
