// The Drum Star's screens. Every rule and timing decision lives in the skeleton:
// the engine (Calibrator, PlaySession, compareHitch), the editor (AuthoringSession)
// and the fight's game settings (src/game.ts). This file only draws and forwards input.
import { Calibrator, compareHitch, CueTimeline, inputSongTime, InterruptionWatcher, matchRecording, PlaySession, RhythmRuntime, scheduleClick, visualSongTime, type Chart, type Judgement, type Verdict } from "@skeleton-crew/engine";
import { AuthoringSession, fetchTrack, importChart, openTrack, trackFor, type Track } from "@skeleton-crew/editor";
import type { Score, ScoreEvent, Song } from "@skeleton-crew/game";
import { AUTHOR_SONGS, BOSSES, bossById, defaultAuthorSong, type AuthorSong, type BossDef, type SongInfo } from "./bosses.ts";
import { FIGHT, type Direction } from "./game.ts";
import { drawArena } from "./render.ts";
import { authorControls, cardClick, MENU_CARDS, menuStep, nextScreen, PANELS, panelAllowed, setupAllowed, type Action, type Panel, type Screen } from "./screens.ts";
import { countdownTimes, damageTaken, earliestSlam, fightGrade, OUTRO_MS, outroProgress, slamDirection, STRIKE, type Hit } from "./visuals.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const fmt = (t: number, d = 3) => (Number.isFinite(t) ? t.toFixed(d) : "—");

const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx, { judgement: { keyLanes: FIGHT.keyLanes }, interruptions: new InterruptionWatcher({ document, ctx }), pauseOnInterrupt: true });
const play = new PlaySession(runtime, FIGHT.keyLanes);
const calibrator = new Calibrator({ ctx, onTapDone: showTapResult });
const author = new AuthoringSession(FIGHT.plugin, FIGHT.recording, { worker: () => new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" }) });

let song: Track | null = null;
let boss: BossDef = BOSSES[0]!;
let screen: Screen = "menu";
/** The selected menu card: a boss id, or "author". */
let menuSel: string = boss.id;
/** Each bundled song's track, keyed by its file, shared by the fights and the author screen. */
const tracks = new Map<string, Promise<Track>>();
let custom: Track | null = null;
/** The song chosen on the author screen, and its track once loaded. */
let authorSong: AuthorSong["id"] = defaultAuthorSong(boss.id);
let authorTrack: Track | null = null;
let current: Song | null = null;
/** The chart behind `current` and where it came from ("bundled encounter", "authored chart" or a file name). */
let using: { chart: Chart; source: string } | null = null;
/** True while the author screen waits on an analysis, a take's start or an upload's decode. */
let pending = false;
/** Counts uploads, so only the latest one commits, and the user's song picks, so an upload does not override one. */
let uploadGen = 0;
let songPicks = 0;
let timeline: CueTimeline | null = null;
let score: Score | null = null;
const rows = new Map<string, { j: Judgement; event?: ScoreEvent }>();
const verdicts = new Map<string, Verdict>();
let feedback: { text: string; verdict: Verdict; at: number } | null = null;
let pressAt = -Infinity;
let pressDir: Direction | null = null;
let outro: { kind: "won" | "lost"; startMs: number } | null = null;
let outroTimer: ReturnType<typeof setTimeout> | null = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
// HUD events, each stamped in visual song time (the same time base as `feedback.at`).
let hits: Hit[] = [];
let playerHits: { at: number; hp: number }[] = [];
let comboAt = -Infinity;
/** Visual song time of the latest frame, to stamp judgements scored outside the frame loop. */
let lastVisual = 0;
/** Length of the song in use, seconds, for the progress line. */
let songEnd = 0;
let span: { start: number; end: number } | null = null;
/** Visual song time of the fight's first warning: the countdown's FIGHT. */
let go: number | null = null;
let starting = false;
/** The beat grid of the take being recorded, for its 3-2-1-START countdown. */
let takeGrid: Song["compiled"]["grid"] | null = null;

/** "ON TIME +3 ms", "EARLY −62 ms", "LATE +80 ms" or "MISS". */
function feedbackText(j: Judgement): string {
  if (j.verdict === "miss") return "MISS";
  const ms = Math.round(j.errorMs);
  return `${j.verdict === "on-time" ? "ON TIME" : j.verdict.toUpperCase()} ${ms < 0 ? `−${-ms}` : `+${ms}`} ms`;
}

function notice(text: string | null): void {
  $("notice").hidden = text === null;
  $("notice").textContent = text ?? "";
}

// ---------- Screens and bosses ----------
/** Move between screens. Only the menu offers its panels; the end card itself appears after the outro. */
function navigate(action: Action): void {
  screen = nextScreen(screen, action);
  $("menu-card").hidden = screen !== "menu";
  $("title-card").hidden = screen !== "title";
  $("author-card").hidden = screen !== "author";
  if (screen !== "end") $("end-card").hidden = true;
  for (const p of PANELS) $(`toggle-${p}`).hidden = !panelAllowed(screen, p);
  if (!setupAllowed(screen)) showPanel(null);
  if (screen === "menu" || screen === "title" || screen === "author") {
    // Back from a fight: the arena idles with the boss whole and the player at full health.
    if (outroTimer) clearTimeout(outroTimer);
    outro = null;
    hits = [];
    playerHits = [];
    if (current) score = FIGHT.newScore(current.notes.map(FIGHT.damage));
  }
  if (screen === "menu") cardOf(menuSel).querySelector<HTMLElement>(".pick")!.focus({ preventScroll: true });
}

const cardOf = (id: string) => document.querySelector<HTMLElement>(`.boss[data-id="${id}"]`)!;
const link = (href: string, text: string) => Object.assign(document.createElement("a"), { href, textContent: text });

/** The licensor's credit with the licence linked, then where the file came from and how it was changed. */
function credit(s: SongInfo): (Node | string)[] {
  const key = s.credit.includes(s.licence.url) ? s.licence.url : s.licence.name;
  const [before = "", after = ""] = s.credit.split(key);
  return [before, link(s.licence.url, key), `${after} · `, link(s.source, `from ${new URL(s.source).hostname.replace(/^www\./, "")}`), s.changes ? ` · ${s.changes}.` : ""];
}

/** A bundled song's track, fetched once; a failed fetch is forgotten so the next use retries. */
function loadSong(s: SongInfo): Promise<Track> {
  let track = tracks.get(s.file);
  if (!track) {
    const t = fetchTrack(ctx, new URL(s.file, document.baseURI), s.file.split("/").at(-1)!);
    tracks.set(s.file, (track = t));
    t.catch(() => tracks.get(s.file) === t && tracks.delete(s.file));
  }
  return track;
}

/** Select a boss: the page takes its colours, and its song and bundled chart load for Setup and the fight. */
function selectBoss(b: BossDef): void {
  // The panels work on the selected boss, so the choice is locked while one is open.
  if ((b === boss && tracks.has(b.song.file)) || openPanel !== null) return;
  boss = b;
  document.documentElement.dataset.boss = b.id;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="author-boss"]')) r.checked = r.value === b.id;
  $("title").textContent = b.name;
  $("lede").textContent = `Survive to the end of the song. Each parry reflects its slam onto the ${b.name.split(" ").at(-1)!.toLowerCase()}, and the damage you reflect is your score.`;
  $("artist").textContent = b.song.artist;
  $("jacket").innerHTML = cardOf(b.id).querySelector("svg")!.innerHTML;
  $("title-credit").replaceChildren(...credit(b.song));
  song = current = timeline = score = using = null;
  $("song-title").textContent = b.song.title;
  $("slam-count").textContent = "—";
  $("chart-info").textContent = "";
  button("start").disabled = true;
  $("status").textContent = "Loading the song…";
  refreshAuthor();
  loadSong(b.song)
    .then((t) => {
      if (boss !== b) return;
      song = t;
      // A draft already in use past the menu and title (on the author screen or in its fight) stays in use.
      if (using?.source !== "authored chart" || screen === "menu" || screen === "title") useChart(b.chart, "bundled encounter");
      showStatus();
      refreshAuthor();
    })
    .catch((err) => {
      if (boss === b) $("status").textContent = `Could not prepare the track: ${(err as Error).message}`;
    });
}

/** Select a menu card; a boss card also selects its boss. */
function selectCard(id: string): void {
  menuSel = id;
  for (const c of MENU_CARDS) cardOf(c).toggleAttribute("data-on", c === id);
  const b = bossById(id);
  if (b) selectBoss(b);
}

/** Enter the selected menu card: a boss opens its title card, the author card its screen. */
function enter(id: string): void {
  if (screen !== "menu" || play.active || author.recording) return;
  if (id === "author") return enterAuthor();
  const b = bossById(id)!;
  selectBoss(b);
  // A boss card fights its bundled encounter: only "Fight this chart" fights the draft.
  if (!using || using.source === "authored chart") {
    if (song) useChart(b.chart, "bundled encounter");
    else {
      current = timeline = score = using = null;
      button("start").disabled = true;
    }
  }
  navigate("choose");
  button("start").focus({ preventScroll: true });
}

for (const id of MENU_CARDS) {
  const card = cardOf(id);
  const pick = card.querySelector<HTMLElement>(".pick")!;
  // Keyboard focus (Tab, arrows) selects; a mouse press focuses too, but leaves selecting to the click.
  pick.onfocus = () => pick.matches(":focus-visible") && screen === "menu" && !play.active && !author.recording && selectCard(id);
  // Anywhere on the card: the first click selects it, a click on the selected card enters it. Links keep their own click.
  card.onclick = (e) => {
    if ((e.target as HTMLElement).closest("a") || screen !== "menu" || play.active || author.recording) return;
    if (cardClick(menuSel, id) === "enter") return enter(id);
    selectCard(id);
    pick.focus({ preventScroll: true });
  };
}
for (const b of BOSSES) {
  const card = cardOf(b.id);
  const n = FIGHT.load(b.chart).notes.length;
  const beats = b.chart.beats;
  const bpm = Math.round((60 * (beats.length - 1)) / (beats.at(-1)!.time - beats[0]!.time));
  const field = (f: string) => card.querySelector<HTMLElement>(`[data-f="${f}"]`)!;
  field("name").textContent = b.name;
  field("song").textContent = b.song.title;
  field("artist").textContent = b.song.artist;
  field("meta").textContent = `${n} slams · ${bpm} BPM · ${bpm >= 140 ? "fast" : "steady"}`;
  field("credit").replaceChildren(...credit(b.song));
}
$("music-credits").replaceChildren(...BOSSES.flatMap((b, i) => [i ? document.createElement("br") : "", "Music: ", ...credit(b.song)]));
// The author screen stays put while it waits, so a take cannot start behind the menu.
for (const el of document.querySelectorAll<HTMLElement>(".to-menu")) el.onclick = () => (screen === "author" && pending ? undefined : navigate("back"));

// ---------- Chart ----------
function useChart(chart: Chart, source: string): void {
  const next = FIGHT.load(chart);
  if (!next.ok || !next.notes.length) return notice(`Cannot fight this chart (${source}): ${next.errors.slice(0, 3).join("; ") || "it has no judged slams"}`);
  // A draft may be on another boss's song or an upload: its own recording picks the audio.
  const track = chart === boss.chart && song ? song : trackFor(chart, [author.track, custom], song);
  if (track) runtime.setBuffer(track.buffer);
  songEnd = track?.buffer.duration ?? chart.recording.duration ?? 0;
  const match = track ? matchRecording(chart.recording, track.recording) : null;
  notice(match && !match.ok ? `${match.reason}. The slams may not line up with the music.` : null);
  current = next;
  using = { chart, source };
  timeline = new CueTimeline(next.compiled.cues);
  runtime.setChart(next.compiled, (c) => (c.kind === "warning" ? (w) => scheduleClick(ctx, w, { frequency: 330, gain: 0.25, duration: 0.12 }) : null));
  score = FIGHT.newScore(next.notes.map(FIGHT.damage));
  $("slam-count").textContent = String(next.notes.length);
  $("song-title").textContent = chart.title ?? chart.recording.name;
  $("chart-info").textContent = `${source} · ${chart.title ?? chart.recording.name} · ${next.notes.length} slams · first slam at ${fmt(next.notes[0]!.start)} s in the recording`;
  button("start").disabled = false;
  button("chart-default").disabled = source === "bundled encounter";
}

$<HTMLInputElement>("chart-file").onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  const b = boss;
  const s = song;
  if (!f || play.active || !s) return;
  try {
    const text = await f.text();
    // A boss change during the read would put this chart on the wrong boss.
    if (boss !== b || song !== s) return;
    useChart(importChart(text, s.recording).chart, f.name);
  } catch (err) {
    notice(`Could not read ${f.name}: ${(err as Error).message}`);
  }
};
$("chart-default").onclick = () => void (!play.active && useChart(boss.chart, "bundled encounter"));

// ---------- Fight ----------
async function startFight(): Promise<void> {
  if (!current || play.active || author.recording || starting || nextScreen(screen, "start") !== "fight") return;
  starting = true;
  try {
    await beginFight(current);
  } finally {
    starting = false;
  }
}

async function beginFight(current: Song): Promise<void> {
  calibrator.cancelTapTest();
  if (ctx.state !== "running") await ctx.resume();
  const firstWarning = Math.min(...current.compiled.cues.map((c) => c.start));
  // Start early enough for the 3-2-1 countdown on the beats before the first warning. A start
  // before 0 s is silence on the audio timeline, so the count still runs on the audio clock.
  const three = countdownTimes(current.compiled.grid ?? null, firstWarning)[0]!;
  const from = Math.min(Math.max(0, firstWarning - 2), three - 0.4);
  score = FIGHT.newScore(current.notes.map(FIGHT.damage));
  rows.clear();
  verdicts.clear();
  feedback = null;
  hits = [];
  playerHits = [];
  comboAt = -Infinity;
  pressAt = -Infinity;
  pressDir = null;
  span = { start: from, end: songEnd };
  go = firstWarning;
  outro = null;
  if (outroTimer) clearTimeout(outroTimer);
  cancelAnimationFrame(countUp);
  $("results").querySelector("tbody")!.replaceChildren();
  $("results-empty").hidden = false;
  $("outcome").textContent = "";
  $("end-announce").textContent = "";
  navigate("start");
  await play.start(current.targets, { from, calibration: calibrator.calibration });
  button("start").disabled = true;
  button("stop").hidden = false;
  showStatus();
}

function scoreJudgement(j: Judgement): void {
  const note = current!.compiled.byId.get(j.targetId);
  const before = score!;
  const { score: next, event } = FIGHT.apply(before, j, note ? FIGHT.damage(note) : 0);
  score = next;
  // The boss's counter pops as the parry bolt lands (most of the way through the strike),
  // or now if this judgement arrived later than that.
  if (event.foeDamage > 0) hits.push({ at: Math.max(lastVisual, (note?.start ?? lastVisual) + STRIKE * 0.7), amount: event.foeDamage });
  if (event.playerDamage > 0 && next.player) playerHits.push({ at: Math.max(lastVisual, note?.start ?? lastVisual), hp: next.player.hp });
  if (next.combo > before.combo) comboAt = lastVisual;
  rows.set(j.targetId, { j, event });
}

/** The song ended (or the player fell): a player still standing beats the boss. Stopped: nothing is decided. */
function endFight(reason: "ended" | "stopped"): void {
  if (!play.active || !score) return;
  if (reason === "ended") {
    for (const j of play.finish()) scoreJudgement(j);
    score = FIGHT.finish(score);
  } else play.stop();
  // Song time freezes now: a shield raised by the last press would stay up behind the end scene.
  pressAt = -Infinity;
  pressDir = null;
  navigate("finish");
  const o = score.outcome;
  const end = $("end-card");
  end.dataset.outcome = o;
  $("banner").textContent = o === "won" ? "Victory" : o === "lost" ? "Defeated" : "Fight stopped";
  $("outcome").textContent = o === "won" ? `You survived the song. ${boss.name} falls.` : o === "lost" ? "You shattered before the song ended." : "Nothing was decided. Start again when you are ready.";
  renderGrade(fightGrade(score));
  renderTally();
  renderResults();
  if (o === "won" || o === "lost") {
    outro = { kind: o, startMs: performance.now() };
    outroTimer = setTimeout(showEnd, OUTRO_MS + 150);
  } else showEnd();
  button("start").disabled = false;
  button("stop").hidden = true;
  button("replay").disabled = !play.lastRun?.inputs.length;
}

/** The letter, with any + or − set as a smaller superscript. Absent on a loss or a stop. */
function renderGrade(grade: string | null): void {
  const el = $("grade");
  el.hidden = grade === null;
  if (!grade) return el.replaceChildren();
  const mod = grade.slice(1);
  // Screen readers get "Grade A minus"; the visible letter and superscript stay as drawn.
  const prefix = document.createElement("span");
  prefix.className = "sr-only";
  prefix.textContent = "Grade ";
  const sup = document.createElement("sup");
  sup.textContent = mod === "-" ? "−" : mod;
  sup.setAttribute("aria-hidden", "true");
  const spoken = document.createElement("span");
  spoken.className = "sr-only";
  spoken.textContent = mod === "-" ? " minus" : " plus";
  el.replaceChildren(prefix, grade[0]!, ...(mod ? [sup, spoken] : []));
}

function renderTally(): void {
  const counts: Record<Verdict, number> = { "on-time": 0, early: 0, late: 0, miss: 0 };
  for (const { j } of rows.values()) counts[j.verdict]++;
  const stats: [label: string, value: number, cls: string][] = [
    ["parries", counts["on-time"], "parry"],
    ["glances", counts.early + counts.late, ""],
    ["hits taken", counts.miss, "taken"],
    ["max combo", score?.maxCombo ?? 0, ""],
  ];
  $("tally").replaceChildren(
    ...stats.map(([label, value, cls]) => {
      const group = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = String(value);
      if (cls) dd.className = cls;
      group.append(dt, dd);
      return group;
    }),
  );
}

let countUp = 0;
/** Show the end scene; the damage dealt counts up from 0 (results screen only, so wall-clock animation is fine). */
function showEnd(): void {
  if (screen !== "end") return;
  const end = $("end-card");
  end.hidden = false;
  const dealt = Math.round(score ? damageTaken(score) : 0);
  const max = Math.round(score?.foe?.max ?? 0);
  $("dealt-max").textContent = String(max);
  $("dealt-share").textContent = `${max ? Math.round((dealt / max) * 100) : 0}% of all slam damage reflected${score?.outcome === "won" ? " · sets your grade" : ""}`;
  announceEnd(dealt, max);
  cancelAnimationFrame(countUp);
  const set = (n: number) => ($("dealt").textContent = String(n));
  if (reducedMotion.matches) set(dealt);
  else {
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      set(Math.round(dealt * (1 - (1 - k) ** 3)));
      if (k < 1) countUp = requestAnimationFrame(step);
    };
    set(0);
    countUp = requestAnimationFrame(step);
  }
  button("again").focus({ preventScroll: true });
}

/** One sentence for screen readers when the end scene shows, with the final damage (the visible number counts up). */
function announceEnd(dealt: number, max: number): void {
  const o = score?.outcome;
  const grade = score ? fightGrade(score) : null;
  const spokenGrade = grade ? ` Grade ${grade[0]}${grade[1] === "-" ? " minus" : grade[1] === "+" ? " plus" : ""}.` : "";
  const word = o === "won" ? "Victory." : o === "lost" ? "Defeated." : "Fight stopped.";
  $("end-announce").textContent = `${word}${spokenGrade} ${dealt} of ${max} damage reflected.`;
}

function renderResults(): void {
  $("results-empty").hidden = true;
  $("results").querySelector("tbody")!.replaceChildren(
    ...(current?.notes ?? []).map((slam) => {
      const row = rows.get(slam.id);
      const e = row?.event;
      const effect = !e || (e.foeDamage === 0 && e.playerDamage === 0) ? "" : e.playerDamage ? `you −${e.playerDamage}` : `boss −${e.foeDamage}`;
      const tr = document.createElement("tr");
      const cells: [string, string?][] = [[slam.id], [slamDirection(slam) ?? "any"], [fmt(slam.start)], [row?.j.verdict ?? "—", row ? `v-${row.j.verdict}` : undefined], [row && !Number.isNaN(row.j.errorMs) ? row.j.errorMs.toFixed(1) : "—"], [effect]];
      for (const [text, cls] of cells) {
        const td = document.createElement("td");
        td.textContent = text;
        if (cls) td.className = cls;
        tr.append(td);
      }
      return tr;
    }),
  );
}

runtime.on("ended", () => (author.recording ? finishTake() : endFight("ended")));
runtime.on("interrupted", (e) => e.paused && play.active && notice("Paused: the tab was hidden or audio stopped. Press Stop and start again."));
$("start").onclick = () => void startFight();
$("again").onclick = () => void startFight();
$("stop").onclick = () => (author.recording ? finishTake() : endFight("stopped"));

// ---------- Lag test: replay the last fight with a simulated freeze ----------
$("replay").onclick = () => {
  const ms = Number($<HTMLInputElement>("hitch-ms").value);
  const r = play.lastRun && compareHitch(play.lastRun, ms);
  if (!r) return;
  $("replay-summary").innerHTML =
    `Results with a ${ms} ms freeze: <b>${r.identical} of ${r.total} the same</b>. ` +
    `If the game judged by screen updates instead, <b>${r.changed} ${r.changed === 1 ? "result" : "results"} would have changed</b>.`;
};

// ---------- Authoring ----------
/** The draft belongs to the track it was recorded on: a draft on another song is not offered here. */
const draftHere = () => !!author.track && author.track === authorTrack;
const draftSlams = () => (draftHere() && author.chart?.cues.filter((c) => c.kind === "slam").length) || 0;

/** Enable the author screen's buttons for the current song, draft and boss track. */
function refreshAuthor(): void {
  const on = authorControls({ pending, recording: author.recording, draftHere: draftHere(), cues: (draftHere() && author.chart?.cues.length) || 0, slams: draftSlams(), canUndo: author.canUndo, hasTrack: !!authorTrack });
  button("author-record").disabled = !on.record;
  button("author-undo").disabled = !on.undo;
  button("author-clear").disabled = !on.clear;
  button("author-export").disabled = !on.export;
  // The draft fights on its own track, so the boss's song need not have loaded.
  button("author-fight").disabled = !on.fight;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="author-boss"], input[name="author-song"]')) r.disabled = !on.choices;
  $<HTMLInputElement>("author-audio").disabled = !on.upload;
  $<HTMLInputElement>("author-clicks").disabled = !on.clicks;
}

function authorStatus(text: string): void {
  $("author-status").textContent = text;
  refreshAuthor();
}

/** Choose the song to author on. Its track loads in the background; Record waits for it. */
function selectSong(id: AuthorSong["id"]): void {
  authorSong = id;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="author-song"]')) r.checked = r.value === id;
  const entry = AUTHOR_SONGS.find((s) => s.id === id);
  authorTrack = id === "custom" ? custom : null;
  const away = !!author.chart?.cues.length && !draftHere() ? " Your draft is on another song: switch back to keep editing it." : "";
  if (!entry || !("song" in entry)) return authorStatus(custom ? `${custom.recording.name} loaded.${away}` : `Choose an audio file to author on.${away}`);
  authorStatus(`Loading the song…${away}`);
  loadSong(entry.song)
    .then((t) => {
      if (authorSong !== id) return;
      authorTrack = t;
      if (draftHere()) showDraft("");
      else authorStatus(away.trim());
    })
    .catch((err) => authorSong === id && authorStatus(`Could not load the song: ${(err as Error).message}`));
}

/** Open the author screen on the selected boss. A draft keeps its song; without one, the boss's own song. */
function enterAuthor(): void {
  navigate("author");
  if (!author.chart?.cues.length) selectSong(defaultAuthorSong(boss.id));
  else selectSong(authorSong);
  document.querySelector<HTMLInputElement>('input[name="author-boss"]:checked')?.focus({ preventScroll: true });
}

for (const b of BOSSES) {
  const label = Object.assign(document.createElement("label"), { className: "choice" });
  const radio = Object.assign(document.createElement("input"), { type: "radio", name: "author-boss", value: b.id, checked: b === boss });
  radio.onchange = () => radio.checked && selectBoss(b);
  label.append(radio, ` ${b.name}`);
  $("author-bosses").append(label);
}
for (const entry of AUTHOR_SONGS) {
  if (!("song" in entry)) continue;
  const label = Object.assign(document.createElement("label"), { className: "choice" });
  const radio = Object.assign(document.createElement("input"), { type: "radio", name: "author-song", value: entry.id });
  label.append(radio, ` ${entry.song.title} `, Object.assign(document.createElement("span"), { className: "by", textContent: entry.song.artist }));
  $("author-songs").querySelector('input[value="custom"]')!.closest("label")!.before(label);
}
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="author-song"]')) r.onchange = () => r.checked && (songPicks++, selectSong(r.value as AuthorSong["id"]));

/** Start a take on the author screen's song, locking the screen until it is recording or has failed. */
async function startTake(): Promise<void> {
  const track = authorTrack;
  if (!track || pending || play.active || author.recording || nextScreen(screen, "record") !== "take") return;
  pending = true;
  refreshAuthor();
  try {
    await beginTake(track);
  } finally {
    pending = false;
    refreshAuthor();
  }
}

async function beginTake(track: Track): Promise<void> {
  calibrator.cancelTapTest();
  if (ctx.state !== "running") await ctx.resume();
  await author.open(track, (p) => authorStatus(`Finding beats and drums… ${Math.round(p.fraction * 100)}%`));
  // The analysis can take seconds: start nothing if the song or screen changed meanwhile.
  if (authorTrack !== track || play.active || author.recording || nextScreen(screen, "record") !== "take") return authorStatus("");
  runtime.calibration = calibrator.calibration;
  const draft = FIGHT.load(author.chart!).compiled;
  // START lands on the first moment a slam's windup still fits inside the song. Presses before
  // it are ignored. The take starts at 0 s, or earlier (silence) when the 3-2-1 needs the room.
  const earliest = earliestSlam(draft.grid ?? null, FIGHT.settings.windupBeats ?? 0);
  const from = Math.min(0, countdownTimes(draft.grid ?? null, earliest)[0]! - 0.4);
  await author.startTake(runtime, {
    clicks: $<HTMLInputElement>("author-clicks").checked ? "onsets" : "none",
    sound: (c) => (c.kind === "warning" ? (w) => scheduleClick(ctx, w, { frequency: 330, gain: 0.25, duration: 0.12 }) : null),
    from,
    earliest,
  });
  // The screen is locked while this waits; should it still have changed, record nothing behind it.
  if (screen !== "author") {
    author.finishTake();
    current = timeline = score = using = null;
    button("start").disabled = true;
    return;
  }
  timeline = new CueTimeline(draft.cues);
  takeGrid = draft.grid ?? null;
  go = earliest;
  pressAt = -Infinity;
  pressDir = null;
  current = null;
  navigate("record");
  button("start").disabled = true;
  button("author-record").textContent = button("stop").textContent = "Stop take";
  button("stop").hidden = false;
  authorStatus("Recording: after 3, 2, 1, START, press a direction on each sound that should attack.");
}

function finishTake(): void {
  const ids = author.finishTake();
  button("author-record").textContent = "Record a take";
  button("stop").textContent = "Stop fight";
  button("stop").hidden = true;
  takeGrid = null;
  go = null;
  pressAt = -Infinity;
  pressDir = null;
  // Back to the author screen; Fight this chart fights the draft just recorded.
  navigate("finish");
  showDraft(`Take added ${ids.filter((id) => id.startsWith("slam")).length} attacks.`);
  button("author-record").focus({ preventScroll: true });
}

function showDraft(prefix: string): void {
  const slams = (draftHere() && author.chart?.cues.filter((c) => c.kind === "slam")) || [];
  authorStatus(`${prefix} Chart: ${slams.length} attacks, ${slams.filter((c) => c.at.type === "onset").length} on drum hits.`.trim());
  useChart(slams.length ? author.chart! : boss.chart, slams.length ? "authored chart" : "bundled encounter");
}

// A boss change on this screen loads that boss's bundled chart, so the draft goes back in first.
$("author-fight").onclick = () => {
  if (!draftSlams() || pending || author.recording) return;
  useChart(author.chart!, "authored chart");
  if (using?.chart === author.chart) void startFight();
};

$("author-record").onclick = () => void (author.recording ? finishTake() : startTake().catch((err) => authorStatus(`Could not record: ${(err as Error).message}`)));
$("author-undo").onclick = () => !pending && draftHere() && author.undo() && showDraft("Take undone.");
$("author-clear").onclick = () => !pending && draftHere() && (author.clear(), showDraft("Cleared."));
$("author-export").onclick = () => {
  const out = draftHere() ? author.export() : null;
  if (!out) return;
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
  if (!f || pending || play.active || author.recording) return;
  const gen = ++uploadGen;
  const picks = songPicks;
  pending = true;
  authorStatus(`Opening ${f.name}…`);
  try {
    const t = await openTrack(ctx, f.name, await f.arrayBuffer());
    if (gen !== uploadGen) return;
    custom = t;
    // Switch to the upload unless the user picked another song meanwhile.
    if (songPicks === picks || authorSong === "custom") {
      selectSong("custom");
      authorStatus(`${f.name} loaded. Record a take to author on it.`);
    } else authorStatus(`${f.name} loaded. Choose Upload your own to author on it.`);
  } catch (err) {
    if (gen === uploadGen) authorStatus(`Could not open ${f.name}: ${(err as Error).message}`);
  } finally {
    if (gen === uploadGen) {
      pending = false;
      refreshAuthor();
    }
  }
};

// ---------- Menu panels ----------
let openPanel: Panel | null = null;
/** Open one menu panel, closing any other, or close them all with null. */
function showPanel(panel: Panel | null): void {
  if (panel && !panelAllowed(screen, panel)) return;
  const was = openPanel;
  openPanel = panel;
  for (const p of PANELS) {
    $(`panel-${p}`).hidden = p !== panel;
    $(`toggle-${p}`).setAttribute("aria-expanded", String(p === panel));
  }
  // While a panel is open the boss cards behind it take no focus or clicks; focus moves into the panel and back.
  $("menu-card").inert = panel !== null;
  if (panel && panel !== was) button(`close-${panel}`).focus({ preventScroll: true });
  if (!panel && was && screen === "menu") button(`toggle-${was}`).focus({ preventScroll: true });
}
for (const p of PANELS) {
  $(`toggle-${p}`).onclick = () => showPanel(openPanel === p ? null : p);
  $(`close-${p}`).onclick = () => showPanel(null);
}

// A press outside the open panel closes it, like Escape. The panel toggles open and close it themselves.
// The click that follows that press is swallowed, so it does not also pick a boss or start a fight.
let swallowClick = false;
document.addEventListener("pointerdown", (e) => {
  swallowClick = false;
  const target = e.target as Element;
  if (!openPanel || target.closest(".panel, .panel-toggle")) return;
  showPanel(null);
  swallowClick = true;
}, true);
document.addEventListener("click", (e) => {
  // detail is 0 for clicks made with the keyboard, which no pointer press closed anything for.
  if (!swallowClick || e.detail === 0) return;
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

// ---------- Calibration ----------
function showProfile(): void {
  const p = calibrator.profile;
  $<HTMLInputElement>("in-off").value = String(p.inputOffsetMs);
  $<HTMLInputElement>("vis-off").value = String(p.visualOffsetMs);
  $("in-off-v").textContent = `${p.inputOffsetMs} ms`;
  $("vis-off-v").textContent = `${p.visualOffsetMs} ms`;
  $<HTMLInputElement>("setup").value = p.setupId;
  $("cal-status").textContent = calibrator.saved ? `Saved ${new Date(p.updatedAt).toLocaleString()}` : "Not saved yet.";
  showStatus();
}
$<HTMLInputElement>("in-off").oninput = (e) => (calibrator.setOffsets({ inputOffsetMs: Number((e.target as HTMLInputElement).value) }), showProfile());
$<HTMLInputElement>("vis-off").oninput = (e) => (calibrator.setOffsets({ visualOffsetMs: Number((e.target as HTMLInputElement).value) }), showProfile());
$<HTMLInputElement>("setup").onchange = (e) => (calibrator.useSetup((e.target as HTMLInputElement).value), showProfile());
$("cal-save").onclick = () => (calibrator.save(), showProfile());

function showTapResult(): void {
  button("tap-stop").disabled = true;
  const r = calibrator.lastResult;
  if (!r) return void ($("tap-result").textContent = "Tap test cancelled.");
  const a = r.analysis;
  $("tap-result").textContent = `${a.used} taps used · median ${a.medianMs.toFixed(1)} ms · spread ${a.stdMs.toFixed(1)} ms · ${a.quality} `;
  if (r.suggestedInputOffsetMs === null) return;
  const apply = document.createElement("button");
  apply.textContent = `Use ${r.suggestedInputOffsetMs} ms as input offset`;
  apply.onclick = () => (calibrator.applySuggestion(), showProfile());
  $("tap-result").append(apply);
}
$("tap-start").onclick = async () => {
  if (play.active || author.recording) return;
  if (ctx.state !== "running") await ctx.resume();
  await calibrator.startTapTest();
  $("tap-result").textContent = "Tap Space on each click…";
  button("tap-stop").disabled = false;
};
$("tap-stop").onclick = () => (calibrator.finishTapTest() ?? calibrator.cancelTapTest(), showTapResult());

function showStatus(): void {
  const p = calibrator.profile;
  $("status").textContent = `setup "${p.setupId}" · input ${p.inputOffsetMs} ms · visual ${p.visualOffsetMs} ms${play.active ? " (locked for this fight)" : ""}`;
}

// ---------- Input ----------
// Space taps the calibration clicks. Arrow keys and WASD parry or record, each in its own direction,
// judged from the event's own timestamp whenever this handler happens to run.
function onKey(e: KeyboardEvent, type: "down" | "up"): void {
  const el = e.target as HTMLElement;
  // Enter enters the selected menu card and starts the fight from the title and end screens.
  // A focused button or link handles Enter itself, and nothing happens while typing or while
  // a menu panel is open. Escape closes the open panel, else goes back to the menu; on the
  // menu, A/D and the left and right arrows move the selection. Radios and checkboxes are not typing.
  const typing = (el.tagName === "INPUT" && !["radio", "checkbox"].includes((el as HTMLInputElement).type)) || el.tagName === "TEXTAREA" || el.isContentEditable;
  if (e.code === "Escape" && type === "down" && openPanel) return showPanel(null);
  // Escape leaves the author screen even from its file input, but not while it waits on a take or upload.
  if (e.code === "Escape" && type === "down" && screen === "author") return void (!e.repeat && !pending && navigate("back"));
  const free = type === "down" && openPanel === null && !typing && !e.repeat;
  if (e.code === "Enter" || e.code === "NumpadEnter") {
    if (free && el.tagName !== "BUTTON" && el.tagName !== "A") {
      e.preventDefault();
      if (screen === "menu") enter(menuSel);
      else if (!$("title-card").hidden || !$("end-card").hidden) void startFight();
    }
    return;
  }
  if (e.code === "Escape" && free && (screen === "title" || screen === "end")) return navigate("back");
  const step = ({ ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 } as Record<string, number | undefined>)[e.code];
  if (step && free && screen === "menu" && !play.active && !author.recording) {
    e.preventDefault();
    const next = menuStep(menuSel, step as -1 | 1);
    cardOf(next).querySelector<HTMLElement>(".pick")!.focus({ preventScroll: true });
    selectCard(next);
    return;
  }
  if (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range") return;
  if (e.code === "Space" && calibrator.tapping) {
    e.preventDefault();
    if (type === "down" && !e.repeat) calibrator.tap(e.timeStamp);
    return;
  }
  const lane = play.key(e, type) as Direction | null;
  if (!lane || !(play.active || author.recording)) return;
  e.preventDefault();
  // Before START a take ignores presses, so the shield stays down too.
  if (author.recording && go !== null && inputSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration) < go) return;
  if (author.recording && !e.repeat) author.key(lane, e.timeStamp, type);
  if (type === "down" && !e.repeat) {
    pressAt = visualSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration);
    pressDir = lane;
  }
}
window.addEventListener("keydown", (e) => onKey(e, "down"));
window.addEventListener("keyup", (e) => onKey(e, "up"));

// ---------- Frame loop ----------
function frame(): void {
  if (!runtime.running && !author.recording) runtime.calibration = calibrator.calibration;
  const { frame: f, updated, finals } = play.frame();
  lastVisual = f.visual;
  const latest = updated.at(-1);
  if (latest) feedback = { text: feedbackText(latest), verdict: latest.verdict, at: f.visual };
  for (const j of updated) verdicts.set(j.targetId, j.verdict);
  for (const j of finals) scoreJudgement(j);
  if (finals.length) renderResults();
  if (play.active && score?.outcome === "lost") endFight("ended");
  // A stopped fight freezes song time: drop its frozen lanes and verdict behind the end screen.
  const live = play.active || author.recording || outro !== null;
  drawArena($<HTMLCanvasElement>("arena"), {
    t: f.visual,
    timeline: live ? timeline : null,
    grid: (author.recording ? takeGrid : current?.compiled.grid) ?? null,
    combat: score,
    verdicts,
    feedback: live ? feedback : null,
    pressAt,
    pressDir,
    reducedMotion: reducedMotion.matches,
    hits,
    playerHits,
    comboAt,
    go: play.active || author.recording ? go : null,
    goLabel: author.recording ? "START" : "FIGHT",
    span: play.active || outro ? span : null,
    outro: outro ? { kind: outro.kind, progress: outroProgress(outro.startMs, performance.now()), since: (performance.now() - outro.startMs) / 1000 } : null,
    idleClock: performance.now() / 1000,
    boss,
  });
  requestAnimationFrame(frame);
}

showProfile();
selectCard(boss.id);
navigate("back");
requestAnimationFrame(frame);
