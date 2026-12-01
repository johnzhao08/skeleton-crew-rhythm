import { DEFAULT_WINDOWS, JudgementSession, NEUTRAL_CALIBRATION, type Judgement } from "@skeleton-crew/engine";
import { defineGame, type Game, type Song } from "@skeleton-crew/game";
import { describe, expect, it } from "vitest";
import { STARTER } from "../src/game.ts";
import { starterChart, starterTrack } from "../src/song.ts";

const track = starterTrack();
const song = STARTER.load(starterChart(track));

/** Play `song` with one press per note, `offsetMs` late, on the key `keyFor` picks, and score every judgement. */
function run(game: Game, s: Song, offsetMs: (i: number) => number, keyFor: (lane: string) => string) {
  const session = new JudgementSession(s.targets, NEUTRAL_CALIBRATION, DEFAULT_WINDOWS, { keyLanes: game.keyLanes });
  s.notes.forEach((n, i) => {
    const heard = n.start + offsetMs(i) / 1000;
    session.record(keyFor(n.lane!), heard * 1000, heard);
  });
  session.advance(track.duration + 10);
  let score = game.newScore(s.notes.map(() => 0));
  const grades: string[] = [];
  for (const j of session.judgements() as Judgement[]) {
    const r = game.apply(score, j, 0);
    score = r.score;
    grades.push(r.event.grade);
  }
  return { score: game.finish(score), grades };
}
const keyOf = (lane: string) => (lane === "left" ? "KeyF" : "KeyJ");

describe("starter chart", () => {
  it("compiles against the starter game with notes in both lanes", () => {
    expect(song.ok).toBe(true);
    expect(song.notes.length).toBeGreaterThanOrEqual(16);
    expect(new Set(song.notes.map((n) => n.lane))).toEqual(new Set(["left", "right"]));
  });

  it("puts every note on a beat of the generated track, inside the recording", () => {
    for (const n of song.notes) {
      expect(track.beats.some((b) => Math.abs(b - n.start) < 1e-6)).toBe(true);
      expect(n.start).toBeGreaterThan(0);
      expect(n.start).toBeLessThan(track.duration);
    }
  });

  it("leaves a count-in before the first note", () => {
    expect(song.notes[0]!.start).toBeGreaterThanOrEqual(track.beats[4]! - 1e-6);
  });
});

describe("starter keys", () => {
  it("plays the left lane with F and the right lane with J", () => {
    expect(STARTER.keyLanes).toEqual({ KeyF: "left", KeyJ: "right" });
  });
});

describe("starter grades from keyboard presses", () => {
  it("grades presses within 40 ms perfect, within 90 ms good, within 150 ms ok", () => {
    const offsets = [0, -35, 39, 60, -85, 120, -145];
    const s = { ...song, notes: song.notes.slice(0, offsets.length), targets: song.targets.slice(0, offsets.length) };
    expect(run(STARTER, s, (i) => offsets[i]!, keyOf).grades).toEqual(["perfect", "perfect", "perfect", "good", "good", "ok", "ok"]);
  });

  it("counts a missing press, a press past 150 ms or a press in the wrong lane as a miss", () => {
    const s = { ...song, notes: song.notes.slice(0, 3), targets: song.targets.slice(0, 3) };
    const offsets = [0, 200, 0];
    const wrong = (lane: string) => (lane === "left" ? "KeyJ" : "KeyF");
    const r = run(STARTER, s, (i) => offsets[i]!, (lane) => keyOf(lane));
    expect(r.grades).toEqual(["perfect", "miss", "perfect"]);
    expect(run(STARTER, s, () => 0, wrong).grades).toEqual(["miss", "miss", "miss"]);
  });

  it("scores a perfect run at full points, full combo and the top rank", () => {
    const { score } = run(STARTER, song, () => 0, keyOf);
    expect(score.outcome).toBe("cleared");
    expect(score.points).toBe(song.notes.length * 300);
    expect(score.maxCombo).toBe(song.notes.length);
    expect(STARTER.rank(score).letter).toBe("S");
  });

  it("follows an edit to a grade window in the settings", () => {
    const wider = defineGame({ ...STARTER.settings, grades: STARTER.settings.grades.map((g) => (g.name === "perfect" ? { ...g, withinMs: 90 } : g)) });
    const s = { ...song, notes: song.notes.slice(0, 1), targets: song.targets.slice(0, 1) };
    expect(run(STARTER, s, () => 70, keyOf).grades).toEqual(["good"]);
    expect(run(wider, s, () => 70, keyOf).grades).toEqual(["perfect"]);
  });
});
