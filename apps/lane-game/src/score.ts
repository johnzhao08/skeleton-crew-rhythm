import type { Judgement, ReleaseVerdict } from "@skeleton-crew/engine";

/**
 * The game's scoring rules. The engine says how early or late a press was;
 * this file turns that into a grade, points and combo.
 */
export type Grade = "perfect" | "great" | "good" | "bad" | "miss";
const ORDER: readonly Grade[] = ["perfect", "great", "good", "bad", "miss"];
export const POINTS: Readonly<Record<Grade, number>> = { perfect: 1000, great: 800, good: 500, bad: 100, miss: 0 };

const RELEASE: Readonly<Record<ReleaseVerdict, Grade>> = { "on-time": "perfect", early: "great", late: "great", held: "good", broken: "bad" };

/** Perfect within 25 ms, great within 50, good within 100, bad up to the engine's hit window. A hold takes the worse of press and release. */
export function grade(j: Judgement): Grade {
  if (j.verdict === "miss") return "miss";
  const e = Math.abs(j.errorMs);
  const press: Grade = e <= 25 ? "perfect" : e <= 50 ? "great" : e <= 100 ? "good" : "bad";
  if (!j.release) return press;
  const release = RELEASE[j.release.verdict];
  return ORDER[Math.max(ORDER.indexOf(press), ORDER.indexOf(release))]!;
}

export interface Score {
  notes: number;
  points: number;
  combo: number;
  maxCombo: number;
  counts: Record<Grade, number>;
}

export function newScore(notes: number): Score {
  return { notes, points: 0, combo: 0, maxCombo: 0, counts: { perfect: 0, great: 0, good: 0, bad: 0, miss: 0 } };
}

/** Add one note's grade. Perfect, great and good build combo; bad and miss break it. */
export function applyGrade(s: Score, g: Grade): Score {
  const combo = g === "bad" || g === "miss" ? 0 : s.combo + 1;
  return { ...s, points: s.points + POINTS[g], combo, maxCombo: Math.max(s.maxCombo, combo), counts: { ...s.counts, [g]: s.counts[g] + 1 } };
}

/** S from 90% of the best score, A from 80%, B from 70%, C from 50%, else D. */
export function rank(s: Score): { letter: "S" | "A" | "B" | "C" | "D"; share: number; fullCombo: boolean } {
  const share = s.notes ? s.points / (s.notes * POINTS.perfect) : 0;
  const letter = share >= 0.9 ? "S" : share >= 0.8 ? "A" : share >= 0.7 ? "B" : share >= 0.5 ? "C" : "D";
  const graded = ORDER.reduce((n, g) => n + s.counts[g], 0);
  return { letter, share, fullCombo: graded === s.notes && s.counts.bad + s.counts.miss === 0 };
}
