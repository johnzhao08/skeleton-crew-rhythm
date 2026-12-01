import {
  addMarker,
  analyzeInWorker,
  analyzeRecording,
  bufferToMono,
  CalibrationStore,
  clickTrack,
  compileChart,
  createChart,
  CueTimeline,
  decodeAudio,
  describeRecording,
  encodeWavPcm16,
  formatTimingAdvice,
  InterruptionWatcher,
  judgeAtFrameTime,
  type JudgementSession,
  makeFrames,
  matchEvents,
  matchRecording,
  mergeMarkers,
  moveMarker,
  nearestMarker,
  normalizeChart,
  OutputWatcher,
  parseChart,
  profileLatencyMismatch,
  removeMarker,
  replayWithFrames,
  RhythmRuntime,
  scheduleClick,
  serializeChart,
  sniffAudioFormat,
  SoundScheduler,
  suggestVisualOffsetMs,
  tempoAt,
  TapTest,
  Transport,
  visualSongTime,
  type AnalysisProgress,
  type AnalysisResult,
  type CalibrationProfile,
  type Chart,
  type CompiledChart,
  type Cue,
  type Judgement,
  type CompiledCue,
  inputSongTime,
  type Marker,
  type RawInput,
  type RecordingRef,
  type Target,
} from "@skeleton-crew/engine";
import { encodeWav, generateDemoTrack, type DemoTrack } from "@skeleton-crew/engine/fixtures";
import { drawStage } from "./stage.ts";
import { Waveform } from "./waveform.ts";
import { setReadout } from "./readout.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (t: number, d = 3) => (Number.isFinite(t) ? t.toFixed(d) : "—");

// ---------- Engine objects ----------
const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx, { interruptions: new InterruptionWatcher({ document, ctx }) });
const transport = runtime.transport;
const clock = runtime.clock;
runtime.on("interrupted", () => log("interrupted (tab hidden or audio suspended): one-shots crossed meanwhile are skipped"));
runtime.on("resumed", () => log("resumed"));
const store = new CalibrationStore();
const waveform = new Waveform($<HTMLCanvasElement>("wave"));

// ---------- App state ----------
interface Track {
  name: string;
  buffer: AudioBuffer;
  mono: Float32Array;
  recording: RecordingRef;
  truth?: DemoTrack;
}
let track: Track | null = null;
let analysis: AnalysisResult | null = null;
/** Tempo hint (BPM) for the current analysis, set by the ×2 / ÷2 buttons; undefined lets the engine choose. */
let tempoHint: number | undefined;
let chart: Chart | null = null;
let compiled: CompiledChart | null = null;
let timeline: CueTimeline | null = null;
let judgedCues: CompiledCue[] = [];
let selectedId: string | null = null;
let profile: CalibrationProfile = store.load(store.activeSetup);
let viewStart = 0;

interface Run {
  session: JudgementSession;
  targets: Target[];
  startMs: number;
}
let run: Run | null = null;
/** Judgements and presses shown in the approach lane: the current run, or the last one for review. */
let laneRun: { judgements: Map<string, Judgement>; presses: number[] } | null = null;
function laneState(session: JudgementSession): NonNullable<typeof laneRun> {
  return {
    judgements: new Map(session.judgements().map((j) => [j.targetId, j])),
    presses: session.inputs().map((i) => inputSongTime(i.heard, session.calibration)),
  };
}
let lastRun: { targets: Target[]; inputs: RawInput[]; startMs: number; endMs: number; k: number; cal: { inputOffsetMs: number; visualOffsetMs: number } } | null = null;

// ---------- Loading ----------
const TRACK_BUTTONS = ["play", "rewind", "cue-flash", "cue-example", "cue-all-onsets", "export", "run-start"];

// Progress bar under the track row, shown only while an analysis runs.
const analysisProgress = document.createElement("div");
analysisProgress.className = "row analysis-progress";
analysisProgress.hidden = true;
const analysisBar = document.createElement("progress");
analysisBar.max = 1;
const analysisStage = document.createElement("span");
analysisStage.className = "muted small";
analysisProgress.append(analysisBar, analysisStage);
$("analysis-info").before(analysisProgress);

function showProgress(p: AnalysisProgress): void {
  analysisBar.value = p.fraction;
  analysisStage.textContent = `Analysing · ${p.stage} · ${Math.round(p.fraction * 100)}%`;
}

let analysisWorker: Worker | null | undefined;
/** The analysis worker, created on first use; null when this browser cannot start one. */
function getAnalysisWorker(): Worker | null {
  if (analysisWorker === undefined) {
    try {
      analysisWorker = new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" });
    } catch (err) {
      console.warn("Analysis worker unavailable, analysing on the main thread", err);
      analysisWorker = null;
    }
  }
  return analysisWorker;
}

/** Analyse in the worker, or on the main thread if the worker cannot be built or fails to load. */
async function analyze(
  mono: Float32Array,
  sampleRate: number,
  onProgress: (p: AnalysisProgress) => void,
  hint?: number,
): Promise<{ result: AnalysisResult; where: string }> {
  const options = hint !== undefined ? { tempoHint: hint } : {};
  const worker = getAnalysisWorker();
  if (worker) {
    let onError: ((e: Event) => void) | undefined;
    try {
      // A worker script that fails to load reports an error event, never a message.
      const failed = new Promise<never>((_, reject) => {
        onError = (e) => reject(new Error(e instanceof ErrorEvent ? e.message : "worker failed"));
        worker.addEventListener("error", onError);
      });
      const result = await Promise.race([analyzeInWorker(worker, mono, sampleRate, { ...options, onProgress }), failed]);
      return { result, where: "worker" };
    } catch (err) {
      console.warn("Worker analysis failed, analysing on the main thread", err);
      worker.terminate();
      analysisWorker = null;
    } finally {
      if (onError) worker.removeEventListener("error", onError);
    }
  }
  return { result: analyzeRecording(mono, sampleRate, { ...options, onProgress }), where: "main thread" };
}

/** The one analysis path for loads and re-analyses: shows progress, then returns the outcome, or null if a newer load or re-analysis took over. */
async function runAnalysis(
  mono: Float32Array,
  sampleRate: number,
  hint: number | undefined,
  current: () => boolean,
): Promise<{ result: AnalysisResult; where: string; ms: number } | null> {
  showProgress({ stage: "spectral", fraction: 0 });
  analysisProgress.hidden = false;
  const t0 = performance.now();
  try {
    const outcome = await analyze(mono, sampleRate, (p) => current() && showProgress(p), hint);
    return current() ? { ...outcome, ms: performance.now() - t0 } : null;
  } finally {
    if (current()) analysisProgress.hidden = true;
  }
}

const TEMPO_BUTTONS = ["tempo-double", "tempo-half", "tempo-reset"];

let loadToken = 0;
/** True from the start of a load or re-analysis until the current one finishes or fails; chart, cue, run, tempo and key actions do nothing meanwhile. */
let loading = false;

/** End any run and stop playback and scheduled sounds. */
function stopEverything(): void {
  if (run) endRun();
  runtime.pause();
  $("play").textContent = "Play (P)";
}

/** Stop playback and drop the previous track and chart, so nothing runs against the new audio while it loads. */
function enterLoading(): void {
  // A superseded analysis can no longer hide its own progress, so the new load clears it.
  analysisProgress.hidden = true;
  loading = true;
  stopEverything();
  track = null;
  analysis = null;
  tempoHint = undefined;
  chart = null;
  compiled = null;
  timeline = null;
  judgedCues = [];
  selectedId = null;
  laneRun = null;
  runtime.setChart(null);
  renderCueTable();
  renderIssues();
  updateSelectionButtons();
  for (const id of [...TRACK_BUTTONS, ...TEMPO_BUTTONS, "seek-fade", "seek-warn", "run-stop", "replay"]) $<HTMLButtonElement>(id).disabled = true;
  $("recording-ref").textContent = "";
  $("analysis-info").textContent = "";
}

/** Start a load: claim the newest token and enter the loading state before anything is awaited. */
function beginLoad(): number {
  const token = ++loadToken;
  enterLoading();
  return token;
}

async function loadBytes(name: string, bytes: ArrayBuffer, truth?: DemoTrack, token = beginLoad()): Promise<void> {
  // Every await below may let a newer load start; only the current load may touch app state or the page.
  const current = () => token === loadToken;
  if (!current()) return;
  $("track-info").textContent = `Decoding ${name}…`;
  try {
    const buffer = await decodeAudio(ctx, bytes);
    if (!current()) return;
    const recording = await describeRecording(name, bytes, buffer.duration, undefined, { sampleRate: buffer.sampleRate, frames: buffer.length });
    if (!current()) return;
    const advice = formatTimingAdvice(sniffAudioFormat(bytes));
    $("format-advice-text").textContent = advice ?? "";
    $("format-advice").hidden = advice === null;
    const mono = bufferToMono(buffer);
    runtime.setBuffer(buffer);
    waveform.setAudio(mono, buffer.sampleRate);
    $("track-info").textContent = `${name} · ${fmt(buffer.duration, 2)} s · ${buffer.sampleRate} Hz · ${buffer.numberOfChannels} ch · sha256 ${recording.sha256.slice(0, 12)}…`;

    const outcome = await runAnalysis(mono, buffer.sampleRate, undefined, current);
    if (!outcome || !current()) return;
    track = { name, buffer, mono, recording, truth };
    analysis = outcome.result;
    tempoHint = undefined;
    finishLoad(name, recording, truth, outcome.ms, outcome.where);
  } catch (err) {
    if (!current()) return;
    $("track-info").textContent = `Could not load ${name}: ${(err as Error).message}`;
  } finally {
    if (current()) {
      loading = false;
      updateTempoButtons();
    }
  }
}

function finishLoad(name: string, recording: RecordingRef, truth: DemoTrack | undefined, ms: number, where: string): void {
  if (!analysis) return;
  showAnalysisStats(truth, ms, where);
  chart = createChart(recording, { title: name, beats: analysis.beats, onsets: analysis.onsets, cues: [] });
  selectedId = null;
  viewStart = 0;
  onChartChanged();
  for (const id of TRACK_BUTTONS) $<HTMLButtonElement>(id).disabled = false;
}

/** Show the stats for the current analysis and enable the tempo buttons it allows. */
function showAnalysisStats(truth: DemoTrack | undefined, ms: number, where: string): void {
  if (!analysis) return;
  const bpms = analysis.tempo.bpm;
  const candidates = analysis.tempo.candidates;
  const lines = [
    `Analysis ${ms.toFixed(0)} ms (${where}) · ${analysis.onsets.length} onsets · ${analysis.beats.length} beats · tempo ${Math.min(...bpms).toFixed(1)}–${Math.max(...bpms).toFixed(1)} BPM`,
    `Global tempo ${candidates[0] ? `${candidates[0].bpm.toFixed(1)} BPM` : "—"} (${tempoHint !== undefined ? `hint ${tempoHint.toFixed(1)} BPM` : "no hint"}) · candidates ${candidates.map((c) => `${c.bpm.toFixed(1)} (${c.score.toFixed(2)})`).join(", ") || "none"}`,
  ];
  if (truth) {
    const loud = [...new Set(truth.hits.filter((h) => h.instrument !== "hat").map((h) => h.time))];
    const o = matchEvents(analysis.onsets.map((m) => m.time), loud, 0.01);
    const b = matchEvents(analysis.beats.map((m) => m.time), truth.beats, 0.05);
    lines.push(
      `vs ground truth · kick/snare/stab onsets: recall ${(o.recall * 100).toFixed(1)}%, mean |err| ${(o.meanAbsError * 1000).toFixed(2)} ms (extra onsets are mostly hats)`,
      `                · beats: F1 ${(b.f1 * 100).toFixed(1)}%, mean |err| ${(b.meanAbsError * 1000).toFixed(2)} ms, missed ${b.missed.map((t) => t.toFixed(2)).join(", ") || "none"}, extra ${b.extra.map((t) => t.toFixed(2)).join(", ") || "none"}`,
      `                · grey ticks above the beat lane are the true beats`,
    );
  }
  $("analysis-info").textContent = lines.join("\n");
  updateTempoButtons();
}

function updateTempoButtons(): void {
  const candidates = analysis?.tempo.candidates ?? [];
  $<HTMLButtonElement>("tempo-double").disabled = loading || !candidates.length;
  $<HTMLButtonElement>("tempo-half").disabled = loading || !candidates.length;
  $<HTMLButtonElement>("tempo-reset").disabled = loading || !analysis || tempoHint === undefined;
}

/**
 * Re-analyse with a new hint and merge the fresh markers into the chart, so edits, cues and marker ids survive.
 * Uses the load token like a load: a newer load or re-analysis wins, and the chart is locked until this one is done.
 */
async function reanalyze(hint: number | undefined): Promise<void> {
  if (!track || !chart) return;
  const token = ++loadToken;
  const current = () => token === loadToken;
  const { mono, buffer, truth } = track;
  loading = true;
  stopEverything();
  for (const id of [...TRACK_BUTTONS, ...TEMPO_BUTTONS, "seek-fade", "seek-warn", "replay"]) $<HTMLButtonElement>(id).disabled = true;
  try {
    const outcome = await runAnalysis(mono, buffer.sampleRate, hint, current);
    if (!outcome || !current() || !chart) return;
    analysis = outcome.result;
    tempoHint = hint;
    const merged = mergeMarkers([...chart.beats, ...chart.onsets], [...analysis.beats, ...analysis.onsets]);
    chart.beats = merged.markers.filter((m) => m.kind === "beat");
    chart.onsets = merged.markers.filter((m) => m.kind === "onset");
    if (selectedId && !merged.markers.some((m) => m.id === selectedId)) selectedId = null;
    log(`re-analysed ${hint !== undefined ? `with tempo hint ${hint.toFixed(1)} BPM` : "without a tempo hint"}: ${merged.removed.length} markers removed, ${merged.added.length} added, ${merged.matched} kept`);
    showAnalysisStats(truth, outcome.ms, outcome.where);
  } catch (err) {
    if (!current()) return;
    log(`re-analysis failed: ${(err as Error).message}`);
  } finally {
    if (current()) {
      loading = false;
      // Unlock the existing chart, whether or not the re-analysis succeeded.
      onChartChanged();
      for (const id of TRACK_BUTTONS) $<HTMLButtonElement>(id).disabled = false;
      $<HTMLButtonElement>("replay").disabled = !lastRun?.inputs.length;
      updateTempoButtons();
    }
  }
}

const globalBpm = () => analysis?.tempo.candidates[0]?.bpm;
$("tempo-double").onclick = () => {
  const bpm = globalBpm();
  if (!loading && bpm !== undefined) void reanalyze(bpm * 2);
};
$("tempo-half").onclick = () => {
  const bpm = globalBpm();
  if (!loading && bpm !== undefined) void reanalyze(bpm / 2);
};
$("tempo-reset").onclick = () => {
  if (!loading) void reanalyze(undefined);
};

$("load-demo").onclick = async () => {
  const truth = generateDemoTrack({ sampleRate: 44100 });
  const wav = encodeWav(truth.samples, truth.sampleRate);
  await loadBytes("demo-percussion.wav", wav.buffer.slice(0) as ArrayBuffer, truth);
};

$<HTMLInputElement>("file").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  // Claim the load before reading the file, so a slower earlier read cannot win.
  const token = beginLoad();
  $("track-info").textContent = `Reading ${f.name}…`;
  let bytes: ArrayBuffer;
  try {
    bytes = await f.arrayBuffer();
  } catch (error) {
    if (token !== loadToken) return;
    $("track-info").textContent = `Could not read ${f.name}: ${error instanceof Error ? error.message : "unknown error"}`;
    analysisProgress.hidden = true;
    loading = false;
    return;
  }
  if (token === loadToken) await loadBytes(f.name, bytes, undefined, token);
};

$("download-wav").onclick = () => {
  if (!track) return;
  const { buffer } = track;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const wav = encodeWavPcm16(channels, buffer.sampleRate);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
  a.download = `${track.name.replace(/\.[^.]+$/, "")}.wav`;
  a.click();
  URL.revokeObjectURL(a.href);
};

// ---------- Chart ----------
function onChartChanged(): void {
  if (!chart) return;
  compiled = compileChart(chart);
  timeline = new CueTimeline(compiled.cues);
  judgedCues = compiled.cues.filter((c) => c.judged);
  renderCueTable();
  renderIssues();
  rebuildSounds();
  laneRun = null;
  const firstFade = compiled.cues.find((c) => c.kind === "fade");
  const firstImpact = compiled.cues.find((c) => c.judged);
  $<HTMLButtonElement>("seek-fade").disabled = !firstFade;
  $<HTMLButtonElement>("seek-warn").disabled = !firstImpact;
  $("recording-ref").textContent = `recording: ${chart.recording.name} · ${chart.recording.duration} s · sha256 ${chart.recording.sha256}`;
  updateSelectionButtons();
}

function anchorText(c: Cue): string {
  const a = c.at;
  const base = a.type === "time" ? `t=${a.time.toFixed(3)}` : a.type === "cue" ? `cue:${a.cueId}${a.edge === "end" ? ".end" : ""}` : a.type === "bar" ? `bar ${a.bar}.${a.beat ?? 1}` : `${a.type}:${a.markerId}`;
  return base + (c.offsetBeats ? ` ${c.offsetBeats > 0 ? "+" : ""}${c.offsetBeats} beats` : "");
}

function renderCueTable(): void {
  const body = $("cue-table").querySelector("tbody")!;
  body.innerHTML = "";
  if (!chart || !compiled) return;
  for (const cue of chart.cues) {
    const cc = compiled.byId.get(cue.id);
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${cue.id}</td><td>${cue.kind}${cue.judged ? " ★" : ""}</td><td>${anchorText(cue)}</td><td>${fmt(cc?.start ?? NaN)}</td><td>${fmt(cc?.end ?? NaN)}</td><td>${fmt(cc?.beat ?? NaN, 2)}</td>`;
    const td = document.createElement("td");
    const seek = document.createElement("button");
    seek.textContent = "▶";
    seek.title = "Seek here";
    seek.onclick = () => !loading && cc && seekTo(cc.start - 0.5);
    const del = document.createElement("button");
    del.textContent = "✕";
    del.onclick = () => {
      if (loading) return;
      chart!.cues = chart!.cues.filter((c) => c.id !== cue.id);
      onChartChanged();
    };
    td.append(seek, del);
    tr.append(td);
    body.append(tr);
  }
}

function renderIssues(): void {
  const el = $("issues");
  el.innerHTML = "";
  if (!compiled) return;
  if (compiled.ok && !compiled.issues.length) {
    el.innerHTML = `<div class="issue" style="color:var(--ok)">✓ Chart valid (${compiled.cues.length} cues)</div>`;
    return;
  }
  const perCode = new Map<string, number>();
  for (const i of compiled.issues) {
    const n = (perCode.get(i.code) ?? 0) + 1;
    perCode.set(i.code, n);
    if (n > 3) continue;
    const d = document.createElement("div");
    d.className = `issue ${i.severity}`;
    d.textContent = `${i.severity === "error" ? "✕" : "!"} ${i.message}`;
    el.append(d);
  }
  for (const [code, n] of perCode) {
    if (n <= 3) continue;
    const d = document.createElement("div");
    d.className = "issue warning";
    d.textContent = `… and ${n - 3} more "${code}" issues`;
    el.append(d);
  }
}

let cueCounter = 1;
const nextId = (p: string) => {
  while (chart?.cues.some((c) => c.id === `${p}${cueCounter}`)) cueCounter++;
  return `${p}${cueCounter++}`;
};

function selectedMarker(): Marker | undefined {
  if (!chart || !selectedId) return;
  return [...chart.beats, ...chart.onsets].find((m) => m.id === selectedId);
}

function addImpact(onset: Marker): void {
  const slam = nextId("slam");
  chart!.cues.push(
    { id: slam, kind: "slam", at: { type: "onset", markerId: onset.id }, judged: true },
    { id: nextId("warn"), kind: "warning", at: { type: "cue", cueId: slam }, offsetBeats: -2, length: { until: { type: "cue", cueId: slam } } },
  );
}

$("cue-impact").onclick = () => {
  if (loading) return;
  const m = selectedMarker();
  if (m?.kind !== "onset") return;
  addImpact(m);
  onChartChanged();
};
$("cue-fade").onclick = () => {
  if (loading) return;
  const m = selectedMarker();
  if (!m) return;
  chart!.cues.push({ id: nextId("fade"), kind: "fade", at: { type: m.kind, markerId: m.id }, length: { beats: 4 }, data: { from: 0, to: 1 } });
  onChartChanged();
};
$("cue-flash").onclick = () => {
  if (loading || !chart) return;
  chart.cues.push({ id: nextId("flash"), kind: "flash", at: { type: "time", time: Math.round(clock.heard() * 1000) / 1000 } });
  onChartChanged();
};
$("cue-all-onsets").onclick = () => {
  if (loading || !chart) return;
  const band = $<HTMLSelectElement>("onset-band").value;
  const onsets = chart.onsets.filter((o) => band === "all" || band.split("+").includes(o.band ?? "mid"));
  // Each slam snaps to its onset, so correcting a marker moves its slam.
  chart.cues = onsets.map((o) => ({ id: `slam-${o.id}`, kind: "slam", at: { type: "onset", markerId: o.id }, judged: true }));
  log(`chart replaced: ${chart.cues.length} slams on ${band} onsets`);
  onChartChanged();
};

$("cue-example").onclick = () => {
  if (loading || !chart) return;
  chart.cues = [];
  // Impacts on the mid-band (snare-like) onsets nearest 12.384 s and a few later, warnings two beats earlier.
  const snares = chart.onsets.filter((o) => o.band === "mid");
  const picks = [12.384, 15.2, 18.0, 21.0].map((t) => nearestMarker(snares, t, 1)).filter((m): m is Marker => !!m);
  for (const m of new Set(picks)) addImpact(m);
  // A standalone lighting sequence: fade up over 4 beats from a beat, then fade down.
  const beat = nearestMarker(chart.beats, 4.0, 2);
  if (beat) {
    const up = nextId("fade");
    chart.cues.push({ id: up, kind: "fade", at: { type: "beat", markerId: beat.id }, length: { beats: 4 }, data: { from: 0, to: 1 } });
    chart.cues.push({ id: nextId("fade"), kind: "fade", at: { type: "cue", cueId: up, edge: "end" }, offsetBeats: 4, length: { beats: 4 }, data: { from: 1, to: 0.15 } });
  }
  onChartChanged();
};

$("export").onclick = () => {
  if (loading || !chart) return;
  const blob = new Blob([serializeChart(chart)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${chart.recording.name.replace(/\.[^.]+$/, "")}.chart.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

$<HTMLInputElement>("import").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f || loading) return;
  try {
    const { chart: repaired, changes } = normalizeChart(JSON.parse(await f.text()));
    const imported = parseChart(JSON.stringify(repaired));
    if (changes.length) {
      const first = changes.slice(0, 3).map((c) => `${c.path} ${c.action}: ${c.message}`);
      log(`Chart import repaired ${changes.length} field(s): ${first.join("; ")}${changes.length > 3 ? "; ..." : ""}`);
    }
    if (loading) return;
    if (track) {
      const m = matchRecording(imported.recording, track.recording);
      if (!m.ok && !confirm(`${m.reason}. Load the chart anyway?`)) return;
    }
    chart = imported;
    onChartChanged();
  } catch (err) {
    alert(`Could not import chart: ${(err as Error).message}`);
  }
};

// ---------- Sounds (audition + cue one-shots) ----------
/** Hands the chart to the runtime. Auditioned beats and onsets ride along as instant "audition" cues so the runtime schedules their clicks too. */
function rebuildSounds(): void {
  if (!chart || !compiled) return runtime.setChart(null);
  const audition = (m: Marker, frequency: number, gain: number): CompiledCue =>
    ({ id: `audition-${m.id}`, kind: "audition", track: "audition", start: m.time, end: m.time, instant: true, judged: false, beat: NaN, data: { frequency, gain } });
  const extra: CompiledCue[] = [];
  if ($<HTMLInputElement>("aud-beats").checked) for (const b of chart.beats) extra.push(audition(b, 1600, 0.35));
  if ($<HTMLInputElement>("aud-onsets").checked) for (const o of chart.onsets) extra.push(audition(o, o.band === "low" ? 500 : o.band === "mid" ? 900 : 2400, 0.3));
  const cueSounds = $<HTMLInputElement>("aud-cues").checked;
  runtime.setChart({ ...compiled, cues: [...compiled.cues, ...extra] }, (c) => {
    if (c.kind === "audition") return (w) => scheduleClick(ctx, w, { frequency: Number(c.data.frequency), gain: Number(c.data.gain) });
    if (!cueSounds) return null;
    if (c.kind === "warning") return (w) => scheduleClick(ctx, w, { frequency: 330, gain: 0.4, duration: 0.15 });
    if (c.kind === "slam" || c.kind === "flash") return (w) => scheduleClick(ctx, w, { frequency: 140, gain: 0.7, duration: 0.12 });
    return null;
  });
}
for (const id of ["aud-beats", "aud-onsets", "aud-cues"]) $(id).onchange = rebuildSounds;
$<HTMLInputElement>("music-vol").oninput = (e) => (transport.volume = Number((e.target as HTMLInputElement).value));
transport.volume = 0.8;

// ---------- Transport ----------
async function togglePlay(): Promise<void> {
  if (!track || loading) return;
  // play() at or past the buffer end emits "ended" and leaves the transport stopped.
  if (transport.isPlaying) runtime.pause();
  else await runtime.play();
  $("play").textContent = transport.isPlaying ? "Pause (P)" : "Play (P)";
}

async function seekTo(t: number): Promise<void> {
  t = Math.max(0, Math.min(t, transport.duration));
  await runtime.seek(t);
  log(`seek → ${fmt(t)} s (active state rebuilt, nothing fired)`);
}
runtime.on("ended", () => {
  $("play").textContent = "Play (P)";
  if (run) endRun();
});

$("play").onclick = () => void togglePlay();
$("rewind").onclick = () => {
  if (!loading) void seekTo(0);
};
$("seek-fade").onclick = () => {
  if (loading) return;
  const f = compiled?.cues.find((c) => c.kind === "fade");
  if (f) void seekTo((f.start + f.end) / 2);
};
$("seek-warn").onclick = () => {
  if (loading) return;
  const f = compiled?.cues.find((c) => c.judged);
  if (f) void seekTo(f.start - 1);
};

const zoom = $<HTMLInputElement>("zoom");
zoom.oninput = () => ($("zoom-v").textContent = `${zoom.value} s`);

const wave = $<HTMLCanvasElement>("wave");
wave.addEventListener("pointerdown", (e) => {
  if (!track || loading) return;
  const m = waveform.markerAt(e.clientX, e.clientY);
  if (m) {
    selectedId = m.id;
    updateSelectionButtons();
  } else {
    selectedId = null;
    updateSelectionButtons();
    void seekTo(waveform.timeAtX(e.clientX));
  }
});

function updateSelectionButtons(): void {
  const m = selectedMarker();
  $<HTMLButtonElement>("cue-impact").disabled = m?.kind !== "onset";
  $<HTMLButtonElement>("cue-fade").disabled = !m;
  const uses = m && chart ? chart.cues.filter((c) => (c.at.type === "onset" || c.at.type === "beat") && c.at.markerId === m.id).map((c) => c.id) : [];
  $("selection").textContent = m
    ? `Selected ${m.kind} ${m.id} at ${fmt(m.time)} s · ${m.origin}${m.band ? ` · ${m.band} band` : ""} · strength ${m.strength.toFixed(2)}${uses.length ? ` · cues: ${uses.join(", ")}` : ""}`
    : "No marker selected.";
}

function editMarkers(fn: (ms: Marker[]) => Marker[], kind: "beat" | "onset"): void {
  if (!chart) return;
  try {
    if (kind === "beat") chart.beats = fn(chart.beats);
    else chart.onsets = fn(chart.onsets);
  } catch (err) {
    log(`edit refused: ${(err as Error).message}`);
  }
  onChartChanged();
}

// ---------- Calibration ----------
const inOff = $<HTMLInputElement>("in-off");
const visOff = $<HTMLInputElement>("vis-off");
function showProfile(): void {
  inOff.value = String(profile.inputOffsetMs);
  visOff.value = String(profile.visualOffsetMs);
  $("in-off-v").textContent = `${profile.inputOffsetMs} ms`;
  $("vis-off-v").textContent = `${profile.visualOffsetMs} ms`;
  $<HTMLInputElement>("setup").value = profile.setupId;
  $("cal-status").textContent = profile.updatedAt.startsWith("1970") ? "Not saved yet for this setup." : `Saved ${new Date(profile.updatedAt).toLocaleString()}`;
  checkProfileLatency();
}
inOff.oninput = () => {
  profile = { ...profile, inputOffsetMs: Number(inOff.value) };
  $("in-off-v").textContent = `${profile.inputOffsetMs} ms`;
};
visOff.oninput = () => {
  profile = { ...profile, visualOffsetMs: Number(visOff.value) };
  $("vis-off-v").textContent = `${profile.visualOffsetMs} ms`;
};
$<HTMLInputElement>("setup").onchange = (e) => {
  const id = (e.target as HTMLInputElement).value.trim() || "default";
  store.activeSetup = id;
  profile = store.load(id);
  showProfile();
};
$("cal-save").onclick = () => {
  profile = store.save(profile);
  store.activeSetup = profile.setupId;
  showProfile();
};

// Output change notice. The watcher starts once the context runs, because a
// suspended context reports no output latency yet.
let outputWatcher: OutputWatcher | null = null;
const ms = (s: number) => `${(s * 1000).toFixed(1)} ms`;
function showNotice(text: string): void {
  $("output-notice-text").textContent = text;
  $("output-notice").hidden = false;
}
function checkProfileLatency(): void {
  if (outputWatcher && profileLatencyMismatch(profile, outputWatcher.latency())) {
    showNotice(`Setup "${profile.setupId}" was calibrated at ${ms(profile.outputLatency!)} output latency; it is now ${ms(outputWatcher.latency())}. Re-run the tap test or pick another setup.`);
  }
}
function startOutputWatcher(): void {
  outputWatcher = new OutputWatcher(ctx, { mediaDevices: navigator.mediaDevices ?? null });
  outputWatcher.onChange((c) => {
    const what = c.reason === "devicechange" ? "Audio devices changed" : "Audio output latency changed";
    showNotice(`${what}: ${ms(c.from)} → ${ms(c.to)}. Re-run the tap test if timing feels off.`);
  });
  checkProfileLatency();
}
$("output-notice-dismiss").onclick = () => {
  outputWatcher?.acknowledge();
  $("output-notice").hidden = true;
};
showProfile();

// The calibration runs on its own transport (no music) so it never disturbs the track.
const calTransport = new Transport(ctx);
const calClock = calTransport.clock;
const calSounds = new SoundScheduler(calClock);
let tapTest: TapTest | null = null;
let visualLoop: number[] | null = null;
let calEndTimer: ReturnType<typeof setTimeout> | null = null;

async function startCalibration(kind: "tap" | "visual-tap" | "visual"): Promise<void> {
  if (transport.isPlaying) await togglePlay();
  stopCalibration();
  const bpm = 100;
  const clicks = clickTrack(bpm, kind === "visual" ? 400 : 16, 1);
  // The visual tap test is silent so the player can only follow the flashes.
  calSounds.setSounds(kind === "visual-tap" ? [] : clicks.map((t) => ({ time: t, play: (w) => scheduleClick(ctx, w, { frequency: 1200, gain: 0.6 }) })));
  calClock.stop(0);
  await calTransport.play(0);
  calSounds.resync(0);
  calSounds.start();
  if (kind !== "visual") {
    tapTest = new TapTest(calClock, clicks, bpm, kind === "tap" ? "audio" : "visual");
    $("tap-result").textContent = kind === "tap" ? "Tap Space on each click…" : "Tap Space on each flash…";
    calEndTimer = setTimeout(finishTapTest, (clicks[clicks.length - 1]! + 0.8) * 1000 + 100);
  } else {
    visualLoop = clicks;
    $("tap-result").textContent = "Adjust the visual offset until the flash lands with the click.";
  }
  $<HTMLButtonElement>("cal-stop").disabled = false;
}

function finishTapTest(): void {
  if (!tapTest) return;
  const a = tapTest.analyze();
  const rec = tapTest.record();
  const visual = tapTest.mode === "visual";
  profile = visual
    ? { ...profile, lastVisualTest: rec }
    : { ...profile, lastTapTest: rec, ...(outputWatcher ? { outputLatency: outputWatcher.latency() } : {}) };
  const errs = a.pairs.map((p) => `${p.rejected ? "(" : ""}${p.errorMs.toFixed(0)}${p.rejected ? ")" : ""}`).join(" ");
  $("tap-result").innerHTML =
    `taps ${a.pairs.length} · used ${a.used} · median <b>${a.medianMs.toFixed(1)} ms</b> · mean ${a.meanMs.toFixed(1)} · sd ${a.stdMs.toFixed(1)} · ${a.quality}<br>` +
    `errors (ms, rejected in brackets): ${errs || "none"}<br>`;
  const apply = document.createElement("button");
  const suggested = visual ? suggestVisualOffsetMs(a.medianMs, profile.inputOffsetMs) : a.suggestedInputOffsetMs;
  apply.textContent = `Use ${suggested} ms as ${visual ? "visual" : "input"} offset`;
  apply.disabled = a.used < 4;
  apply.onclick = () => {
    const value = Math.max(-200, Math.min(200, suggested));
    profile = visual ? { ...profile, visualOffsetMs: value } : { ...profile, inputOffsetMs: value };
    showProfile();
  };
  $("tap-result").append(apply);
  tapTest = null;
  stopCalibration(false);
}

function stopCalibration(clearText = true): void {
  if (calEndTimer) clearTimeout(calEndTimer);
  calEndTimer = null;
  calSounds.stop();
  calTransport.pause();
  visualLoop = null;
  if (tapTest && clearText) {
    tapTest = null;
    $("tap-result").textContent = "Tap test cancelled.";
  }
  $<HTMLButtonElement>("cal-stop").disabled = true;
  $("flashbox").classList.remove("on");
}
$("tap-start").onclick = () => void startCalibration("tap");
$("visual-tap").onclick = () => void startCalibration("visual-tap");
$("visual-check").onclick = () => void startCalibration("visual");
$("cal-stop").onclick = () => (tapTest ? finishTapTest() : stopCalibration());

// ---------- Judgement run ----------
async function startRun(): Promise<void> {
  if (!compiled || !track || loading) return;
  const targets = compiled.cues.filter((c) => c.judged).map((c) => ({ id: c.id, time: c.start }));
  if (!targets.length) {
    alert("Add at least one judged impact cue first (section 3).");
    return;
  }
  if (!compiled.ok) {
    alert("Fix the chart errors before a scored run.");
    return;
  }
  stopCalibration();
  if (transport.isPlaying) await togglePlay();
  // Lead-in: start 2 s before the first cue, at least at 0.
  // Also leave room for the first approach note to travel the whole lane.
  const firstWarn = Math.min(...compiled.cues.map((c) => c.start));
  const lead = Number($<HTMLInputElement>("lead").value);
  const firstNote = targets.reduce((a, b) => Math.min(a, b.time), Infinity);
  const noteLead = compiled.grid ? compiled.grid.timeAt(compiled.grid.beatAt(firstNote) - lead) : firstNote - lead * 0.5;
  await runtime.seek(Math.max(0, Math.min(firstWarn - 2, noteLead - 0.2)));
  runtime.calibration = profile;
  run = { session: runtime.startRun(targets), targets, startMs: performance.now() };
  await togglePlay();
  if (!transport.isPlaying) return; // Ended at once; the "ended" handler already closed the run.
  $("judge-table").querySelector("tbody")!.innerHTML = "";
  $("feedback").textContent = "";
  $<HTMLButtonElement>("run-start").disabled = true;
  $<HTMLButtonElement>("run-stop").disabled = false;
  log(`run started · calibration locked: input ${run.session.calibration.inputOffsetMs} ms, visual ${run.session.calibration.visualOffsetMs} ms`);
}

function endRun(): void {
  if (!run) return;
  const endMs = performance.now();
  renderJudgements(runtime.endRun());
  laneRun = laneState(run.session);
  const inputs = [...run.session.inputs()];
  // Song time heard at a timestamp is affine during one run: heard = ms/1000 + k.
  const ks = inputs.map((i) => i.heard - i.timestamp / 1000).sort((a, b) => a - b);
  const k = ks.length ? ks[ks.length >> 1]! : clock.heardAt(endMs) - endMs / 1000;
  lastRun = { targets: run.targets, inputs, startMs: run.startMs, endMs, k, cal: { ...run.session.calibration } };
  run = null;
  if (transport.isPlaying) void togglePlay();
  $<HTMLButtonElement>("run-start").disabled = false;
  $<HTMLButtonElement>("run-stop").disabled = true;
  $<HTMLButtonElement>("replay").disabled = !inputs.length;
}
$("run-start").onclick = () => void startRun();
$("run-stop").onclick = endRun;

function renderJudgements(js: Judgement[]): void {
  const body = $("judge-table").querySelector("tbody")!;
  body.innerHTML = "";
  for (const j of js) {
    const raw = run?.session.inputs().find((i) => i.id === j.inputId) ?? lastRun?.inputs.find((i) => i.id === j.inputId);
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${j.targetId}</td><td>${fmt(j.targetTime)}</td><td class="v-${j.verdict}">${j.verdict}</td><td>${Number.isNaN(j.errorMs) ? "—" : j.errorMs.toFixed(1)}</td><td>${raw ? fmt(raw.heard) : "—"}</td>`;
    body.append(tr);
  }
}

function showFeedback(j: Judgement): void {
  const el = $("feedback");
  el.className = `feedback v-${j.verdict}`;
  el.textContent = j.verdict === "miss" ? "MISS" : `${j.verdict.toUpperCase()}  ${j.errorMs > 0 ? "+" : ""}${j.errorMs.toFixed(0)} ms`;
}

$("replay").onclick = () => {
  if (!lastRun || loading) return;
  const { targets, inputs, k, cal } = lastRun;
  const heardAt = (ms: number) => ms / 1000 + k;
  const from = Math.min(lastRun.startMs, ...inputs.map((i) => i.timestamp)) - 100;
  const to = lastRun.endMs + 500;
  const dur = Number($<HTMLInputElement>("replay-ms").value);
  // Put the hitch just before the first input that hit a target, so that input is delivered late.
  const hitIds = new Set(replayWithFrames(targets, inputs, makeFrames(from, to), heardAt, cal).map((j) => j.inputId));
  const key = inputs.find((i) => hitIds.has(i.id)) ?? inputs[0]!;
  const atMs = key.timestamp - 30;
  const smooth = makeFrames(from, to);
  const hitched = makeFrames(from, to, { hitch: { atMs, durationMs: dur } });
  const a = replayWithFrames(targets, inputs, smooth, heardAt, cal);
  const b = replayWithFrames(targets, inputs, hitched, heardAt, cal);
  const c = judgeAtFrameTime(targets, inputs, hitched, heardAt, cal);
  const body = $("replay-table").querySelector("tbody")!;
  body.innerHTML = "";
  const cell = (j: Judgement | undefined) => (j ? `<span class="v-${j.verdict}">${j.verdict}</span> ${Number.isNaN(j.errorMs) ? "" : j.errorMs.toFixed(1)}` : "—");
  let same = 0;
  let changed = 0;
  let maxShift = 0;
  for (let i = 0; i < a.length; i++) {
    const ja = a[i]!;
    const jb = b.find((x) => x.targetId === ja.targetId);
    const jc = c.find((x) => x.targetId === ja.targetId);
    if (jb && jb.verdict === ja.verdict && (jb.errorMs === ja.errorMs || (Number.isNaN(jb.errorMs) && Number.isNaN(ja.errorMs)))) same++;
    if (jc && jc.verdict !== ja.verdict) changed++;
    if (jc && Number.isFinite(jc.errorMs - ja.errorMs)) maxShift = Math.max(maxShift, Math.abs(jc.errorMs - ja.errorMs));
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${ja.targetId}</td><td>${cell(ja)}</td><td>${cell(jb)}</td><td class="${jc && jc.verdict !== ja.verdict ? "diff" : ""}">${cell(jc)}</td>`;
    body.append(tr);
  }
  $("replay-summary").innerHTML = `Same ${inputs.length} timestamped inputs, ${dur} ms hitch starting 30 ms before the input for ${hitIds.size ? "the first hit" : "the first press"} (song ${fmt(heardAt(atMs), 2)} s). ` +
    `Timestamped judgement: <b>${same}/${a.length} identical</b>. Frame-time judgement: <b>${changed} verdict${changed === 1 ? "" : "s"} changed</b>, errors shifted by up to <b>${maxShift.toFixed(1)} ms</b>.`;
};

// ---------- Keyboard ----------
const HIT_KEYS = new Set(["Space", "KeyJ", "KeyF"]);
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT" && (e.target as HTMLInputElement).type !== "range" && (e.target as HTMLInputElement).type !== "checkbox") return;
  if (HIT_KEYS.has(e.code)) {
    e.preventDefault();
    if (e.repeat) return;
    if (tapTest) return tapTest.tap(e.timeStamp);
    if (run) {
      runtime.press(e.code, e.timeStamp);
      return;
    }
  }
  if (e.repeat && !e.code.startsWith("Arrow")) return;
  // Calibration taps above still work; track, chart and marker keys wait for the load.
  if (loading) return;
  const m = selectedMarker();
  switch (e.code) {
    case "KeyP":
      void togglePlay();
      break;
    case "KeyH": {
      const ms = Number($<HTMLInputElement>("hitch-ms").value);
      const until = performance.now() + ms;
      log(`simulated ${ms} ms render hitch (main thread blocked)`);
      while (performance.now() < until) {
        /* block the main thread like a long frame */
      }
      break;
    }
    case "KeyB":
    case "KeyO": {
      const kind = e.code === "KeyB" ? "beat" : "onset";
      const t = Math.round(clock.heard() * 1000) / 1000;
      editMarkers((ms) => addMarker(ms, kind, t), kind);
      break;
    }
    case "ArrowLeft":
    case "ArrowRight":
      if (!m) return;
      e.preventDefault();
      editMarkers((ms) => moveMarker(ms, m.id, Math.round((m.time + (e.code === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 0.01 : 0.001)) * 1e6) / 1e6), m.kind);
      updateSelectionButtons();
      break;
    case "Delete":
    case "Backspace":
      if (!m) return;
      editMarkers((ms) => removeMarker(ms, m.id), m.kind);
      selectedId = null;
      updateSelectionButtons();
      break;
    case "KeyS":
      if (!m || !chart) return;
      {
        const o = nearestMarker(chart.onsets, m.time, 0.08, (x) => x.id !== m.id);
        if (o) editMarkers((ms) => moveMarker(ms, m.id, o.time), m.kind);
        updateSelectionButtons();
      }
      break;
  }
});

// ---------- Log ----------
function log(msg: string): void {
  const li = document.createElement("li");
  li.textContent = msg;
  const ol = $("log");
  ol.prepend(li);
  while (ol.children.length > 60) ol.lastChild!.remove();
}

$("lead").oninput = () => ($("lead-v").textContent = `${$<HTMLInputElement>("lead").value} beats`);

// ---------- Frame loop ----------
function frame(): void {
  // Calibration is locked during a run; otherwise the runtime follows the sliders.
  if (!runtime.running) runtime.calibration = profile;
  const f = runtime.frame();
  calClock.mapper.sample();
  if (!outputWatcher && ctx.state === "running") startOutputWatcher();
  outputWatcher?.check();
  const { heard, visual } = f;

  // Judgement: driven by timestamps, advanced by the frame only to close miss windows.
  if (run && f.judgement) {
    const u = f.judgement;
    for (const j of [...u.added, ...u.revised]) {
      showFeedback(j);
      log(`${u.revised.includes(j) ? "revised" : "judged"} ${j.targetId}: ${j.verdict}${Number.isNaN(j.errorMs) ? "" : ` ${j.errorMs.toFixed(1)} ms`}`);
    }
    if (u.added.length || u.revised.length) renderJudgements(run.session.judgements());
    const lastTarget = run.targets[run.targets.length - 1]!;
    if (heard > lastTarget.time + 1.5) endRun();
  }

  // One-shot visual events.
  if (f.playing) for (const ev of f.cues.fired) if (ev.type === "start" && ev.cue.kind !== "audition") log(`fired ${ev.cue.kind} ${ev.cue.id} @ ${fmt(ev.time)} s`);

  // Calibration visual check: flash for 80 ms after each click, at the visual song time.
  // The visual tap test measures the display delay, so it draws with no visual offset.
  if (visualLoop || tapTest) {
    const vt = tapTest?.mode === "visual" ? calClock.heard() : visualSongTime(calClock.heard(), profile);
    const clicks = visualLoop ?? tapTest!.clicks;
    const on = clicks.some((c) => vt >= c && vt < c + 0.08);
    $("flashbox").classList.toggle("on", on);
  }

  if (track && chart) {
    const span = Number(zoom.value);
    if (transport.isPlaying && (heard > viewStart + span * 0.85 || heard < viewStart)) viewStart = Math.max(0, heard - span * 0.15);
    if (!transport.isPlaying && (heard < viewStart || heard > viewStart + span)) viewStart = Math.max(0, heard - span * 0.5);
    waveform.draw({
      start: viewStart,
      end: viewStart + span,
      playhead: heard,
      beats: chart.beats,
      onsets: chart.onsets,
      cues: compiled?.cues ?? [],
      selectedId,
      truthBeats: track.truth?.beats,
    });
    setReadout($("time"), `${fmt(heard)} s`);
    const tempo = analysis ? tempoAt(analysis.tempo.segments, heard) : undefined;
    const tempoText = !tempo ? "—" : tempo.steady ? `${tempo.bpm.toFixed(1)} BPM` : `~${Math.round(tempo.bpm)} BPM (free tempo)`;
    $("bpm").textContent = compiled?.grid ? `${tempoText} · beat ${compiled.grid.beatAt(heard).toFixed(2)}` : tempoText;
    const active = f.cues.active;
    $("active").textContent = active.length ? active.map((a) => `${a.cue.id} (${a.cue.kind}) ${(a.progress * 100).toFixed(0)}%`).join(" · ") : "No active cues.";
  }
  if (run) laneRun = laneState(run.session);
  drawStage($<HTMLCanvasElement>("stage"), timeline, visual, compiled ? {
    targets: judgedCues,
    grid: compiled.grid,
    leadBeats: Number($<HTMLInputElement>("lead").value),
    judgements: laneRun?.judgements,
    presses: laneRun?.presses,
  } : undefined);
  renderDiag();
  requestAnimationFrame(frame);
}

let diagAt = 0;
function renderDiag(): void {
  const now = performance.now();
  if (now - diagAt < 500) return;
  diagAt = now;
  const delay = clock.mapper.offset() !== null ? clock.mapper.outputDelay() * 1000 : NaN;
  $("diag").textContent =
    `audio ${ctx.state} · ${ctx.sampleRate} Hz · clock ${clock.mapper.source} · output delay ${fmt(delay, 1)} ms · base ${fmt(ctx.baseLatency * 1000, 1)} ms · output ${fmt((ctx.outputLatency ?? NaN) * 1000, 1)} ms · ` +
    `isolated ${crossOriginIsolated ? "yes" : "no"} · setup "${profile.setupId}" in ${profile.inputOffsetMs} / vis ${profile.visualOffsetMs} ms`;
}

requestAnimationFrame(frame);
