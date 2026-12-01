import {
  addMarker,
  analyzeInWorker,
  analyzeRecording,
  bufferToMono,
  compileChart,
  createChart,
  CueTimeline,
  decodeAudio,
  describeRecording,
  matchRecording,
  moveMarker,
  nearestMarker,
  normalizeChart,
  parseChart,
  removeMarker,
  RhythmRuntime,
  scheduleClick,
  serializeChart,
  type AnalysisProgress,
  type AnalysisResult,
  type Chart,
  type CompiledChart,
  type CompiledCue,
  type Cue,
  type Marker,
  type RecordingRef,
} from "@skeleton-crew/engine";
import { encodeWav, generateDemoTrack } from "@skeleton-crew/engine/fixtures";
import { addCueAt, addFade, addImpact, EDITOR_KINDS, removeCue, snapCue } from "./authoring.ts";
import { drawStage } from "./stage.ts";
import { Waveform } from "./waveform.ts";
import { setReadout } from "./readout.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const num = (id: string) => Number($<HTMLInputElement>(id).value);
const fmt = (t: number, d = 3) => (Number.isFinite(t) ? t.toFixed(d) : "—");

const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx);
const transport = runtime.transport;
const waveform = new Waveform($<HTMLCanvasElement>("wave"));

interface Track {
  name: string;
  mono: Float32Array;
  recording: RecordingRef;
}
let track: Track | null = null;
let chart: Chart | null = null;
let compiled: CompiledChart | null = null;
let timeline: CueTimeline | null = null;
let selectedMarkerId: string | null = null;
let selectedCueId: string | null = null;
let viewStart = 0;
let loadToken = 0;

// ---------- Loading and analysis ----------
function showProgress(p: AnalysisProgress | null): void {
  $("progress").hidden = p === null;
  if (!p) return;
  $<HTMLProgressElement>("progress-bar").value = p.fraction;
  $("progress-text").textContent = `Analysing · ${p.stage} · ${Math.round(p.fraction * 100)}%`;
}

/** Analyse off the main thread when a worker starts, else on the main thread. */
async function analyze(mono: Float32Array, sampleRate: number, onProgress: (p: AnalysisProgress) => void): Promise<AnalysisResult> {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" });
    const w = worker;
    const failed = new Promise<never>((_, reject) => w.addEventListener("error", () => reject(new Error("worker failed"))));
    return await Promise.race([analyzeInWorker(w, mono, sampleRate, { onProgress }), failed]);
  } catch (err) {
    console.warn("Analysing on the main thread", err);
    return analyzeRecording(mono, sampleRate, { onProgress });
  } finally {
    worker?.terminate();
  }
}

async function loadBytes(name: string, bytes: ArrayBuffer): Promise<void> {
  const token = ++loadToken;
  const current = () => token === loadToken;
  runtime.pause();
  runtime.setChart(null);
  track = null;
  chart = null;
  setTrackButtons(false);
  $("track-info").textContent = `Decoding ${name}…`;
  try {
    const buffer = await decodeAudio(ctx, bytes);
    const recording = await describeRecording(name, bytes, buffer.duration, undefined, { sampleRate: buffer.sampleRate, frames: buffer.length });
    if (!current()) return;
    const mono = bufferToMono(buffer);
    runtime.setBuffer(buffer);
    waveform.setAudio(mono, buffer.sampleRate);
    showProgress({ stage: "spectral", fraction: 0 });
    const result = await analyze(mono, buffer.sampleRate, (p) => current() && showProgress(p));
    if (!current()) return;
    track = { name, mono, recording };
    $("track-info").textContent = `${name} · ${fmt(buffer.duration, 2)} s · ${result.beats.length} beats · ${result.onsets.length} onsets`;
    setChart(createChart(recording, { title: name, beats: result.beats, onsets: result.onsets, cues: [] }));
    viewStart = 0;
    $("wave-empty").hidden = true;
    setTrackButtons(true);
  } catch (err) {
    if (current()) $("track-info").textContent = `Could not load ${name}: ${(err as Error).message}`;
  } finally {
    if (current()) showProgress(null);
  }
}

function setTrackButtons(on: boolean): void {
  for (const id of ["play", "rewind", "export", "add-flash", "add-slam", "example"]) button(id).disabled = !on;
  if (!on) updateSelection();
}

$("load-demo").onclick = () => {
  const demo = generateDemoTrack({ sampleRate: 44100 });
  void loadBytes("demo-percussion.wav", encodeWav(demo.samples, demo.sampleRate).buffer as ArrayBuffer);
};
$<HTMLInputElement>("file").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) await loadBytes(f.name, await f.arrayBuffer());
};

// ---------- Chart ----------
function setChart(next: Chart): void {
  chart = next;
  compiled = compileChart(chart, { kinds: EDITOR_KINDS });
  timeline = new CueTimeline(compiled.cues);
  if (selectedCueId && !chart.cues.some((c) => c.id === selectedCueId)) selectedCueId = null;
  if (selectedMarkerId && !allMarkers().some((m) => m.id === selectedMarkerId)) selectedMarkerId = null;
  rebuildSounds();
  renderCues();
  renderIssues();
  updateSelection();
  const r = chart.recording;
  $("recording-ref").textContent = `recording ${r.name} · ${r.duration} s · sha256 ${r.sha256}`;
}

const allMarkers = (): Marker[] => (chart ? [...chart.beats, ...chart.onsets] : []);
const selectedMarker = () => allMarkers().find((m) => m.id === selectedMarkerId);
const selectedCue = (): CompiledCue | undefined => (selectedCueId ? compiled?.byId.get(selectedCueId) : undefined);

function anchorText(c: Cue): string {
  const a = c.at;
  const base = a.type === "time" ? `t=${a.time.toFixed(3)}` : a.type === "cue" ? `cue ${a.cueId}` : a.type === "bar" ? `bar ${a.bar}` : `${a.type} ${a.markerId}`;
  return c.offsetBeats ? `${base} ${c.offsetBeats > 0 ? "+" : ""}${c.offsetBeats} beats` : base;
}

function renderCues(): void {
  const body = $("cue-table").querySelector("tbody")!;
  body.replaceChildren();
  $("cues-empty").hidden = !!chart?.cues.length;
  if (!chart || !compiled) return;
  for (const cue of chart.cues) {
    const cc = compiled.byId.get(cue.id);
    const tr = document.createElement("tr");
    tr.className = cue.id === selectedCueId ? "selected" : "";
    for (const text of [cue.id, `${cue.kind}${cue.judged ? " ★" : ""}`, anchorText(cue), fmt(cc?.start ?? NaN), fmt(cc?.end ?? NaN)]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    tr.onclick = () => {
      selectedCueId = cue.id;
      renderCues();
      updateSelection();
    };
    body.append(tr);
  }
}

function renderIssues(): void {
  const el = $("issues");
  el.replaceChildren();
  if (!compiled) return;
  if (compiled.ok && !compiled.issues.length) {
    el.innerHTML = `<div class="issue" style="color:var(--ok)">✓ Chart valid (${compiled.cues.length} cues)</div>`;
    return;
  }
  for (const i of compiled.issues.slice(0, 6)) {
    const d = document.createElement("div");
    d.className = `issue ${i.severity}`;
    d.textContent = `${i.severity === "error" ? "✕" : "!"} ${i.message}`;
    el.append(d);
  }
  if (compiled.issues.length > 6) el.append(`… and ${compiled.issues.length - 6} more`);
}

function updateSelection(): void {
  const m = selectedMarker();
  const c = selectedCue();
  button("add-impact").disabled = m?.kind !== "onset";
  button("add-fade").disabled = !m;
  for (const id of ["snap-onset", "snap-beat", "seek-into", "delete-cue"]) button(id).disabled = !c;
  $("selection").textContent = m
    ? `Selected ${m.kind} ${m.id} at ${fmt(m.time)} s · ${m.origin}${m.band ? ` · ${m.band} band` : ""} · strength ${m.strength.toFixed(2)}`
    : "No marker selected.";
}

$("add-impact").onclick = () => {
  const m = selectedMarker();
  if (!chart || m?.kind !== "onset") return;
  const r = addImpact(chart, m.id, { warningBeats: num("warn-beats") });
  selectedCueId = r.slamId;
  setChart(r.chart);
};
$("add-fade").onclick = () => {
  const m = selectedMarker();
  if (!chart || !m) return;
  const r = addFade(chart, m, { beats: num("fade-beats"), from: num("fade-from"), to: num("fade-to") });
  selectedCueId = r.cueId;
  setChart(r.chart);
};
function addAtPlayhead(kind: "flash" | "slam"): void {
  if (!chart) return;
  const r = addCueAt(chart, kind, transport.position());
  selectedCueId = r.cueId;
  setChart(r.chart);
}
$("add-flash").onclick = () => addAtPlayhead("flash");
$("add-slam").onclick = () => addAtPlayhead("slam");

function snapSelected(kind: "onset" | "beat"): void {
  const c = selectedCue();
  if (!chart || !c) return;
  const r = snapCue(chart, c.id, kind, 0.25, c.start);
  if (!r.markerId) return log(`no ${kind} within 250 ms of ${c.id}`);
  log(`snapped ${c.id} to ${kind} ${r.markerId}`);
  setChart(r.chart);
}
$("snap-onset").onclick = () => snapSelected("onset");
$("snap-beat").onclick = () => snapSelected("beat");
$("delete-cue").onclick = () => {
  if (chart && selectedCueId) setChart(removeCue(chart, selectedCueId));
};
$("seek-into").onclick = () => {
  const c = selectedCue();
  if (c) void seekTo(c.instant ? c.start - 1 : (c.start + c.end) / 2);
};

/** A standalone lighting sequence on the beat map: fade up, dip at the tempo change, swell, and a flash on the last onset. */
$("example").onclick = () => {
  if (!chart) return;
  let next: Chart = { ...chart, cues: chart.cues.filter((c) => c.kind !== "fade" && c.kind !== "flash") };
  const fades: [number, number, number, number][] = [
    [0, 8, 0, 1],
    [10, 4, 1, 0.3],
    [16, 8, 0.3, 1],
  ];
  for (const [at, beats, from, to] of fades) {
    const beat = nearestMarker(next.beats, at, 2);
    if (beat) next = addFade(next, beat, { beats, from, to }).chart;
  }
  const last = next.onsets[next.onsets.length - 1];
  if (last) {
    const flash = addCueAt(next, "flash", last.time);
    next = snapCue(flash.chart, flash.cueId, "onset", 0.01, last.time).chart;
  }
  selectedCueId = null;
  setChart(next);
  log("example lighting sequence built");
};

$("export").onclick = () => {
  if (!chart) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([serializeChart(chart)], { type: "application/json" }));
  a.download = `${chart.recording.name.replace(/\.[^.]+$/, "")}.chart.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

$<HTMLInputElement>("import").onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (!f) return;
  try {
    const { chart: repaired, changes } = normalizeChart(JSON.parse(await f.text()));
    const imported = parseChart(JSON.stringify(repaired));
    if (changes.length) log(`import repaired ${changes.length} field(s)`);
    if (!track) return alert("Load the chart's recording first, then import the chart.");
    const match = matchRecording(imported.recording, track.recording);
    if (!match.ok && !confirm(`${match.reason}. Load the chart anyway?`)) return;
    selectedCueId = null;
    selectedMarkerId = null;
    setChart(imported);
  } catch (err) {
    alert(`Could not import chart: ${(err as Error).message}`);
  }
};

// ---------- Sounds ----------
/** Hand the chart to the runtime, with auditioned beats and onsets as unjudged click cues. */
function rebuildSounds(): void {
  if (!chart || !compiled) return runtime.setChart(null);
  const click = (m: Marker, frequency: number): CompiledCue =>
    ({ id: `audition-${m.id}`, kind: "audition", track: "audition", start: m.time, end: m.time, instant: true, judged: false, beat: NaN, data: { frequency } });
  const extra: CompiledCue[] = [];
  if ($<HTMLInputElement>("aud-beats").checked) for (const b of chart.beats) extra.push(click(b, 1600));
  if ($<HTMLInputElement>("aud-onsets").checked) for (const o of chart.onsets) extra.push(click(o, o.band === "low" ? 500 : o.band === "mid" ? 900 : 2400));
  const cueSounds = $<HTMLInputElement>("aud-cues").checked;
  runtime.setChart({ ...compiled, cues: [...compiled.cues, ...extra] }, (c) => {
    if (c.kind === "audition") return (w) => scheduleClick(ctx, w, { frequency: Number(c.data.frequency), gain: 0.35 });
    if (!cueSounds) return null;
    if (c.kind === "warning") return (w) => scheduleClick(ctx, w, { frequency: 330, gain: 0.4, duration: 0.15 });
    if (c.kind === "slam" || c.kind === "flash") return (w) => scheduleClick(ctx, w, { frequency: 140, gain: 0.7, duration: 0.12 });
    return null;
  });
}
for (const id of ["aud-beats", "aud-onsets", "aud-cues"]) $(id).onchange = rebuildSounds;

// ---------- Transport ----------
async function togglePlay(): Promise<void> {
  if (!track) return;
  if (transport.isPlaying) runtime.pause();
  else await runtime.play();
  $("play").textContent = transport.isPlaying ? "Pause (P)" : "Play (P)";
}
async function seekTo(t: number): Promise<void> {
  t = Math.max(0, Math.min(t, transport.duration));
  await runtime.seek(t);
  log(`seek → ${fmt(t)} s (state rebuilt, nothing fired)`);
}
runtime.on("ended", () => ($("play").textContent = "Play (P)"));
$("play").onclick = () => void togglePlay();
$("rewind").onclick = () => void seekTo(0);

$("wave").addEventListener("pointerdown", (e) => {
  if (!track) return;
  const m = waveform.markerAt(e.clientX, e.clientY);
  selectedMarkerId = m?.id ?? null;
  updateSelection();
  if (!m) void seekTo(waveform.timeAtX(e.clientX));
});

function editMarkers(kind: "beat" | "onset", fn: (ms: Marker[]) => Marker[]): void {
  if (!chart) return;
  try {
    setChart(kind === "beat" ? { ...chart, beats: fn(chart.beats) } : { ...chart, onsets: fn(chart.onsets) });
  } catch (err) {
    log(`edit refused: ${(err as Error).message}`);
  }
}

window.addEventListener("keydown", (e) => {
  const el = e.target as HTMLElement;
  if (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range" && (el as HTMLInputElement).type !== "checkbox") return;
  if (!track || !chart) return;
  if (e.repeat && !e.code.startsWith("Arrow")) return;
  const m = selectedMarker();
  switch (e.code) {
    case "KeyP":
    case "Space":
      e.preventDefault();
      void togglePlay();
      break;
    case "KeyF":
      addAtPlayhead("flash");
      break;
    case "KeyB":
    case "KeyO": {
      const kind = e.code === "KeyB" ? "beat" : "onset";
      editMarkers(kind, (ms) => addMarker(ms, kind, Math.round(transport.position() * 1000) / 1000));
      break;
    }
    case "ArrowLeft":
    case "ArrowRight":
      if (!m) return;
      e.preventDefault();
      {
        const step = (e.code === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 0.01 : 0.001);
        editMarkers(m.kind, (ms) => moveMarker(ms, m.id, Math.round((m.time + step) * 1e6) / 1e6));
      }
      break;
    case "Delete":
    case "Backspace":
      if (m) {
        editMarkers(m.kind, (ms) => removeMarker(ms, m.id));
        selectedMarkerId = null;
        updateSelection();
      } else if (selectedCueId) {
        setChart(removeCue(chart, selectedCueId));
      }
      break;
  }
});

// ---------- Log and frame loop ----------
function log(msg: string): void {
  const li = document.createElement("li");
  li.textContent = msg;
  const ol = $("log");
  ol.prepend(li);
  $("log-empty").hidden = true;
  while (ol.children.length > 40) ol.lastChild!.remove();
}

function frame(): void {
  const f = runtime.frame();
  if (f.playing) for (const ev of f.cues.fired) if (ev.type === "start" && ev.cue.kind !== "audition") log(`fired ${ev.cue.kind} ${ev.cue.id} @ ${fmt(ev.time)} s`);
  if (track && chart) {
    const span = num("zoom");
    const t = f.heard;
    if (transport.isPlaying && (t > viewStart + span * 0.85 || t < viewStart)) viewStart = Math.max(0, t - span * 0.15);
    if (!transport.isPlaying && (t < viewStart || t > viewStart + span)) viewStart = Math.max(0, t - span * 0.5);
    waveform.draw({ start: viewStart, end: viewStart + span, playhead: t, beats: chart.beats, onsets: chart.onsets, cues: compiled?.cues ?? [], selectedId: selectedMarkerId, selectedCueId });
    setReadout($("time"), `${fmt(t)} s`);
    $("bpm").textContent = compiled?.grid ? `${compiled.grid.bpmAt(t).toFixed(1)} BPM · beat ${compiled.grid.beatAt(t).toFixed(2)}` : "";
    const active = f.cues.active.filter((a) => a.cue.kind !== "audition");
    $("active").textContent = active.length ? active.map((a) => `${a.cue.id} ${(a.progress * 100).toFixed(0)}%`).join(" · ") : "No active cues.";
  }
  drawStage($<HTMLCanvasElement>("stage"), timeline, f.visual);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
