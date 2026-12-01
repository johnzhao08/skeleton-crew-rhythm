import type { Calibration } from "../calibration/profile.ts";
import { classify, DEFAULT_WINDOWS, JudgementSession, type Judgement, type JudgeWindows, type RawInput, type Target } from "./judge.ts";

export interface Frame {
  /** performance.now() ms at which the frame ran. */
  at: number;
}

/** Evenly spaced frames with an optional stall (render hitch) inserted. */
export function makeFrames(fromMs: number, toMs: number, options: { fps?: number; hitch?: { atMs: number; durationMs: number } } = {}): Frame[] {
  const dt = 1000 / (options.fps ?? 60);
  const frames: Frame[] = [];
  const h = options.hitch;
  for (let t = fromMs; t <= toMs; t += dt) {
    if (h && t > h.atMs && t < h.atMs + h.durationMs) continue;
    frames.push({ at: t });
  }
  if (h) frames.push({ at: h.atMs + h.durationMs });
  return frames.sort((a, b) => a.at - b.at);
}

/**
 * Replay recorded inputs through a JudgementSession as a real frame loop
 * would deliver them: each input becomes visible at the first frame at or
 * after its timestamp. `heardAt` maps a timestamp to heard song time.
 */
export function replayWithFrames(
  targets: readonly Target[],
  inputs: readonly Pick<RawInput, "key" | "timestamp">[],
  frames: readonly Frame[],
  heardAt: (ms: number) => number,
  calibration: Calibration,
  windows: JudgeWindows = DEFAULT_WINDOWS,
): Judgement[] {
  const session = new JudgementSession(targets, calibration, windows);
  const queue = [...inputs].sort((a, b) => a.timestamp - b.timestamp);
  let qi = 0;
  for (const f of frames) {
    while (qi < queue.length && queue[qi]!.timestamp <= f.at) {
      const i = queue[qi++]!;
      session.record(i.key, i.timestamp, heardAt(i.timestamp));
    }
    session.advance(heardAt(f.at));
  }
  return session.judgements();
}

/**
 * The anti-pattern, for comparison: judge each input at the song time of the
 * frame that processed it. A render hitch then shifts every input in it late.
 */
export function judgeAtFrameTime(
  targets: readonly Target[],
  inputs: readonly Pick<RawInput, "key" | "timestamp">[],
  frames: readonly Frame[],
  heardAt: (ms: number) => number,
  calibration: Calibration,
  windows: JudgeWindows = DEFAULT_WINDOWS,
): Judgement[] {
  const stamped = inputs.map((i) => {
    const frame = frames.find((f) => f.at >= i.timestamp) ?? frames[frames.length - 1]!;
    return { key: i.key, timestamp: frame.at };
  });
  return replayWithFrames(targets, stamped, frames, heardAt, calibration, windows);
}

export { classify };

/**
 * Replay a run's presses with and without a render hitch of `hitchMs` just before the
 * first press. Timestamp judging should give `identical === total`; `changed` counts
 * verdicts that frame-time judging would change. Null for a run with no presses.
 */
export function compareHitch(
  run: { targets: readonly Target[]; inputs: readonly RawInput[]; startMs: number; endMs: number; calibration: Calibration },
  hitchMs: number,
): { presses: number; total: number; identical: number; changed: number } | null {
  const presses = run.inputs.filter((i) => i.type !== "release");
  if (!presses.length) return null;
  // During one run, heard song time is affine in the timestamp: heard = ms / 1000 + k.
  const ks = presses.map((i) => i.heard - i.timestamp / 1000).sort((a, b) => a - b);
  const k = ks[ks.length >> 1]!;
  const heardAt = (ms: number) => ms / 1000 + k;
  const from = Math.min(run.startMs, ...presses.map((i) => i.timestamp)) - 100;
  const to = run.endMs + 500;
  const hitch = { atMs: presses[0]!.timestamp - 30, durationMs: hitchMs };
  const smooth = replayWithFrames(run.targets, presses, makeFrames(from, to), heardAt, run.calibration);
  const hitched = replayWithFrames(run.targets, presses, makeFrames(from, to, { hitch }), heardAt, run.calibration);
  const frameTime = judgeAtFrameTime(run.targets, presses, makeFrames(from, to, { hitch }), heardAt, run.calibration);
  const same = (a: Judgement, b: Judgement | undefined) =>
    !!b && a.verdict === b.verdict && (a.errorMs === b.errorMs || (Number.isNaN(a.errorMs) && Number.isNaN(b.errorMs)));
  return {
    presses: presses.length,
    total: smooth.length,
    identical: smooth.filter((j) => same(j, hitched.find((x) => x.targetId === j.targetId))).length,
    changed: smooth.filter((j) => frameTime.find((x) => x.targetId === j.targetId)?.verdict !== j.verdict).length,
  };
}
