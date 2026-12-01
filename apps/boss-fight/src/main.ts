import {
  CalibrationStore,
  clickTrack,
  CueTimeline,
  inputSongTime,
  InterruptionWatcher,
  judgeAtFrameTime,
  makeFrames,
  matchRecording,
  normalizeChart,
  parseChart,
  replayWithFrames,
  RhythmRuntime,
  scheduleClick,
  SoundScheduler,
  TapTest,
  visualSongTime,
  Transport,
  type Calibration,
  type CalibrationProfile,
  type Chart,
  type Judgement,
  type JudgementSession,
  type RawInput,
  type RecordingRef,
  type Target,
  type Verdict,
} from "@skeleton-crew/engine";
import { analyzeTrack, auditionCues, compileFor, exportChart, newChart, openTrack, recordTaps, TapRecorder, type Track } from "@skeleton-crew/editor";
import { applyJudgement, feedbackText, finishCombat, newCombat, type CombatEvent, type CombatState } from "./combat.ts";
import bundled from "./encounter.chart.json" with { type: "json" };
import { DIRECTION_KEYS, FIGHT_PLUGIN, FIGHT_RECORDING, loadEncounter, slamDamage, slamDirection, type Direction, type Encounter } from "./encounter.ts";
import { drawArena } from "./render.ts";
import { OUTRO_MS, outroProgress } from "./visuals.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const fmt = (t: number, d = 3) => (Number.isFinite(t) ? t.toFixed(d) : "—");

const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx, {
  judgement: { keyLanes: DIRECTION_KEYS },
  interruptions: new InterruptionWatcher({ document, ctx }),
  pauseOnInterrupt: true,
});
const store = new CalibrationStore();
let profile: CalibrationProfile = store.load(store.activeSetup);

/** The fight's song, and a song the player loaded to author on. */
let song: Track | null = null;
let custom: Track | null = null;
let recording: RecordingRef | null = null;
let encounter: Encounter | null = null;
let timeline: CueTimeline | null = null;

interface Fight {
  combat: CombatState;
  rows: Map<string, { j: Judgement; event?: CombatEvent }>;
  session: JudgementSession;
  startMs: number;
}
let fight: Fight | null = null;
let combat: CombatState | null = null;
let feedback: { text: string; verdict: Verdict; at: number } | null = null;
let pressAt = -Infinity;
let pressDir: Direction | null = null;
/** Latest verdict per slam in the running fight, for the arena to draw parries and hits. */
const verdicts = new Map<string, Verdict>();
/** The end-of-fight animation in progress, if any. It runs after the song stops, on the wall clock. */
let outro: { kind: "won" | "lost"; startMs: number } | null = null;
let outroTimer: ReturnType<typeof setTimeout> | null = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let lastRun: { targets: Target[]; inputs: RawInput[]; startMs: number; endMs: number; cal: Calibration } | null = null;

// ---------- Track and chart ----------
const SONG_URL = new URL("music/the-9th-circle.flac", document.baseURI).href;

async function loadTrack(): Promise<void> {
  $("status").textContent = "Loading the song…";
  const res = await fetch(SONG_URL);
  if (!res.ok) throw new Error(`${SONG_URL} returned ${res.status}`);
  song = await openTrack(ctx, "the-9th-circle.flac", await res.arrayBuffer());
  await useChart(bundled as Chart, "bundled encounter");
  showStatus();
}

/** Play the track a chart was authored against: the loaded song when it matches, else the fight's song. */
function trackFor(chart: Chart): Track | null {
  if (custom && matchRecording(chart.recording, custom.recording).ok) return custom;
  return song;
}

function notice(text: string | null): void {
  $("notice").hidden = text === null;
  $("notice").textContent = text ?? "";
}

async function useChart(chart: Chart, source: string): Promise<void> {
  const track = trackFor(chart);
  const enc = loadEncounter(chart);
  if (!enc.ok || !enc.slams.length) {
    notice(`Cannot fight this chart (${source}): ${enc.errors.slice(0, 3).join("; ") || "it has no judged slams"}`);
    return;
  }
  if (track) {
    recording = track.recording;
    runtime.setBuffer(track.buffer);
  }
  const match = recording ? matchRecording(chart.recording, recording) : { ok: true as const };
  notice(match.ok ? null : `${match.reason}. The slams may not line up with the music.`);
  encounter = enc;
  timeline = new CueTimeline(enc.compiled.cues);
  runtime.setChart(enc.compiled, (c) => {
    if (c.kind === "warning") return (w) => scheduleClick(ctx, w, { frequency: 330, gain: 0.25, duration: 0.12 });
    return null;
  });
  combat = newCombat(enc.slams.map(slamDamage));
  const first = enc.slams[0]!;
  $("chart-info").textContent = `${source} · ${chart.title ?? chart.recording.name} · ${enc.slams.length} slams · first slam ${first.id} at ${fmt(first.start)} s in the recording`;
  button("start").disabled = false;
  button("chart-default").disabled = source === "bundled encounter";
}

$<HTMLInputElement>("chart-file").onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (!f || fight) return;
  try {
    const { chart } = normalizeChart(JSON.parse(await f.text()));
    await useChart(parseChart(JSON.stringify(chart)), f.name);
  } catch (err) {
    notice(`Could not read ${f.name}: ${(err as Error).message}`);
  }
};
$("chart-default").onclick = () => void (!fight && useChart(bundled as Chart, "bundled encounter"));

// ---------- Fight ----------
async function startFight(): Promise<void> {
  if (!encounter || fight || take) return;
  stopTapTest();
  if (ctx.state !== "running") await ctx.resume();
  const firstWarning = Math.min(...encounter.compiled.cues.map((c) => c.start));
  await runtime.seek(Math.max(0, firstWarning - 2));
  runtime.calibration = profile;
  const session = runtime.startRun(encounter.targets);
  fight = { combat: newCombat(encounter.slams.map(slamDamage)), rows: new Map(), session, startMs: performance.now() };
  combat = fight.combat;
  feedback = null;
  verdicts.clear();
  outro = null;
  if (outroTimer) clearTimeout(outroTimer);
  outroTimer = null;
  $("results").querySelector("tbody")!.replaceChildren();
  $("results-empty").hidden = false;
  $("outcome").textContent = "";
  showPanel(false);
  $("title-card").hidden = true;
  $("end-card").hidden = true;
  await runtime.play();
  button("start").disabled = true;
  button("stop").hidden = false;
  showStatus();
}

/**
 * End the fight. When the song ends, slams still open count and a player still standing
 * beats the boss; when the player stops, nothing is decided. A loss ends it at once.
 */
function endFight(reason: "ended" | "stopped"): void {
  if (!fight || !encounter) return;
  const run = fight;
  fight = null;
  const closing = runtime.endRun();
  if (reason === "ended") for (const j of closing) applyFinal(run, j);
  runtime.pause();
  if (reason === "ended") run.combat = finishCombat(run.combat);
  combat = run.combat;
  lastRun = { targets: encounter.targets, inputs: [...run.session.inputs()], startMs: run.startMs, endMs: performance.now(), cal: { ...run.session.calibration } };
  const o = run.combat.outcome;
  $("outcome").textContent = o === "won" ? "The Drum Lich falls." : o === "lost" ? "You shattered." : "Fight stopped.";
  $("outcome").className = `outcome ${o}`;
  renderTally(run);
  renderResults(run);
  // Play the boss's death or the player shattering, then show the end card.
  if (o === "won" || o === "lost") {
    outro = { kind: o, startMs: performance.now() };
    outroTimer = setTimeout(() => ($("end-card").hidden = false), OUTRO_MS + 150);
  } else {
    $("end-card").hidden = false;
  }
  button("start").disabled = false;
  button("stop").hidden = true;
  button("replay").disabled = !lastRun.inputs.length;
}

function applyFinal(run: Fight, j: Judgement): void {
  const row = run.rows.get(j.targetId);
  if (row?.event) return;
  const cue = encounter!.compiled.byId.get(j.targetId);
  const { state, event } = applyJudgement(run.combat, j, cue ? slamDamage(cue) : 0);
  run.combat = state;
  combat = state;
  run.rows.set(j.targetId, { j, event });
}

function renderTally(run: Fight): void {
  const counts: Record<Verdict, number> = { "on-time": 0, early: 0, late: 0, miss: 0 };
  for (const { j } of run.rows.values()) counts[j.verdict]++;
  const dl = $("tally");
  dl.replaceChildren();
  for (const [v, label] of [["on-time", "on time"], ["early", "early"], ["late", "late"], ["miss", "missed"]] as const) {
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = label;
    dd.textContent = String(counts[v]);
    dd.className = v;
    dl.append(dt, dd);
  }
}

function renderResults(run: Fight): void {
  const body = $("results").querySelector("tbody")!;
  body.replaceChildren();
  $("results-empty").hidden = true;
  for (const slam of encounter?.slams ?? []) {
    const row = run.rows.get(slam.id);
    const tr = document.createElement("tr");
    const e = row?.event;
    const effect = !e || (e.bossDamage === 0 && e.playerDamage === 0) ? "" : e.kind === "hit" ? `you −${e.playerDamage}` : `boss −${e.bossDamage}`;
    const cells: [string, string?][] = [
      [slam.id],
      [slamDirection(slam) ?? "any"],
      [fmt(slam.start)],
      [row?.j.verdict ?? "—", row ? `v-${row.j.verdict}` : undefined],
      [row && !Number.isNaN(row.j.errorMs) ? row.j.errorMs.toFixed(1) : "—"],
      [effect],
    ];
    for (const [text, cls] of cells) {
      const td = document.createElement("td");
      td.textContent = text;
      if (cls) td.className = cls;
      tr.append(td);
    }
    body.append(tr);
  }
}

runtime.on("ended", () => (take ? finishTake() : endFight("ended")));
runtime.on("interrupted", (e) => {
  if (e.paused && fight) notice("Paused: the tab was hidden or audio stopped. Press Stop and start again.");
});
$("start").onclick = () => void startFight();
$("again").onclick = () => void startFight();

// ---------- Authoring ----------
// The editor package does the authoring; this screen only plays the song and forwards key presses.
interface Draft {
  track: Track;
  chart: Chart;
  /** The chart before each take, for undo. */
  undo: Chart[];
}
let draft: Draft | null = null;
/** The take being recorded, if any. */
let take: TapRecorder | null = null;
const analysisWorker = () => new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" });

function authorStatus(text: string): void {
  $("author-status").textContent = text;
  const has = !!draft && draft.chart.cues.length > 0;
  button("author-undo").disabled = !draft?.undo.length || !!take;
  button("author-clear").disabled = !has || !!take;
  button("author-export").disabled = !has || !!take;
}

/** The draft for the current song, analysing the song the first time. */
async function ensureDraft(): Promise<Draft | null> {
  const track = custom ?? song;
  if (!track) return null;
  if (draft?.track === track) return draft;
  const result = await analyzeTrack(track, { worker: analysisWorker, onProgress: (p) => authorStatus(`Finding beats and drums… ${Math.round(p.fraction * 100)}%`) });
  draft = { track, chart: newChart(track.recording, result, `Authored on ${track.recording.name}`), undo: [] };
  return draft;
}

async function startTake(): Promise<void> {
  if (fight || take) return;
  stopTapTest();
  if (ctx.state !== "running") await ctx.resume();
  const d = await ensureDraft();
  if (!d) return;
  const compiled = compileFor(FIGHT_PLUGIN, d.chart);
  const clicks = $<HTMLInputElement>("author-clicks").checked ? auditionCues(d.chart.onsets) : [];
  runtime.setBuffer(d.track.buffer);
  runtime.setChart({ ...compiled, cues: [...compiled.cues, ...clicks] }, (c) => {
    if (c.kind === "audition") return (w) => scheduleClick(ctx, w, { frequency: Number(c.data.frequency), gain: 0.3 });
    if (c.kind === "warning") return (w) => scheduleClick(ctx, w, { frequency: 330, gain: 0.25, duration: 0.12 });
    return null;
  });
  recording = d.track.recording;
  encounter = null;
  timeline = new CueTimeline(compiled.cues);
  combat = null;
  take = new TapRecorder();
  showPanel(false);
  $("title-card").hidden = true;
  $("end-card").hidden = true;
  button("start").disabled = true;
  button("author-record").textContent = "Stop take";
  button("stop").textContent = "Stop take";
  button("stop").hidden = false;
  authorStatus("Recording: press a direction on each sound that should attack.");
  await runtime.seek(0);
  await runtime.play();
}

function finishTake(): void {
  if (!take || !draft) return;
  runtime.pause();
  const taps = take.taps();
  take = null;
  button("author-record").textContent = "Record a take";
  button("stop").textContent = "Stop fight";
  button("stop").hidden = true;
  const { chart, ids } = recordTaps(draft.chart, FIGHT_PLUGIN, taps, FIGHT_RECORDING);
  if (ids.length) {
    draft.undo.push(draft.chart);
    draft.chart = chart;
  }
  showDraft(`Take added ${ids.length / 2} attacks.`);
}

function showDraft(prefix: string): void {
  if (!draft) return;
  const slams = draft.chart.cues.filter((c) => c.kind === "slam");
  const onDrums = slams.filter((c) => c.at.type === "onset").length;
  authorStatus(`${prefix} Chart: ${slams.length} attacks, ${onDrums} on drum hits.`);
  if (slams.length) void useChart(draft.chart, "authored chart");
  else void useChart(bundled as Chart, "bundled encounter");
  showPanel(true);
}

$("author-record").onclick = () => void (take ? finishTake() : startTake().catch((err) => authorStatus(`Could not record: ${(err as Error).message}`)));
$("author-undo").onclick = () => {
  if (!draft?.undo.length) return;
  draft.chart = draft.undo.pop()!;
  showDraft("Take undone.");
};
$("author-clear").onclick = () => {
  if (!draft) return;
  draft.undo.push(draft.chart);
  draft.chart = { ...draft.chart, cues: [] };
  showDraft("Cleared.");
};
$("author-export").onclick = () => {
  if (!draft) return;
  const out = exportChart(FIGHT_PLUGIN, draft.chart);
  if (!out.ok) return authorStatus(`Cannot export: ${out.errors.slice(0, 3).join("; ")}`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([out.text], { type: "application/json" }));
  a.download = out.fileName;
  a.click();
  URL.revokeObjectURL(a.href);
  authorStatus(`Exported ${out.fileName}.`);
};
$<HTMLInputElement>("author-audio").onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (!f || fight || take) return;
  try {
    custom = await openTrack(ctx, f.name, await f.arrayBuffer());
    draft = null;
    authorStatus(`${f.name} loaded. Record a take to author on it.`);
  } catch (err) {
    authorStatus(`Could not open ${f.name}: ${(err as Error).message}`);
  }
};

// ---------- Setup drawer ----------
function showPanel(open: boolean): void {
  $("panel").hidden = !open;
  $("panel-toggle").setAttribute("aria-expanded", String(open));
}
$("panel-toggle").onclick = () => showPanel($("panel").hidden);
$("panel-close").onclick = () => showPanel(false);
$("see-results").onclick = () => {
  showPanel(true);
  $("results-section").scrollIntoView({ block: "start" });
};
$("stop").onclick = () => (take ? finishTake() : endFight("stopped"));

// ---------- Replay with a hitch ----------
$("replay").onclick = () => {
  if (!lastRun || !lastRun.inputs.length) return;
  const { targets, inputs, cal } = lastRun;
  // During one run, heard song time is affine in the timestamp: heard = ms / 1000 + k.
  const ks = inputs.map((i) => i.heard - i.timestamp / 1000).sort((a, b) => a - b);
  const k = ks[ks.length >> 1]!;
  const heardAt = (ms: number) => ms / 1000 + k;
  const from = Math.min(lastRun.startMs, ...inputs.map((i) => i.timestamp)) - 100;
  const to = lastRun.endMs + 500;
  const hitch = { atMs: inputs[0]!.timestamp - 30, durationMs: Number($<HTMLInputElement>("hitch-ms").value) };
  const smooth = replayWithFrames(targets, inputs, makeFrames(from, to), heardAt, cal);
  const hitched = replayWithFrames(targets, inputs, makeFrames(from, to, { hitch }), heardAt, cal);
  const frameTime = judgeAtFrameTime(targets, inputs, makeFrames(from, to, { hitch }), heardAt, cal);
  const same = (a: Judgement, b: Judgement | undefined) => !!b && a.verdict === b.verdict && (a.errorMs === b.errorMs || (Number.isNaN(a.errorMs) && Number.isNaN(b.errorMs)));
  const identical = smooth.filter((j) => same(j, hitched.find((x) => x.targetId === j.targetId))).length;
  const changed = smooth.filter((j) => frameTime.find((x) => x.targetId === j.targetId)?.verdict !== j.verdict).length;
  $("replay-summary").innerHTML =
    `Same ${inputs.length} timestamped presses with a ${hitch.durationMs} ms hitch just before the first press.<br>` +
    `Judged from event timestamps: <b>${identical}/${smooth.length} identical</b>. ` +
    `Judged from frame time instead: <b>${changed} verdict${changed === 1 ? "" : "s"} changed</b>.`;
};

// ---------- Calibration ----------
const inOff = $<HTMLInputElement>("in-off");
const visOff = $<HTMLInputElement>("vis-off");
function showProfile(): void {
  inOff.value = String(profile.inputOffsetMs);
  visOff.value = String(profile.visualOffsetMs);
  $("in-off-v").textContent = `${profile.inputOffsetMs} ms`;
  $("vis-off-v").textContent = `${profile.visualOffsetMs} ms`;
  $<HTMLInputElement>("setup").value = profile.setupId;
  $("cal-status").textContent = profile.updatedAt.startsWith("1970") ? "Not saved yet." : `Saved ${new Date(profile.updatedAt).toLocaleString()}`;
  showStatus();
}
function setOffsets(next: Partial<CalibrationProfile>): void {
  profile = { ...profile, ...next };
  showProfile();
}
inOff.oninput = () => setOffsets({ inputOffsetMs: Number(inOff.value) });
visOff.oninput = () => setOffsets({ visualOffsetMs: Number(visOff.value) });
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

// The tap test runs on its own transport with no music, so it never moves the song.
const calTransport = new Transport(ctx);
const calSounds = new SoundScheduler(calTransport.clock);
let tapTest: TapTest | null = null;
let tapTimer: ReturnType<typeof setTimeout> | null = null;

async function startTapTest(): Promise<void> {
  if (fight) return;
  stopTapTest();
  const clicks = clickTrack(100, 16, 1);
  calSounds.setSounds(clicks.map((t) => ({ time: t, play: (w) => scheduleClick(ctx, w, { frequency: 1200, gain: 0.6 }) })));
  calTransport.clock.stop(0);
  await calTransport.play(0);
  calSounds.resync(0);
  calSounds.start();
  tapTest = new TapTest(calTransport.clock, clicks, 100, "audio");
  $("tap-result").textContent = "Tap Space on each click…";
  tapTimer = setTimeout(finishTapTest, (clicks[clicks.length - 1]! + 0.8) * 1000);
  button("tap-stop").disabled = false;
}

function finishTapTest(): void {
  if (!tapTest) return;
  const a = tapTest.analyze();
  profile = { ...profile, lastTapTest: tapTest.record() };
  tapTest = null;
  stopTapTest();
  $("tap-result").textContent = `${a.used} taps used · median ${a.medianMs.toFixed(1)} ms · spread ${a.stdMs.toFixed(1)} ms · ${a.quality} `;
  if (a.used < 4) return;
  const apply = document.createElement("button");
  const value = Math.max(-200, Math.min(200, a.suggestedInputOffsetMs));
  apply.textContent = `Use ${value} ms as input offset`;
  apply.onclick = () => setOffsets({ inputOffsetMs: value });
  $("tap-result").append(apply);
}

function stopTapTest(): void {
  if (tapTimer) clearTimeout(tapTimer);
  tapTimer = null;
  calSounds.stop();
  calTransport.pause();
  if (tapTest) {
    tapTest = null;
    $("tap-result").textContent = "Tap test cancelled.";
  }
  button("tap-stop").disabled = true;
}
$("tap-start").onclick = () => void startTapTest();
$("tap-stop").onclick = () => (tapTest ? finishTapTest() : stopTapTest());

function showStatus(): void {
  const locked = runtime.running ? " (locked for this fight)" : "";
  $("status").textContent = `setup "${profile.setupId}" · input ${profile.inputOffsetMs} ms · visual ${profile.visualOffsetMs} ms${locked}`;
}

// ---------- Input ----------
// Space taps the calibration clicks. Arrow keys and WASD parry, each in its own direction.
window.addEventListener("keydown", (e) => {
  const dir = Object.hasOwn(DIRECTION_KEYS, e.code) ? DIRECTION_KEYS[e.code]! : null;
  const el = e.target as HTMLElement;
  if (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range") return;
  if (e.code === "Space" && tapTest) {
    e.preventDefault();
    if (!e.repeat) tapTest.tap(e.timeStamp);
    return;
  }
  if (dir && take) {
    e.preventDefault();
    // Recorded from the event's own timestamp, like a judged press.
    if (!e.repeat) take.press(dir, inputSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration));
    pressAt = visualSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration);
    pressDir = dir;
    return;
  }
  if (!dir || !fight) return;
  e.preventDefault();
  if (e.repeat) return;
  // Judged from the event's own timestamp, whenever this handler happens to run.
  const input = runtime.press(e.code, e.timeStamp);
  if (input) pressAt = visualSongTime(input.heard, runtime.calibration);
  pressDir = dir;
});

window.addEventListener("keyup", (e) => {
  const dir = Object.hasOwn(DIRECTION_KEYS, e.code) ? DIRECTION_KEYS[e.code]! : null;
  if (dir && take) take.release(dir, inputSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration));
});

// ---------- Frame loop ----------
function frame(): void {
  if (!runtime.running) runtime.calibration = profile;
  const f = runtime.frame();
  calTransport.clock.mapper.sample();
  if (fight && f.judgement) {
    const latest = [...f.judgement.added, ...f.judgement.revised].pop();
    if (latest) feedback = { text: feedbackText(latest), verdict: latest.verdict, at: f.visual };
    for (const j of [...f.judgement.added, ...f.judgement.revised]) verdicts.set(j.targetId, j.verdict);
    for (const j of f.judgement.final) applyFinal(fight, j);
    if (f.judgement.final.length) renderResults(fight);
    if (fight.combat.outcome === "lost") endFight("ended");
  }
  drawArena($<HTMLCanvasElement>("arena"), {
    t: f.visual,
    timeline,
    grid: encounter?.compiled.grid ?? null,
    combat,
    verdicts,
    feedback,
    pressAt,
    pressDir,
    reducedMotion: reducedMotion.matches,
    outro: outro ? { kind: outro.kind, progress: outroProgress(outro.startMs, performance.now()) } : null,
  });
  requestAnimationFrame(frame);
}

showProfile();
void loadTrack().catch((err) => ($("status").textContent = `Could not prepare the track: ${(err as Error).message}`));
requestAnimationFrame(frame);
