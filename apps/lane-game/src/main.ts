import {
  CalibrationStore,
  CueTimeline,
  inputSongTime,
  InterruptionWatcher,
  RhythmRuntime,
  scheduleClick,
  visualSongTime,
  type CalibrationProfile,
  type Chart,
  type Judgement,
} from "@skeleton-crew/engine";
import { analyzeTrack, auditionCues, compileFor, exportChart, importChart, newChart, openTrack, recordTaps, TapRecorder, type Track } from "@skeleton-crew/editor";
import { LANE_KEYS, LANE_PLUGIN, LANE_RECORDING, loadSong, type Song } from "./lanes.ts";
import { drawStage } from "./render.ts";
import { applyGrade, grade, newScore, rank, type Grade, type Score } from "./score.ts";
import bundled from "./song.chart.json" with { type: "json" };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const AHEAD = 1.6;

const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx, {
  judgement: { keyLanes: LANE_KEYS },
  interruptions: new InterruptionWatcher({ document, ctx }),
  pauseOnInterrupt: true,
});
const store = new CalibrationStore();
let profile: CalibrationProfile = store.load(store.activeSetup);

let track: Track | null = null;
let song: Song | null = null;
let timeline: CueTimeline | null = null;
/** The scored run, if one is playing. */
let run: { score: Score; graded: Set<string> } | null = null;
let score: Score | null = null;
const pressed = new Set<string>();
const cleared = new Set<string>();
let flash: { grade: Grade; at: number } | null = null;

const say = (text: string) => ($("status").textContent = text);

// ---------- Song and chart ----------
function useChart(chart: Chart, source: string): boolean {
  const s = loadSong(chart);
  if (!s.ok || !s.notes.length) {
    say(`Cannot play ${source}: ${s.errors.slice(0, 3).join("; ") || "it has no notes"}`);
    return false;
  }
  song = s;
  timeline = new CueTimeline(s.compiled.cues);
  runtime.setChart(s.compiled);
  const holds = s.notes.filter((n) => n.kind === "hold").length;
  $("chart-info").textContent = `${source} · ${s.notes.length} notes, ${holds} holds`;
  button("play").disabled = false;
  return true;
}

async function loadSongFile(): Promise<void> {
  const res = await fetch(new URL("music/4.35.flac", document.baseURI));
  if (!res.ok) throw new Error(`the song returned ${res.status}`);
  track = await openTrack(ctx, "4.35.flac", await res.arrayBuffer());
  runtime.setBuffer(track.buffer);
  useChart(bundled as Chart, "bundled chart");
  say("Ready.");
}

// ---------- Play ----------
async function play(): Promise<void> {
  if (!song || run || take) return;
  if (ctx.state !== "running") await ctx.resume();
  runtime.calibration = profile;
  await runtime.seek(Math.max(0, song.notes[0]!.start - 3));
  runtime.startRun(song.targets);
  run = { score: newScore(song.notes.length), graded: new Set() };
  score = run.score;
  cleared.clear();
  flash = null;
  $("result").hidden = true;
  $("panel").hidden = true;
  await runtime.play();
  setPlaying(true);
}

function applyFinal(j: Judgement): void {
  if (!run || run.graded.has(j.targetId)) return;
  run.graded.add(j.targetId);
  run.score = applyGrade(run.score, grade(j));
  score = run.score;
}

function endRun(): void {
  if (!run) return;
  for (const j of runtime.endRun()) applyFinal(j);
  runtime.pause();
  const s = run.score;
  run = null;
  setPlaying(false);
  const r = rank(s);
  $("rank").textContent = r.letter;
  $("result-score").textContent = `${s.points.toLocaleString()} points · ${Math.round(r.share * 100)}% · max combo ${s.maxCombo}${r.fullCombo ? " · FULL COMBO" : ""}`;
  $("result-counts").textContent = (["perfect", "great", "good", "bad", "miss"] as const).map((g) => `${g} ${s.counts[g]}`).join(" · ");
  $("result").hidden = false;
}

function setPlaying(on: boolean): void {
  button("play").hidden = on;
  button("stop").hidden = !on;
  button("record").disabled = on;
}

runtime.on("ended", () => (take ? finishTake() : endRun()));
runtime.on("interrupted", (e) => e.paused && say("Paused: the tab was hidden or audio stopped. Press Stop and play again."));
$("play").onclick = () => void play();
$("again").onclick = () => void play();
$("stop").onclick = () => (take ? finishTake() : endRun());

// ---------- Authoring ----------
// The editor package does the authoring; this screen plays the song and forwards key presses.
let draft: { chart: Chart; undo: Chart[] } | null = null;
let take: TapRecorder | null = null;

function showDraft(prefix: string): void {
  const n = draft?.chart.cues.length ?? 0;
  $("author-status").textContent = `${prefix} Draft: ${n} notes.`;
  button("undo").disabled = !draft?.undo.length;
  button("clear").disabled = button("export").disabled = n === 0;
  if (draft && n) useChart(draft.chart, "your chart");
}

async function startTake(): Promise<void> {
  if (!track || run || take) return;
  if (ctx.state !== "running") await ctx.resume();
  if (!draft) {
    $("author-status").textContent = "Finding beats…";
    const worker = () => new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" });
    draft = { chart: newChart(track.recording, await analyzeTrack(track, { worker }), "My chart"), undo: [] };
  }
  const compiled = compileFor(LANE_PLUGIN, draft.chart);
  timeline = new CueTimeline(compiled.cues);
  // A click on every beat to play along to.
  runtime.setChart({ ...compiled, cues: [...compiled.cues, ...auditionCues(draft.chart.beats)] }, (c) =>
    c.kind === "audition" ? (w) => scheduleClick(ctx, w, { frequency: Number(c.data.frequency), gain: 0.2 }) : null,
  );
  take = new TapRecorder();
  $("panel").hidden = true;
  $("result").hidden = true;
  setPlaying(true);
  $("author-status").textContent = "Recording: tap and hold the lane keys.";
  await runtime.seek(0);
  await runtime.play();
}

function finishTake(): void {
  if (!take || !draft) return;
  runtime.pause();
  const { chart, ids } = recordTaps(draft.chart, LANE_PLUGIN, take.taps(), LANE_RECORDING);
  take = null;
  setPlaying(false);
  if (ids.length) {
    draft.undo.push(draft.chart);
    draft.chart = chart;
  }
  $("panel").hidden = false;
  showDraft(`Take added ${ids.length} notes.`);
  if (!ids.length && song) useChart(bundled as Chart, "bundled chart");
}

$("record").onclick = () => void startTake().catch((err) => ($("author-status").textContent = `Could not record: ${(err as Error).message}`));
$("undo").onclick = () => {
  if (draft?.undo.length) (draft.chart = draft.undo.pop()!), showDraft("Take undone.");
};
$("clear").onclick = () => {
  if (!draft) return;
  draft.undo.push(draft.chart);
  draft.chart = { ...draft.chart, cues: [] };
  showDraft("Cleared.");
  useChart(bundled as Chart, "bundled chart");
};
$("export").onclick = () => {
  if (!draft) return;
  const out = exportChart(LANE_PLUGIN, draft.chart);
  if (!out.ok) return void ($("author-status").textContent = `Cannot export: ${out.errors.slice(0, 3).join("; ")}`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([out.text], { type: "application/json" }));
  a.download = out.fileName;
  a.click();
  URL.revokeObjectURL(a.href);
};
$<HTMLInputElement>("chart-file").onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (!f || !track || run || take) return;
  try {
    const { chart, match } = importChart(await f.text(), track.recording);
    if (useChart(chart, f.name) && !match.ok) say(`${match.reason}. Notes may not line up with the music.`);
  } catch (err) {
    say(`Could not read ${f.name}: ${(err as Error).message}`);
  }
};
$("chart-default").onclick = () => void (!run && !take && useChart(bundled as Chart, "bundled chart"));

// ---------- Calibration ----------
function showProfile(): void {
  $<HTMLInputElement>("in-off").value = String(profile.inputOffsetMs);
  $<HTMLInputElement>("vis-off").value = String(profile.visualOffsetMs);
  $("in-off-v").textContent = `${profile.inputOffsetMs} ms`;
  $("vis-off-v").textContent = `${profile.visualOffsetMs} ms`;
}
$("in-off").oninput = (e) => ((profile = { ...profile, inputOffsetMs: Number((e.target as HTMLInputElement).value) }), showProfile());
$("vis-off").oninput = (e) => ((profile = { ...profile, visualOffsetMs: Number((e.target as HTMLInputElement).value) }), showProfile());
$("cal-save").onclick = () => ((profile = store.save(profile)), say("Offsets saved for this setup."));
$("panel-toggle").onclick = () => ($("panel").hidden = !$("panel").hidden);

// ---------- Input ----------
// Presses and releases are judged, or recorded, from each event's own timestamp.
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && (run || take)) return take ? finishTake() : endRun();
  const lane = Object.hasOwn(LANE_KEYS, e.code) ? LANE_KEYS[e.code]! : null;
  if (!lane || (e.target as HTMLElement).tagName === "INPUT") return;
  e.preventDefault();
  if (e.repeat) return;
  pressed.add(lane);
  if (run) runtime.press(e.code, e.timeStamp);
  if (take) take.press(lane, inputSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration));
});
window.addEventListener("keyup", (e) => {
  const lane = Object.hasOwn(LANE_KEYS, e.code) ? LANE_KEYS[e.code]! : null;
  if (!lane) return;
  pressed.delete(lane);
  if (run) runtime.release(e.code, e.timeStamp);
  if (take) take.release(lane, inputSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration));
});

// ---------- Frame loop ----------
function frame(): void {
  if (!runtime.running) runtime.calibration = profile;
  const f = runtime.frame();
  if (run && f.judgement) {
    for (const j of [...f.judgement.added, ...f.judgement.revised]) {
      if (j.verdict !== "miss") cleared.add(j.targetId);
      flash = { grade: grade(j), at: visualSongTime(f.heard, runtime.calibration) };
    }
    for (const j of f.judgement.final) {
      applyFinal(j);
      if (j.verdict === "miss") flash = { grade: "miss", at: f.visual };
    }
  }
  drawStage($<HTMLCanvasElement>("stage"), { t: f.visual, timeline, ahead: AHEAD, pressed, cleared, flash, combo: score?.combo ?? 0 });
  requestAnimationFrame(frame);
}

showProfile();
void loadSongFile().catch((err) => say(`Could not load the song: ${(err as Error).message}`));
requestAnimationFrame(frame);
