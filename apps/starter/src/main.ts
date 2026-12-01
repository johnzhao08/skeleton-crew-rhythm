// The starter's screen. The engine plays the audio and judges each key press from its own
// event timestamp; the settings in game.ts turn judgements into grades and points. This
// file only forwards keys and draws.
import { PlaySession, RhythmRuntime, type Judgement } from "@skeleton-crew/engine";
import type { Score } from "@skeleton-crew/game";
import { STARTER as GAME } from "./game.ts";
import { starterChart, starterTrack } from "./song.ts";

const $ = (id: string) => document.getElementById(id)!;
const canvas = $("stage") as HTMLCanvasElement;
const playButton = $("play") as HTMLButtonElement;
/** Seconds of notes shown above the hit line. */
const AHEAD = 1.5;
const LANES = GAME.settings.lanes;

const ctx = new AudioContext({ latencyHint: "interactive" });
const track = starterTrack();
const buffer = ctx.createBuffer(1, track.samples.length, track.sampleRate);
buffer.copyToChannel(new Float32Array(track.samples), 0);
const song = GAME.load(starterChart(track));
if (!song.ok) throw new Error(`Starter chart is invalid: ${song.errors.join("; ")}`);

const runtime = new RhythmRuntime(ctx, { buffer, judgement: { keyLanes: GAME.keyLanes } });
runtime.setChart(song.compiled);
const play = new PlaySession(runtime, GAME.keyLanes);

let score: Score | null = null;
let last: { grade: string; errorMs: number } | null = null;
const hit = new Set<string>();
const pressed = new Set<string>();

async function start(): Promise<void> {
  if (play.active) return;
  if (ctx.state !== "running") await ctx.resume();
  score = GAME.newScore(song.notes.map(() => 0));
  last = null;
  hit.clear();
  $("result").textContent = "";
  playButton.hidden = true;
  await play.start(song.targets, { from: 0 });
}

function scoreFinal(j: Judgement): void {
  score = GAME.apply(score!, j, 0).score;
}

function end(reason: "ended" | "stopped"): void {
  if (!play.active || !score) return;
  if (reason === "ended") for (const j of play.finish()) scoreFinal(j);
  else play.stop();
  const s = (score = GAME.finish(score));
  pressed.clear();
  const counts = [...GAME.settings.grades.map((g) => g.name), GAME.settings.miss.name].map((g) => `${g} ${s.counts[g] ?? 0}`).join(" · ");
  const rank = reason === "ended" ? `Rank ${GAME.rank(s).letter}. ` : "Stopped. ";
  $("result").textContent = `${rank}${s.points} points, max combo ${s.maxCombo}. ${counts}`;
  playButton.textContent = "Play again";
  playButton.hidden = false;
  playButton.focus();
}

runtime.on("ended", () => end("ended"));
playButton.onclick = () => void start();

function onKey(e: KeyboardEvent, type: "down" | "up"): void {
  if (e.code === "Escape" && type === "down") return end("stopped");
  if (!play.active) return;
  const lane = play.key(e, type);
  if (!lane) return;
  e.preventDefault();
  if (type === "down") pressed.add(lane);
  else pressed.delete(lane);
}
window.addEventListener("keydown", (e) => onKey(e, "down"));
window.addEventListener("keyup", (e) => onKey(e, "up"));

function draw(t: number): void {
  const dpr = devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const laneW = w / LANES.length;
  const hitY = h - 60;
  LANES.forEach((lane, i) => {
    g.fillStyle = pressed.has(lane.id) ? "#2a3550" : "#161b26";
    g.fillRect(i * laneW + 4, 0, laneW - 8, h);
    g.fillStyle = "#9aa4b8";
    g.font = "600 20px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(lane.label ?? lane.id, i * laneW + laneW / 2, h - 20);
  });
  g.fillStyle = "#e8ecf4";
  g.fillRect(0, hitY - 2, w, 4);
  if (play.active) {
    for (const n of song.notes) {
      if (hit.has(n.id)) continue;
      const dt = n.start - t;
      if (dt > AHEAD || dt < -0.3) continue;
      const i = LANES.findIndex((l) => l.id === n.lane);
      g.fillStyle = "#ffb347";
      g.fillRect(i * laneW + 16, hitY - (dt / AHEAD) * hitY - 8, laneW - 32, 16);
    }
  }
  if (last) {
    g.fillStyle = "#e8ecf4";
    g.font = "700 28px system-ui, sans-serif";
    g.fillText(last.grade.toUpperCase(), w / 2, h / 2);
    if (Number.isFinite(last.errorMs)) {
      g.font = "500 16px ui-monospace, monospace";
      g.fillText(`${last.errorMs > 0 ? "+" : ""}${last.errorMs.toFixed(0)} ms`, w / 2, h / 2 + 26);
    }
  }
}

function frame(): void {
  const { frame: f, updated, finals } = play.frame();
  // Instant feedback from provisional judgements; points only from final ones.
  for (const j of updated) {
    if (j.verdict !== "miss") hit.add(j.targetId);
    last = { grade: GAME.grade(j).name, errorMs: j.errorMs };
  }
  for (const j of finals) {
    scoreFinal(j);
    if (j.verdict === "miss") last = { grade: GAME.settings.miss.name, errorMs: NaN };
  }
  if (play.active && score) $("score").textContent = `${score.points} points · combo ${score.combo}`;
  draw(f.visual);
  requestAnimationFrame(frame);
}

playButton.disabled = false;
requestAnimationFrame(frame);
