import { compileChart, inputSongTime, scheduleClick, type AnalysisProgress, type AnalysisResult, type Calibration, type Chart, type ChartChange, type RhythmRuntime, type SoundFor } from "@skeleton-crew/engine";
import { analyzeTrack, auditionCues, compileFor, exportChart, importChart, newChart, type Track } from "./io.ts";
import type { EditorPlugin } from "./plugin.ts";
import { recordTaps, TapRecorder, type RecordOptions } from "./record.ts";

/** What `importDraft` did: the new draft and any repairs, or why the chart was refused. `madeFor` names the chart's audio when it is not `track`. */
export type DraftImport = { ok: true; chart: Chart; changes: ChartChange[] } | { ok: false; reason: string; madeFor?: string };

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

  /**
   * Make exported chart JSON the draft for `track`. The chart must be made for that audio and
   * compile with the plugin's cue kinds; otherwise the draft is left as it was. It keeps its own
   * beat and onset markers, so the track is not analysed again. Undo returns to the previous
   * draft when that draft was on the same track.
   */
  importDraft(track: Track, text: string): DraftImport {
    if (this.take) return { ok: false, reason: "Finish the take before importing a chart" };
    let read: ReturnType<typeof importChart>;
    try {
      read = importChart(text, track.recording);
    } catch (err) {
      return { ok: false, reason: `Not a chart file: ${(err as Error).message}` };
    }
    // Without its recording reference, a file cannot be matched to any audio: it is not an exported chart.
    if (read.changes.some((c) => c.path === "/recording")) return { ok: false, reason: "Not a chart file: it names no recording" };
    if (!read.match.ok) return { ok: false, reason: read.match.reason, madeFor: read.chart.recording.name };
    // Strict: a cue kind this game does not have (another game's chart) refuses the chart instead of being dropped.
    const errors = compileChart(read.chart, { kinds: this.plugin.kinds, strictKinds: true }).issues.filter((i) => i.severity === "error");
    const foreign = [...new Set(read.chart.cues.filter((c) => !this.plugin.kinds.get(c.kind)).map((c) => c.kind))];
    if (foreign.length) return { ok: false, reason: `This chart is for another game: it has ${foreign.join(", ")} cues` };
    if (errors.length) return { ok: false, reason: `This chart does not fit this game: ${errors.slice(0, 3).map((i) => i.message).join("; ")}` };
    if (this.current?.track === track) this.change(read.chart);
    else {
      this.current = { track, chart: read.chart };
      this.history = [];
    }
    return { ok: true, chart: read.chart, changes: read.changes };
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
