// Night Lanes' screens. Every rule and timing decision lives in the skeleton: the engine
// (Calibrator, PlaySession), the editor (AuthoringSession) and the game's settings
// (src/game.ts). This file only draws and forwards input.
import { Calibrator, CueTimeline, InterruptionWatcher, PlaySession, RhythmRuntime, type Chart, type Judgement } from "@skeleton-crew/engine";
import { AuthoringSession, fetchTrack, importChart, type Track } from "@skeleton-crew/editor";
import type { Score, Song } from "@skeleton-crew/game";
import { NIGHT_LANES as GAME } from "./game.ts";
import { drawStage, type Grade } from "./render.ts";
import bundled from "./song.chart.json" with { type: "json" };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const say = (text: string) => ($("status").textContent = text);
const AHEAD = 1.6;

const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx, { judgement: { keyLanes: GAME.keyLanes }, interruptions: new InterruptionWatcher({ document, ctx }), pauseOnInterrupt: true });
const play = new PlaySession(runtime, GAME.keyLanes);
const calibrator = new Calibrator({ ctx, onTapDone: showTapResult });
const author = new AuthoringSession(GAME.plugin, GAME.recording, { worker: () => new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" }) });

let track: Track | null = null;
let song: Song | null = null;
let timeline: CueTimeline | null = null;
let score: Score | null = null;
const pressed = new Set<string>();
const cleared = new Set<string>();
let flash: { grade: Grade; at: number } | null = null;

// ---------- Chart ----------
function useChart(chart: Chart, source: string): boolean {
  const s = GAME.load(chart);
  if (!s.ok || !s.notes.length) return say(`Cannot play ${source}: ${s.errors.slice(0, 3).join("; ") || "it has no notes"}`), false;
  song = s;
  timeline = new CueTimeline(s.compiled.cues);
  if (track) runtime.setBuffer(track.buffer);
  runtime.setChart(s.compiled);
  $("chart-info").textContent = `${source} · ${s.notes.length} notes, ${s.notes.filter((n) => n.kind === "hold").length} holds`;
  button("play").disabled = false;
  return true;
}

// ---------- Play ----------
async function start(): Promise<void> {
  if (!song || play.active || author.recording) return;
  calibrator.cancelTapTest();
  if (ctx.state !== "running") await ctx.resume();
  score = GAME.newScore(song.notes.map(() => 0));
  cleared.clear();
  flash = null;
  $("result").hidden = $("panel").hidden = true;
  await play.start(song.targets, { from: Math.max(0, song.notes[0]!.start - 3), calibration: calibrator.calibration });
  setPlaying(true);
}

function grade(j: Judgement): void {
  score = GAME.apply(score!, j, 0).score;
}

/** The song ended: every note counts. Stopped: only notes already judged count. */
function end(reason: "ended" | "stopped"): void {
  if (!play.active || !score) return;
  if (reason === "ended") for (const j of play.finish()) grade(j);
  else play.stop();
  const s = (score = GAME.finish(score));
  const r = GAME.rank(s);
  setPlaying(false);
  $("rank").textContent = reason === "ended" ? r.letter : "—";
  $("result-score").textContent = `${s.points.toLocaleString()} points · ${Math.round(r.share * 100)}% · max combo ${s.maxCombo}${r.fullCombo ? " · FULL COMBO" : ""}${reason === "stopped" ? " · stopped" : ""}`;
  $("result-counts").textContent = ["perfect", "great", "good", "bad", "miss"].map((g) => `${g} ${s.counts[g] ?? 0}`).join(" · ");
  $("result").hidden = false;
}

function setPlaying(on: boolean): void {
  button("play").hidden = on;
  button("stop").hidden = !on;
  button("record").disabled = on;
}

runtime.on("ended", () => (author.recording ? finishTake() : end("ended")));
runtime.on("interrupted", (e) => e.paused && say("Paused: the tab was hidden or audio stopped. Press Stop and play again."));
$("play").onclick = () => void start();
$("again").onclick = () => void start();
$("stop").onclick = () => (author.recording ? finishTake() : end("stopped"));

// ---------- Authoring ----------
function showDraft(prefix: string): void {
  const n = author.chart?.cues.length ?? 0;
  $("author-status").textContent = `${prefix} Draft: ${n} notes.`;
  button("undo").disabled = !author.canUndo;
  button("clear").disabled = button("export").disabled = n === 0;
  if (!n || !useChart(author.chart!, "your chart")) useChart(bundled as Chart, "bundled chart");
}

async function startTake(): Promise<void> {
  if (!track || play.active || author.recording) return;
  calibrator.cancelTapTest();
  if (ctx.state !== "running") await ctx.resume();
  $("author-status").textContent = "Finding beats…";
  await author.open(track);
  runtime.calibration = calibrator.calibration;
  await author.startTake(runtime, { clicks: "beats" });
  timeline = new CueTimeline(GAME.load(author.chart!).compiled.cues);
  $("panel").hidden = $("result").hidden = true;
  setPlaying(true);
  $("author-status").textContent = "Recording: tap and hold the lane keys.";
}

function finishTake(): void {
  const ids = author.finishTake();
  setPlaying(false);
  $("panel").hidden = false;
  showDraft(`Take added ${ids.length} notes.`);
}

$("record").onclick = () => void startTake().catch((err) => ($("author-status").textContent = `Could not record: ${(err as Error).message}`));
$("undo").onclick = () => author.undo() && showDraft("Take undone.");
$("clear").onclick = () => (author.clear(), showDraft("Cleared."));
$("export").onclick = () => {
  const out = author.export();
  if (!out) return;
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
  if (!f || !track || play.active || author.recording) return;
  try {
    const { chart, match } = importChart(await f.text(), track.recording);
    if (useChart(chart, f.name) && !match.ok) say(`${match.reason}. Notes may not line up with the music.`);
  } catch (err) {
    say(`Could not read ${f.name}: ${(err as Error).message}`);
  }
};
$("chart-default").onclick = () => void (!play.active && !author.recording && useChart(bundled as Chart, "bundled chart"));

// ---------- Calibration ----------
function showProfile(): void {
  const p = calibrator.profile;
  $<HTMLInputElement>("in-off").value = String(p.inputOffsetMs);
  $<HTMLInputElement>("vis-off").value = String(p.visualOffsetMs);
  $("in-off-v").textContent = `${p.inputOffsetMs} ms`;
  $("vis-off-v").textContent = `${p.visualOffsetMs} ms`;
  $<HTMLInputElement>("setup").value = p.setupId;
  $("cal-status").textContent = calibrator.saved ? "Saved." : "Not saved yet.";
}
$("in-off").oninput = (e) => (calibrator.setOffsets({ inputOffsetMs: Number((e.target as HTMLInputElement).value) }), showProfile());
$("vis-off").oninput = (e) => (calibrator.setOffsets({ visualOffsetMs: Number((e.target as HTMLInputElement).value) }), showProfile());
$("setup").onchange = (e) => (calibrator.useSetup((e.target as HTMLInputElement).value), showProfile());
$("cal-save").onclick = () => (calibrator.save(), showProfile());
$("panel-toggle").onclick = () => ($("panel").hidden = !$("panel").hidden);

function showTapResult(): void {
  button("tap-stop").disabled = true;
  const r = calibrator.lastResult;
  if (!r) return void ($("tap-result").textContent = "Tap test cancelled.");
  $("tap-result").textContent = `${r.analysis.used} taps used · median ${r.analysis.medianMs.toFixed(1)} ms · spread ${r.analysis.stdMs.toFixed(1)} ms · ${r.analysis.quality} `;
  if (r.suggestedInputOffsetMs === null) return;
  const apply = document.createElement("button");
  apply.textContent = `Use ${r.suggestedInputOffsetMs} ms`;
  apply.onclick = () => (calibrator.applySuggestion(), showProfile());
  $("tap-result").append(apply);
}
$("tap-start").onclick = async () => {
  if (play.active || author.recording) return;
  if (ctx.state !== "running") await ctx.resume();
  await calibrator.startTapTest();
  $("tap-result").textContent = "Tap a lane key on each click…";
  button("tap-stop").disabled = false;
};
$("tap-stop").onclick = () => (calibrator.finishTapTest() ?? calibrator.cancelTapTest(), showTapResult());

// ---------- Input ----------
// Each press and release is judged, recorded or tapped from the event's own timestamp.
function onKey(e: KeyboardEvent, type: "down" | "up"): void {
  if (e.code === "Escape" && type === "down" && (play.active || author.recording)) return author.recording ? finishTake() : end("stopped");
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  const lane = play.key(e, type);
  if (!lane) return;
  e.preventDefault();
  if (type === "down" && !e.repeat && calibrator.tapping) calibrator.tap(e.timeStamp);
  if (!e.repeat) author.key(lane, e.timeStamp, type);
  if (type === "down") pressed.add(lane);
  else pressed.delete(lane);
}
window.addEventListener("keydown", (e) => onKey(e, "down"));
window.addEventListener("keyup", (e) => onKey(e, "up"));

// ---------- Frame loop ----------
function frame(): void {
  if (!runtime.running && !author.recording) runtime.calibration = calibrator.calibration;
  const { frame: f, updated, finals } = play.frame();
  for (const j of updated) {
    if (j.verdict !== "miss") cleared.add(j.targetId);
    flash = { grade: GAME.grade(j).name as Grade, at: f.visual };
  }
  for (const j of finals) {
    grade(j);
    if (j.verdict === "miss") flash = { grade: "miss", at: f.visual };
  }
  drawStage($<HTMLCanvasElement>("stage"), { t: f.visual, timeline, ahead: AHEAD, pressed, cleared, flash, combo: score?.combo ?? 0 });
  requestAnimationFrame(frame);
}

showProfile();
fetchTrack(ctx, new URL("music/4.35.flac", document.baseURI), "4.35.flac")
  .then((t) => {
    track = t;
    useChart(bundled as Chart, "bundled chart");
    say("Ready.");
  })
  .catch((err) => say(`Could not load the song: ${(err as Error).message}`));
requestAnimationFrame(frame);
