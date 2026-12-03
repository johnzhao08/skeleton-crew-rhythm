// Night Lanes' screens. Every rule and timing decision lives in the skeleton: the engine
// (Calibrator, PlaySession), the editor (AuthoringSession) and the game's settings
// (src/game.ts). This file only draws and forwards input.
import {
  Calibrator, CueTimeline, InterruptionWatcher, PlaySession, RhythmRuntime, visualSongTime, type BeatGrid, type Chart, type Judgement,
} from "@skeleton-crew/engine";
import { AuthoringSession, fetchTrack, openTrack, type Track } from "@skeleton-crew/editor";
import type { Score, Song } from "@skeleton-crew/game";
import { NIGHT_LANES as GAME } from "./game.ts";
import { drawStage, type Beam, type Grade, type Hit } from "./render.ts";
import { jacketSvg } from "./jacket.ts";
import {
  CUSTOM_TITLE, UPLOAD, checkAudioFile, checkDuration, customSongs, defaultCustomSong, loadThemeChoice, saveThemeChoice, songTitle,
} from "./custom.ts";
import { CUSTOM_THEMES, THEMES, applyTheme, cssVars, type Theme, type ThemeId } from "./themes.ts";
import { PANELS, cornerToggles, offersCustom, panelAllowed, type Panel, type Screen } from "./panels.ts";
import { BUNDLED, type BundledTrack } from "./tracks.ts";
import { accuracyText, rollingScore, scoreDigits, songProgress } from "./visuals.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const say = (text: string) => ($("status").textContent = text);
const AHEAD = 1.6;
const LANES = GAME.settings.lanes.map((l) => l.id);
const BEST = GAME.settings.grades[0]!.points ?? 1000;
const GRADES: Grade[] = ["perfect", "great", "good", "bad", "miss"];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const ctx = new AudioContext({ latencyHint: "interactive" });
const runtime = new RhythmRuntime(ctx, { judgement: { keyLanes: GAME.keyLanes }, interruptions: new InterruptionWatcher({ document, ctx }), pauseOnInterrupt: true });
const play = new PlaySession(runtime, GAME.keyLanes);
const calibrator = new Calibrator({ ctx, onTapDone: showTapResult });
const author = new AuthoringSession(GAME.plugin, GAME.recording, { worker: () => new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" }) });

/** Browsers can refuse storage outright (privacy settings), so reading it may throw. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
/**
 * The custom card: a chart the player records on a bundled song or on their own upload. An upload
 * is decoded in this browser only, never uploaded anywhere. `track` is the chosen song's audio.
 */
const CUSTOM: {
  id: "custom"; title: string; artist: string; theme: ThemeId; track: Track | null;
  song: string; upload: { track: Track; title: string; status: string } | null;
} = {
  id: "custom", title: CUSTOM_TITLE, artist: "Your upload", theme: loadThemeChoice(storage()), track: null,
  song: defaultCustomSong(BUNDLED), upload: null,
};
type Entry = BundledTrack | typeof CUSTOM;
const ENTRIES: readonly Entry[] = [...BUNDLED, CUSTOM];
const bundled = (e: Entry): e is BundledTrack => e !== CUSTOM;

let current: Entry = BUNDLED[0]!;
let track: Track | null = null;
/** Decoded audio per song id, so picking a song again is instant. */
const tracks = new Map<string, Promise<Track>>();
/** Bumped on every pick, so a song that finishes loading late cannot replace a newer pick. */
let selection = 0;
/** True while a take is being prepared (beat analysis), so the song cannot change under it. */
let opening = false;
/** A run, a take, take setup or a run starting: the selected song must not change. */
const busy = () => opening || starting || author.recording || play.active;
let song: Song | null = null;
let timeline: CueTimeline | null = null;
let score: Score | null = null;
let starting = false;
const pressed = new Set<string>();
const cleared = new Set<string>();
const laneOf = new Map<string, string>();

// Everything the stage draws from, stamped with visual song time.
let beams: Record<string, Beam> = {};
const IDLE_BEAMS: Record<string, Beam> = {};
const NO_HITS: readonly Hit[] = [];
let hits: Hit[] = [];
const hitIds = new Set<string>();
let flash: { grade: Grade; at: number; errorMs: number } | null = null;
let combo = 0;
let comboAt = -Infinity;
let comboBreak: { combo: number; at: number } | null = null;
let roll = { from: 0, to: 0, at: -Infinity };
let go: number | null = null;

function resetRun(): void {
  beams = Object.fromEntries(LANES.map((l) => [l, { downAt: null, upAt: null }]));
  hits = [];
  hitIds.clear();
  cleared.clear();
  pressed.clear();
  flash = null;
  combo = 0;
  comboAt = -Infinity;
  comboBreak = null;
  roll = { from: 0, to: 0, at: -Infinity };
}
resetRun();

// ---------- Screens ----------
let screen: Screen = "menu";
function show(next: Screen): void {
  screen = next;
  $("menu").hidden = screen !== "menu";
  $("title").hidden = screen !== "title";
  $("custom").hidden = screen !== "custom";
  $("hud").hidden = $("progress").hidden = screen !== "play";
  $("result").hidden = screen !== "results";
  button("stop").hidden = screen !== "play";
  // Results has its own Calibration and Setup buttons, so the corner ones show on the menu and the song screens.
  button("songs").hidden = screen !== "title" && screen !== "custom";
  for (const p of PANELS) button(`toggle-${p}`).hidden = !cornerToggles(screen);
  button("record").disabled = screen !== "custom" || !track;
  if (screen === "play" || screen === "menu") setPanel(null);
}

let openPanel: Panel | null = null;
/** Open one panel, closing any other, or close them all with null. */
function setPanel(panel: Panel | null): void {
  if (panel && !panelAllowed(screen, panel)) return;
  const was = openPanel;
  // Focus left inside a closing panel goes back to that panel's button, wherever it is showing.
  const hadFocus = was !== null && $(`panel-${was}`).contains(document.activeElement);
  openPanel = panel;
  for (const p of PANELS) {
    $(`panel-${p}`).hidden = p !== panel;
    button(`toggle-${p}`).setAttribute("aria-expanded", String(p === panel));
  }
  if (panel && panel !== was) button(`close-${panel}`).focus({ preventScroll: true });
  if (!panel && was && hadFocus) [button(`res-${was}`), button(`toggle-${was}`)].find((b) => !b.closest("[hidden]"))?.focus({ preventScroll: true });
}

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Tempo from the median beat gap, as players read it on a song card. */
function bpmOf(grid: BeatGrid | null): string {
  if (!grid || grid.times.length < 2) return "–";
  const gaps = grid.times.slice(1).map((t, i) => t - grid.times[i]!).sort((a, b) => a - b);
  return String(Math.round(60 / gaps[Math.floor(gaps.length / 2)]!));
}

// ---------- Songs and themes ----------
function setTheme(theme: Theme): void {
  applyTheme(theme, document.documentElement);
  document.querySelector('meta[name="theme-color"]')!.setAttribute("content", theme.colors.ground);
}

function loadTrack(t: BundledTrack): Promise<Track> {
  let p = tracks.get(t.id);
  if (!p) {
    p = fetchTrack(ctx, new URL(`music/${t.file}`, document.baseURI), t.file);
    p.catch(() => tracks.delete(t.id));
    tracks.set(t.id, p);
  }
  return p;
}

/** Title, artist and jacket of the selected song on the song card, the HUD plate and results. */
function showSong(t: Entry): void {
  for (const where of ["card", "plate", "res"]) {
    $(`${where}-jacket`).innerHTML = jacketSvg(THEMES[t.theme], `${where}-${t.id}`);
    $(`${where}-title`).textContent = t.title;
    $(`${where}-artist`).textContent = t.artist;
  }
  const credit = $<HTMLAnchorElement>("credit");
  if (bundled(t)) {
    credit.href = t.creditHref;
    credit.textContent = `“${t.title}” by ${t.artist}`;
  }
  for (const id of ["bpm", "note-count", "hold-count", "length"]) $(id).textContent = "–";
  $("chart-info").textContent = "";
}

function pick(t: Entry): void {
  if (busy()) return;
  const token = ++selection;
  current = t;
  track = bundled(t) ? null : t.track;
  noSong();
  setTheme(THEMES[t.theme]);
  showSong(t);
  // The authoring draft belongs to one song's audio; its controls wait until that song is chosen again.
  button("undo").disabled = button("clear").disabled = button("export").disabled = true;
  $<HTMLInputElement>("chart-import").disabled = true;
  $("author-status").textContent = "";
  if (!bundled(t)) {
    show("custom");
    say("");
    if (track) showDraft("");
    return;
  }
  show("title");
  say(`Loading ${t.title}…`);
  loadTrack(t)
    .then((loaded) => {
      if (token !== selection) return;
      track = loaded;
      useChart(t.chart, "bundled chart");
      say("");
      if (!$("title").hidden) button("play").focus({ preventScroll: true });
    })
    .catch((err) => token === selection && say(`Could not load ${t.title}: ${(err as Error).message}`));
}

function showMenu(): void {
  if (busy()) return;
  setTheme(THEMES[current.theme]);
  show("menu");
  say("");
  ($("song-row").children[ENTRIES.indexOf(current)] as HTMLElement | undefined)?.focus({ preventScroll: true });
}

function fillCard(card: HTMLElement, theme: Theme, uid: string, title: string, artist: string, meta: string): void {
  for (const [name, value] of Object.entries(cssVars(theme))) card.style.setProperty(name, value);
  card.innerHTML = `<span class="jacket pick-jacket">${jacketSvg(theme, `menu-${uid}`)}</span><span class="pick-info">`
    + `<span class="pick-title"></span><span class="pick-artist"></span><span class="pick-meta"></span>`
    + `<span class="pick-theme">${theme.name}<i></i><i></i><i></i></span></span>`;
  const text = (cls: string, value: string) => (card.querySelector(`.${cls}`)!.textContent = value);
  text("pick-title", title);
  text("pick-artist", artist);
  text("pick-meta", meta);
}

function buildMenu(): void {
  const row = $("song-row");
  for (const t of ENTRIES) {
    const card = document.createElement("button");
    card.className = "song-pick";
    if (bundled(t)) fillCard(card, THEMES[t.theme], t.id, t.title, t.artist, `${bpmOf(GAME.load(t.chart).compiled.grid)} BPM · ${clockText(t.chart.recording.duration)}`);
    else {
      // chooseTheme draws the custom card, in whichever theme the player chose.
      card.id = "custom-card";
      card.classList.add("custom-pick");
    }
    card.onpointerenter = card.onfocus = () => setTheme(THEMES[t.theme]);
    card.onclick = () => pick(t);
    row.append(card);
  }
  // Leaving the row without choosing puts back the selected song's theme.
  row.onpointerleave = () => {
    const focused = [...row.children].indexOf(document.activeElement as Element);
    setTheme(THEMES[ENTRIES[focused]?.theme ?? current.theme]);
  };
  row.addEventListener("focusout", (e) => row.contains(e.relatedTarget as Node | null) || setTheme(THEMES[current.theme]));
}

// ---------- Chart ----------
function useChart(chart: Chart, source: string): boolean {
  const s = GAME.load(chart);
  if (!s.ok || !s.notes.length) return say(`Cannot play ${source}: ${s.errors.slice(0, 3).join("; ") || "it has no notes"}`), false;
  song = s;
  timeline = new CueTimeline(s.compiled.cues);
  laneOf.clear();
  for (const n of s.notes) if (n.lane) laneOf.set(n.id, n.lane);
  if (track) runtime.setBuffer(track.buffer);
  runtime.setChart(s.compiled);
  const holds = s.notes.filter((n) => n.kind === "hold").length;
  $("chart-info").textContent = `${source}, ${s.notes.length} notes, ${holds} holds`;
  $("bpm").textContent = bpmOf(s.compiled.grid);
  $("note-count").textContent = String(s.notes.length);
  $("hold-count").textContent = String(holds);
  $("length").textContent = clockText(chart.recording.duration);
  $("plate-meta").textContent = `${s.notes.length} notes · ${holds} holds · ${bpmOf(s.compiled.grid)} BPM`;
  button("play").disabled = button("custom-play").disabled = false;
  return true;
}

function noSong(): void {
  song = null;
  button("play").disabled = button("custom-play").disabled = true;
}

// ---------- Play ----------
/** Start early enough for 3 2 1 GO on the beats before the first note appears. */
function leadIn(s: Song): { from: number; go: number } {
  const first = s.notes[0]!.start;
  const goAt = first - AHEAD;
  const grid = s.compiled.grid;
  const three = grid ? grid.timeAt(Math.round(grid.beatAt(goAt)) - 3) : goAt - 3;
  return { from: Math.min(Math.max(0, first - 3), three - 0.6), go: goAt };
}

async function start(): Promise<void> {
  if (!song || busy()) return;
  starting = true;
  try {
    calibrator.cancelTapTest();
    if (ctx.state !== "running") await ctx.resume();
    score = GAME.newScore(song.notes.map(() => 0));
    resetRun();
    const lead = leadIn(song);
    go = lead.go;
    say("");
    show("play");
    renderHud(lead.from);
    await play.start(song.targets, { from: lead.from, calibration: calibrator.calibration });
  } finally {
    starting = false;
  }
}

function grade(j: Judgement): void {
  score = GAME.apply(score!, j, 0).score;
}

/** Share of the best possible points over the notes scored so far. */
function liveShare(s: Score): number {
  return s.scored.length ? s.points / (s.scored.length * BEST) : 1;
}

/** The song ended: every note counts. Stopped: only notes already judged count. */
function end(reason: "ended" | "stopped"): void {
  if (!play.active || !score) return;
  if (reason === "ended") for (const j of play.finish()) grade(j);
  else play.stop();
  const s = (score = GAME.finish(score));
  go = null;
  settleKeys();
  showResults(s, reason);
}

/** Keys still down when a run ends: caps come up and every beam counts as released at the end time. */
function settleKeys(): void {
  pressed.clear();
  const at = visualSongTime(runtime.clock.heardAt(performance.now()), runtime.calibration);
  for (const beam of Object.values(beams)) if (beam.downAt !== null && (beam.upAt === null || beam.upAt < beam.downAt)) beam.upAt = at;
}

function showResults(s: Score, reason: "ended" | "stopped"): void {
  const r = GAME.rank(s);
  const ended = reason === "ended";
  const rank = $("rank");
  // A stopped run has no rank: the word itself is the mark.
  rank.textContent = ended ? r.letter : "Stopped";
  rank.dataset.rank = ended ? r.letter : "stopped";
  $("rank-label").hidden = !ended;
  $("res-acc").textContent = accuracyText(liveShare(s));
  $("res-combo").textContent = String(s.maxCombo);
  const total = ended ? Math.max(1, s.notes) : Math.max(1, s.scored.length);
  $("result-counts").replaceChildren(
    ...GRADES.map((g) => {
      const n = s.counts[g] ?? 0;
      const li = document.createElement("li");
      li.dataset.grade = g;
      li.innerHTML = `<span class="chip"></span><span class="g-name">${g}</span><span class="g-count">${n}</span><span class="g-bar"><span></span></span>`;
      li.querySelector<HTMLElement>(".g-bar span")!.style.setProperty("--share", String(n / total));
      return li;
    }),
  );
  $("badge-fc").hidden = !(ended && r.fullCombo);
  $("badge-ap").hidden = !(ended && s.notes > 0 && (s.counts.perfect ?? 0) === s.notes);
  show("results");
  // A Custom run can go straight back to its draft to undo, clear or record again.
  button("res-custom").hidden = !offersCustom(screen, current.id);
  // Restart the stamp animation for this result.
  $("result").classList.remove("in");
  void $("result").offsetWidth;
  $("result").classList.add("in");
  countUp($("result-score"), s.points);
  button("again").focus({ preventScroll: true });
}

/** Results-screen count-up (DOM, after play, so wall-clock time is fine here). */
let countFrame = 0;
function countUp(el: HTMLElement, to: number): void {
  cancelAnimationFrame(countFrame);
  if (reducedMotion.matches || to === 0) return void (el.textContent = scoreDigits(to));
  const begin = performance.now() + 250;
  const step = (now: number) => {
    const p = Math.max(0, Math.min(1, (now - begin) / 1000));
    el.textContent = scoreDigits(Math.floor(to * (1 - (1 - p) ** 3)));
    if (p < 1) countFrame = requestAnimationFrame(step);
  };
  el.textContent = scoreDigits(0);
  countFrame = requestAnimationFrame(step);
}

runtime.on("ended", () => (author.recording ? finishTake() : end("ended")));
runtime.on("interrupted", (e) => e.paused && say("Paused: the tab was hidden or audio stopped. Press Esc and play again."));
$("play").onclick = $("custom-play").onclick = () => void start();
$("again").onclick = () => void start();
$("stop").onclick = () => (author.recording ? finishTake() : end("stopped"));
for (const p of PANELS) $(`res-${p}`).onclick = () => setPanel(p);
$("res-songs").onclick = $("songs").onclick = showMenu;
$("res-custom").onclick = () => {
  if (!offersCustom(screen, current.id) || busy()) return;
  show("custom");
  showDraft("");
  button("record").focus({ preventScroll: true });
};

// ---------- Authoring ----------
/** The authoring draft, when it was made on the selected song's audio. */
const draft = () => (track && author.track === track ? author.chart : null);

function showDraft(prefix: string): void {
  const n = draft()?.cues.length ?? 0;
  $("author-status").textContent = `${prefix} Draft: ${n} notes.`.trim();
  button("undo").disabled = !draft() || !author.canUndo;
  button("clear").disabled = button("export").disabled = n === 0;
  $<HTMLInputElement>("chart-import").disabled = !track;
  if (n && useChart(draft()!, "your chart")) return;
  if (bundled(current)) useChart(current.chart, "bundled chart");
  else noSong();
}

async function startTake(): Promise<void> {
  if (!track || play.active || author.recording || opening) return;
  lockSongs(opening = true);
  try {
    calibrator.cancelTapTest();
    if (ctx.state !== "running") await ctx.resume();
    $("author-status").textContent = "Finding beats…";
    await author.open(track);
    runtime.calibration = calibrator.calibration;
    await author.startTake(runtime, { clicks: "beats" });
  } finally {
    lockSongs(opening = false);
  }
  timeline = new CueTimeline(GAME.load(author.chart!).compiled.cues);
  resetRun();
  score = null;
  go = null;
  show("play");
  $("author-status").textContent = "Recording: tap and hold the lane keys.";
}

function finishTake(): void {
  const ids = author.finishTake();
  pressed.clear();
  show("custom");
  showDraft(`Take added ${ids.length} notes.`);
}

$("record").onclick = () => void startTake().catch((err) => ($("author-status").textContent = `Could not record: ${(err as Error).message}`));
$("undo").onclick = () => draft() && author.undo() && showDraft("Take undone.");
$("clear").onclick = () => draft() && (author.clear(), showDraft("Cleared."));
$("export").onclick = () => {
  const out = draft() && author.export();
  if (!out) return;
  if (!out.ok) return void ($("author-status").textContent = `Cannot export: ${out.errors.slice(0, 3).join("; ")}`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([out.text], { type: "application/json" }));
  a.download = out.fileName;
  a.click();
  URL.revokeObjectURL(a.href);
};

// Import makes an exported chart the draft on the chosen song, so it can be played, extended or exported again.
const importer = $<HTMLInputElement>("chart-import");
importer.onchange = async () => {
  const f = importer.files?.[0];
  importer.value = "";
  const t = track;
  if (!f || !t || busy() || current !== CUSTOM) return;
  const text = await f.text();
  if (track !== t || busy()) return;
  const out = author.importDraft(t, text);
  if (out.ok) return showDraft(`Imported ${f.name}${out.changes.length ? ` with ${out.changes.length} repairs` : ""}.`);
  const line = $("author-status");
  if (!out.madeFor || out.madeFor === t.recording.name) return void (line.textContent = `Could not import ${f.name}: ${out.reason}.`);
  const song = BUNDLED.find((b) => b.chart.recording.name === out.madeFor)?.title;
  line.textContent = `${f.name} was made for ${song ? `“${song}”` : out.madeFor}. ${song ? `Choose ${song} under Music` : `Choose music and pick ${out.madeFor}`}, then import again.`;
};

// ---------- Custom song ----------
const music = $<HTMLInputElement>("music-file");
/** Bumped on every file choice, so only the latest choice's decode is used. */
let upload = 0;
music.onchange = async () => {
  const f = music.files?.[0];
  music.value = "";
  if (!f || busy()) return;
  const line = $("music-status");
  const file = checkAudioFile(f);
  if (!file.ok) return void (line.textContent = file.reason);
  line.textContent = `Reading ${f.name}…`;
  const token = ++upload;
  try {
    const t = await openTrack(ctx, f.name, await f.arrayBuffer());
    if (token !== upload) return;
    const length = checkDuration(t.buffer.duration);
    if (!length.ok) return void (line.textContent = length.reason);
    // The song cannot change under a run or a take that started while the file was decoding.
    if (busy()) return void (line.textContent = `${f.name} was not used: a run started while it loaded.`);
    CUSTOM.upload = { track: t, title: songTitle(f.name), status: `${f.name} · ${clockText(t.buffer.duration)}` };
    chooseSong(UPLOAD);
  } catch (err) {
    if (token === upload) line.textContent = `Could not read ${f.name}: ${(err as Error).message}`;
  }
};

// ---------- Custom song choice ----------
const UPLOAD_HINT = "Up to 50 MB and 10 minutes. The music stays in this browser.";

/** The song choices and the file button cannot change while a take is being prepared. */
function lockSongs(on: boolean): void {
  music.disabled = on;
  importer.disabled = on || !track;
  for (const b of $("custom-songs").querySelectorAll<HTMLButtonElement>(".song-choice")) b.disabled = on;
}

/** Record the custom chart on a bundled song or on the upload. A bundled song's audio loads in the background. */
function chooseSong(id: string, focus = false): void {
  if (busy()) return;
  CUSTOM.song = id;
  for (const b of $("custom-songs").querySelectorAll<HTMLButtonElement>(".song-choice")) {
    const on = b.dataset.song === id;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  const line = $("music-status");
  const b = BUNDLED.find((t) => t.id === id);
  if (!b) {
    CUSTOM.track = CUSTOM.upload?.track ?? null;
    CUSTOM.title = CUSTOM.upload?.title ?? CUSTOM_TITLE;
    CUSTOM.artist = "Your upload";
    line.textContent = CUSTOM.upload?.status ?? `Choose music. ${UPLOAD_HINT}`;
    return showCustomSong();
  }
  CUSTOM.track = null;
  CUSTOM.title = b.title;
  CUSTOM.artist = b.artist;
  line.textContent = `Loading ${b.title}…`;
  showCustomSong();
  loadTrack(b)
    .then((t) => {
      if (CUSTOM.song !== id) return;
      CUSTOM.track = t;
      line.textContent = `${b.title} by ${b.artist} · ${clockText(t.buffer.duration)}`;
      showCustomSong();
    })
    .catch((err) => CUSTOM.song === id && (line.textContent = `Could not load ${b.title}: ${(err as Error).message}`));
}

/** Show the chosen song on the custom screen; when that screen is open, its audio and draft follow. */
function showCustomSong(): void {
  $("custom-title").textContent = CUSTOM.title;
  $("custom-artist").textContent = CUSTOM.artist;
  if (current === CUSTOM && screen === "custom" && !busy()) pick(CUSTOM);
}

function buildSongChoices(): void {
  const group = $("custom-songs");
  const songs = customSongs(BUNDLED);
  for (const s of songs) {
    const b = document.createElement("button");
    b.className = "song-choice";
    b.setAttribute("role", "radio");
    b.dataset.song = s.id;
    b.textContent = s.label;
    if (s.by) b.append(Object.assign(document.createElement("span"), { className: "by", textContent: s.by }));
    b.onclick = () => chooseSong(s.id);
    group.append(b);
  }
  group.onkeydown = (e) => {
    const step = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[e.code];
    if (!step) return;
    e.preventDefault();
    const at = songs.findIndex((s) => s.id === CUSTOM.song);
    chooseSong(songs[(at + step + songs.length) % songs.length]!.id, true);
  };
}

/** Paint the custom song's jacket and menu card in the chosen theme, and mark its swatch. */
function chooseTheme(id: ThemeId, focus = false): void {
  CUSTOM.theme = id;
  saveThemeChoice(storage(), id);
  for (const b of $("swatches").querySelectorAll<HTMLButtonElement>(".swatch")) {
    const on = b.dataset.theme === id;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  $("custom-jacket").innerHTML = jacketSvg(THEMES[id], "custom-xl");
  fillCard($("custom-card"), THEMES[id], CUSTOM.id, CUSTOM_TITLE, "Pick a song or upload one", "Record a chart · play it");
  if (current !== CUSTOM) return;
  setTheme(THEMES[id]);
  showSong(CUSTOM);
}

function buildSwatches(): void {
  const group = $("swatches");
  for (const id of CUSTOM_THEMES) {
    const b = document.createElement("button");
    b.className = "swatch";
    b.setAttribute("role", "radio");
    b.dataset.theme = id;
    for (const [name, value] of Object.entries(cssVars(THEMES[id]))) b.style.setProperty(name, value);
    b.innerHTML = `${THEMES[id].name}<i></i><i></i><i></i>`;
    b.onclick = () => chooseTheme(id);
    group.append(b);
  }
  // Arrow keys move the choice, as in any radio group.
  group.onkeydown = (e) => {
    const step = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[e.code];
    if (!step) return;
    e.preventDefault();
    const n = CUSTOM_THEMES.length;
    chooseTheme(CUSTOM_THEMES[(CUSTOM_THEMES.indexOf(CUSTOM.theme) + step + n) % n]!, true);
  };
}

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
for (const p of PANELS) {
  button(`toggle-${p}`).onclick = () => setPanel(openPanel === p ? null : p);
  button(`close-${p}`).onclick = () => setPanel(null);
}

// A press outside the open panel closes it, like Escape. The panel buttons open and toggle panels themselves.
// The click that follows that press is swallowed, so it does not also press whatever sat underneath.
let swallowClick = false;
document.addEventListener("pointerdown", (e) => {
  swallowClick = false;
  const target = e.target as Element;
  if (openPanel === null || target.closest(".panel, #toggle-calibration, #toggle-setup, #res-calibration, #res-setup")) return;
  setPanel(null);
  swallowClick = true;
}, true);
document.addEventListener("click", (e) => {
  // detail is 0 for clicks made with the keyboard, which no pointer press closed anything for.
  if (!swallowClick || e.detail === 0) return;
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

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
  if (e.code === "Escape" && type === "down") {
    if (play.active || author.recording) return author.recording ? finishTake() : end("stopped");
    if (openPanel) return setPanel(null);
    if (!$("title").hidden || !$("custom").hidden) return showMenu();
  }
  const target = e.target as HTMLElement;
  if (target.tagName === "INPUT") return;
  if ((e.code === "ArrowLeft" || e.code === "ArrowRight") && type === "down" && !$("menu").hidden && openPanel === null) {
    const cards = [...$("song-row").querySelectorAll<HTMLButtonElement>(".song-pick")];
    const at = cards.indexOf(target as HTMLButtonElement);
    const next = at < 0 ? (e.code === "ArrowLeft" ? cards.length - 1 : 0) : Math.max(0, Math.min(cards.length - 1, at + (e.code === "ArrowLeft" ? -1 : 1)));
    return e.preventDefault(), void cards[next]?.focus();
  }
  if ((e.code === "Enter" || e.code === "NumpadEnter") && type === "down" && !e.repeat) {
    // A focused button or link handles Enter itself; anywhere else, with no panel open, Enter plays
    // from a song screen or retries from the results.
    if (target.closest("button, a") || openPanel) return;
    if (!$("title").hidden || !$("custom").hidden || !$("result").hidden) return e.preventDefault(), void start();
  }
  // Lane keys are only taken over while they mean something: a run, a take or the tap test.
  // Anywhere else Space and Enter keep their native job of pressing the focused button.
  if (!play.active && !author.recording && !calibrator.tapping) {
    if (type === "up") pressed.delete(play.key(e, type) ?? "");
    return;
  }
  const lane = play.key(e, type);
  if (!lane) return;
  e.preventDefault();
  if (type === "down" && !e.repeat && calibrator.tapping) calibrator.tap(e.timeStamp);
  if (!e.repeat) author.key(lane, e.timeStamp, type);
  if (type === "down") pressed.add(lane);
  else pressed.delete(lane);
  // Key beams light from the press's own time on the song clock, not from the frame that draws them.
  if (runtime.running && !(type === "down" && e.repeat)) {
    const at = visualSongTime(runtime.clock.heardAt(e.timeStamp), runtime.calibration);
    const beam = beams[lane]!;
    if (type === "down") beam.downAt = at;
    else beam.upAt = at;
  }
}
window.addEventListener("keydown", (e) => onKey(e, "down"));
window.addEventListener("keyup", (e) => onKey(e, "up"));

// ---------- HUD ----------
const shown = new Map<string, string>();
function put(id: string, text: string): void {
  if (shown.get(id) === text) return;
  shown.set(id, text);
  $(id).textContent = text;
}

function renderHud(t: number): void {
  const duration = track?.buffer.duration ?? song?.compiled.chart.recording.duration ?? 0;
  const s = score;
  put("score", scoreDigits(s ? rollingScore(roll.from, roll.to, roll.at, t) : 0));
  put("acc", accuracyText(s ? liveShare(s) : 1));
  // A projected rank from accuracy so far, as rhythm games show it; ranking over all notes would read D for most of the song.
  put("live-rank", s && s.scored.length ? GAME.rank({ ...s, notes: s.scored.length }).letter : "");
  put("clock", `${clockText(Math.max(0, t))} / ${clockText(duration)}`);
  const p = songProgress(t, 0, duration).toFixed(4);
  if (shown.get("progress") !== p) {
    shown.set("progress", p);
    $("progress-fill").style.transform = `scaleX(${p})`;
  }
}

// ---------- Frame loop ----------
function frame(): void {
  if (!runtime.running && !author.recording) runtime.calibration = calibrator.calibration;
  const { frame: f, updated, finals } = play.frame();
  const t = f.visual;
  for (const j of updated) {
    const g = GAME.grade(j).name as Grade;
    if (j.verdict !== "miss") {
      cleared.add(j.targetId);
      if (!hitIds.has(j.targetId)) {
        hitIds.add(j.targetId);
        hits.push({ lane: laneOf.get(j.targetId) ?? "", at: t, grade: g, errorMs: j.errorMs });
        if (hits.length > 48) hits.shift();
      }
    }
    flash = { grade: g, at: t, errorMs: j.errorMs };
  }
  for (const j of finals) {
    grade(j);
    if (j.verdict === "miss") flash = { grade: "miss", at: t, errorMs: NaN };
  }
  if (score) {
    if (score.points !== roll.to) roll = { from: rollingScore(roll.from, roll.to, roll.at, t), to: score.points, at: t };
    if (score.combo > combo) comboAt = t;
    else if (score.combo < combo && combo >= 2) comboBreak = { combo, at: t };
    combo = score.combo;
  }
  const live = play.active || author.recording;
  if (live) renderHud(t);
  drawStage($<HTMLCanvasElement>("stage"), {
    // Off the play screen the stage is the idle highway: no notes, no feedback left over from the run.
    // (The clock stops with the run, so even a beam released at the end time would read as lit.)
    t, timeline: live ? timeline : null, ahead: AHEAD, pressed, cleared, beams: live ? beams : IDLE_BEAMS, hits: live ? hits : NO_HITS, flash: live ? flash : null,
    combo: live ? combo : 0, comboAt, comboBreak: live ? comboBreak : null,
    grid: song?.compiled.grid ?? null, go: play.active ? go : null, reduced: reducedMotion.matches,
  });
  requestAnimationFrame(frame);
}

showProfile();
/** Setup also lists every bundled song's credit, alongside the song card's own. */
$("music-credits").replaceChildren(
  ...BUNDLED.flatMap((t, i) => {
    const a = document.createElement("a");
    a.href = t.creditHref;
    a.textContent = `“${t.title}” by ${t.artist}`;
    return [i ? document.createElement("br") : "", "Music: ", a, ", CC0"];
  }),
);
buildMenu();
buildSwatches();
buildSongChoices();
chooseSong(CUSTOM.song);
chooseTheme(CUSTOM.theme);
setTheme(THEMES[current.theme]);
showSong(current);
show("menu");
// Fetch the first song now, so picking it is instant; an error surfaces when it is picked.
void loadTrack(current);

// Canvas text waits for the display faces, so no frame is drawn in a fallback font.
const faces = ['800 40px "Saira Condensed"', '600 20px "Saira Condensed"', "500 16px Saira"].map((f) => document.fonts.load(f));
Promise.race([Promise.all(faces), new Promise((r) => setTimeout(r, 3000))]).finally(() => requestAnimationFrame(frame));
