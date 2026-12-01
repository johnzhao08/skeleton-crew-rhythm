import type { EditorPlugin, RecordOptions } from "@skeleton-crew/editor";
import { compileChart, CueKindRegistry, targetsFromCues, type Chart, type CompiledChart, type CompiledCue, type Cue, type Judgement, type ReleaseVerdict, type Target } from "@skeleton-crew/engine";
import { autoChart } from "./autochart.ts";
import type { GameSettings, GradeSetting } from "./settings.ts";

export interface Song {
  compiled: CompiledChart;
  /** Judged notes in time order. */
  notes: CompiledCue[];
  targets: Target[];
  ok: boolean;
  errors: string[];
}

export interface Score {
  notes: number;
  points: number;
  combo: number;
  maxCombo: number;
  counts: Record<string, number>;
  /** Present in health games. */
  foe?: { hp: number; max: number };
  player?: { hp: number; max: number };
  /** "won" or "lost" in health games, "cleared" in points games, once finished. */
  outcome: "playing" | "won" | "lost" | "cleared";
  /** Notes already scored. */
  scored: readonly string[];
}

export interface ScoreEvent {
  grade: string;
  foeDamage: number;
  playerDamage: number;
}

export interface Game {
  readonly settings: GameSettings;
  readonly kinds: CueKindRegistry;
  readonly plugin: EditorPlugin;
  readonly recording: RecordOptions;
  /** Lane for each key code. */
  readonly keyLanes: Readonly<Record<string, string>>;
  load(chart: Chart): Song;
  /** A note's damage in a health game, else 0. */
  damage(note: CompiledCue): number;
  grade(j: Judgement): GradeSetting;
  newScore(damages: readonly number[]): Score;
  apply(score: Score, j: Judgement, damage: number): { score: Score; event: ScoreEvent };
  finish(score: Score): Score;
  rank(score: Score): { letter: string; share: number; fullCombo: boolean };
  autoChart(chart: Chart): Chart;
}

/** Release verdicts, best first, mapped onto the grade list in order. */
const RELEASE_ORDER: Readonly<Record<ReleaseVerdict, number>> = { "on-time": 0, early: 1, late: 1, held: 2, broken: 3 };

/** Turn a game's settings into everything the engine and editor need. */
export function defineGame(settings: GameSettings): Game {
  if (!settings.lanes.length) throw new Error("A game needs at least one lane");
  const keyLanes: Record<string, string> = {};
  for (const lane of settings.lanes) {
    for (const key of lane.keys) {
      if (keyLanes[key]) throw new Error(`Key ${key} is mapped to both ${keyLanes[key]} and ${lane.id}`);
      keyLanes[key] = lane.id;
    }
  }
  const laneIds = new Set(settings.lanes.map((l) => l.id));
  const anyLane = new Set(settings.anyLane ?? []);
  const names = { note: settings.kinds?.note ?? "note", hold: settings.kinds?.hold ?? "hold", windup: settings.kinds?.windup ?? "windup" };
  const windup = settings.windupBeats ?? 0;
  const health = settings.health;

  const inLane = (_: unknown, cue: Readonly<Cue>) =>
    laneIds.has(cue.lane ?? "") || anyLane.has(cue.lane ?? "") ? [] : [`lane ${cue.lane ?? "(none)"} is not one of the game's lanes`];
  const damageField = health ? { fields: [{ key: "damage", type: "number" as const, min: 1, max: 100 }], defaults: { damage: health.noteDamage } } : {};
  const kinds = new CueKindRegistry().register(names.note, { instant: true, judged: true, validate: inLane, ...damageField });
  if (settings.holds) kinds.register(names.hold, { requiresLength: true, judged: true, validate: inLane, ...damageField });
  if (windup) kinds.register(names.windup, { requiresLength: true, judged: false });

  const plugin: EditorPlugin = {
    kinds,
    place(hit, id) {
      const held = settings.holds && hit.length;
      const noteId = id(held ? names.hold : names.note);
      const note: Cue = {
        id: noteId,
        kind: held ? names.hold : names.note,
        at: hit.at,
        ...(hit.offsetBeats ? { offsetBeats: hit.offsetBeats } : {}),
        judged: true,
        lane: hit.lane,
        ...(held ? { length: hit.length, hold: true } : {}),
        ...(health ? { data: { damage: health.noteDamage } } : {}),
      };
      if (!windup) return [note];
      const to = { type: "cue" as const, cueId: noteId };
      return [note, { id: id(names.windup), kind: names.windup, at: to, offsetBeats: -windup, length: { until: to } }];
    },
  };

  const rec = settings.recording;
  const recording: RecordOptions = {
    onsetWindow: (rec.onsetWindowMs ?? 0) / 1000,
    subdivision: rec.subdivision ?? 4,
    minHold: settings.holds ? (rec.minHoldMs ?? 250) / 1000 : Infinity,
  };

  const missGrade: GradeSetting = { ...settings.miss, withinMs: Infinity };
  const all = [...settings.grades, missGrade];
  const gradeIndex = (j: Judgement): number => {
    if (j.verdict === "miss") return all.length - 1;
    const e = Math.abs(j.errorMs);
    let press = settings.grades.findIndex((g) => e <= g.withinMs);
    if (press < 0) press = settings.grades.length - 1;
    if (!j.release) return press;
    return Math.max(press, Math.min(RELEASE_ORDER[j.release.verdict], settings.grades.length - 1));
  };
  const best = Math.max(0, ...settings.grades.map((g) => g.points ?? 0));

  const game: Game = {
    settings,
    kinds,
    plugin,
    recording,
    keyLanes,
    load(chart) {
      const compiled = compileChart(chart, { kinds });
      const notes = compiled.cues.filter((c) => (c.kind === names.note || (settings.holds && c.kind === names.hold)) && c.judged);
      const errors = compiled.issues.filter((i) => i.severity === "error").map((i) => (i.cueId ? `${i.cueId}: ${i.message}` : i.message));
      const targets = targetsFromCues(notes).map(({ lane, ...t }) => (lane !== undefined && laneIds.has(lane) ? { ...t, lane } : t));
      return { compiled, notes, targets, ok: compiled.ok, errors };
    },
    damage(note) {
      if (!health) return 0;
      const d = Number(note.data.damage);
      return Number.isFinite(d) ? d : health.noteDamage;
    },
    grade: (j) => all[gradeIndex(j)]!,
    newScore(damages) {
      const counts = Object.fromEntries(all.map((g) => [g.name, 0]));
      const foeMax = Math.round(damages.reduce((a, b) => a + b, 0));
      return {
        notes: damages.length,
        points: 0,
        combo: 0,
        maxCombo: 0,
        counts,
        ...(health ? { foe: { hp: foeMax, max: foeMax }, player: { hp: health.player, max: health.player } } : {}),
        outcome: "playing",
        scored: [],
      };
    },
    apply(s, j, damage) {
      const g = game.grade(j);
      if (s.scored.includes(j.targetId)) return { score: s, event: { grade: g.name, foeDamage: 0, playerDamage: 0 } };
      const live = s.outcome === "playing";
      const foeDamage = live && s.foe ? damage * (g.foeDamage ?? 0) : 0;
      const playerDamage = live && s.player ? damage * (g.playerDamage ?? 0) : 0;
      const combo = g.combo === false ? 0 : s.combo + 1;
      const player = s.player && { ...s.player, hp: Math.max(0, s.player.hp - playerDamage) };
      const score: Score = {
        ...s,
        points: s.points + (g.points ?? 0),
        combo,
        maxCombo: Math.max(s.maxCombo, combo),
        counts: { ...s.counts, [g.name]: (s.counts[g.name] ?? 0) + 1 },
        ...(s.foe ? { foe: { ...s.foe, hp: Math.max(0, s.foe.hp - foeDamage) } } : {}),
        ...(player ? { player } : {}),
        outcome: player && player.hp === 0 ? "lost" : s.outcome,
        scored: [...s.scored, j.targetId],
      };
      return { score, event: { grade: g.name, foeDamage, playerDamage } };
    },
    finish: (s) => (s.outcome === "playing" ? { ...s, outcome: health ? "won" : "cleared" } : s),
    rank(s) {
      const share = s.notes && best ? s.points / (s.notes * best) : 0;
      const letter = (settings.ranks ?? []).find((r) => share >= r.share)?.letter ?? "";
      const breaking = all.filter((g) => g.combo === false).reduce((n, g) => n + (s.counts[g.name] ?? 0), 0);
      return { letter, share, fullCombo: s.scored.length === s.notes && breaking === 0 };
    },
    autoChart: (chart) => autoChart(game, chart),
  };
  return game;
}
