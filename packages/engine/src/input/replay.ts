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
