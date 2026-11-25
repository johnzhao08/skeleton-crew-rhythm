import { inputSongTime, lockCalibration, type Calibration } from "../calibration/profile.ts";

export type Verdict = "early" | "on-time" | "late" | "miss";

export interface JudgeWindows {
  /** |error| at or under this is on time, seconds. */
  onTime: number;
  /** |error| at or under this is a hit (early or late); beyond it the input is ignored. */
  hit: number;
}

export const DEFAULT_WINDOWS: Readonly<JudgeWindows> = Object.freeze({ onTime: 0.05, hit: 0.15 });

export interface Target {
  id: string;
  /** Authored song time, seconds. */
  time: number;
}

/** An input as recorded: the raw timestamp and the heard song time at it. */
export interface RawInput {
  id: number;
  key: string;
  /** Event timestamp, performance.now() ms (KeyboardEvent.timeStamp). */
  timestamp: number;
  /** Song time heard at `timestamp`, before player calibration. */
  heard: number;
}

export interface Judgement {
  targetId: string;
  targetTime: number;
  verdict: Verdict;
  /** Signed error in ms: positive = late. NaN for a miss. */
  errorMs: number;
  inputId: number | null;
  /** Calibrated song time of the input. */
  inputTime: number | null;
}

/**
 * Float tolerance in seconds (1 ns). Distances this close count as equal when
 * choosing a target, and errors this close to a window edge count as inside it,
 * so 1.05 − 1.0 (0.05000000000000004) is still on time for a 50 ms window.
 */
const TIE_EPSILON = 1e-9;

/** Classify a signed error in seconds, or null when outside the hit window. */
export function classify(error: number, windows: JudgeWindows = DEFAULT_WINDOWS): Exclude<Verdict, "miss"> | null {
  const a = Math.abs(error);
  if (a > windows.hit + TIE_EPSILON) return null;
  if (a <= windows.onTime + TIE_EPSILON) return "on-time";
  return error < 0 ? "early" : "late";
}

/**
 * Pure judgement of a whole run. Each input (in time order) takes the nearest
 * unjudged target within the hit window; equal distances go to the earlier
 * target. Inputs that match nothing are strays. Targets whose window has closed by
 * `now` without an input are misses. The result depends only on the inputs'
 * times, never on when they were processed.
 */
export function judgeRun(
  targets: readonly Target[],
  inputs: readonly { id: number; time: number }[],
  now: number,
  windows: JudgeWindows = DEFAULT_WINDOWS,
): { judgements: Map<string, Judgement>; strays: number[] } {
  const ts = [...targets].sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ins = [...inputs].sort((a, b) => a.time - b.time || a.id - b.id);
  const judgements = new Map<string, Judgement>();
  const strays: number[] = [];
  let first = 0; // first target that could still be hit
  for (const input of ins) {
    while (first < ts.length && ts[first]!.time + windows.hit + TIE_EPSILON < input.time) first++;
    let hit: Target | undefined;
    let hitDistance = Infinity;
    for (let i = first; i < ts.length && ts[i]!.time - windows.hit - TIE_EPSILON <= input.time; i++) {
      const t = ts[i]!;
      if (judgements.has(t.id)) continue;
      const distance = Math.abs(input.time - t.time);
      // Strictly nearer by more than the epsilon wins, so ties keep the earlier target.
      if (distance <= windows.hit + TIE_EPSILON && distance < hitDistance - TIE_EPSILON) {
        hit = t;
        hitDistance = distance;
      }
    }
    if (!hit) {
      strays.push(input.id);
      continue;
    }
    const error = input.time - hit.time;
    judgements.set(hit.id, {
      targetId: hit.id,
      targetTime: hit.time,
      verdict: classify(error, windows)!,
      errorMs: error * 1000,
      inputId: input.id,
      inputTime: input.time,
    });
  }
  for (const t of ts) {
    if (!judgements.has(t.id) && t.time + windows.hit + TIE_EPSILON < now) {
      judgements.set(t.id, { targetId: t.id, targetTime: t.time, verdict: "miss", errorMs: NaN, inputId: null, inputTime: null });
    }
  }
  return { judgements, strays };
}

export interface JudgementUpdate {
  /** Targets judged for the first time in this update. */
  added: Judgement[];
  /** Targets whose judgement changed, e.g. a provisional miss replaced by an input delivered late. */
  revised: Judgement[];
}

/**
 * A scored run. Calibration is locked at construction so it cannot change
 * mid-run, and every raw input is kept for troubleshooting and replay.
 */
export class JudgementSession {
  readonly calibration: Readonly<Calibration>;
  readonly windows: Readonly<JudgeWindows>;
  private readonly targets: readonly Target[];
  private readonly raw: RawInput[] = [];
  private current = new Map<string, Judgement>();
  private strayIds: number[] = [];
  private nextId = 1;
  private lastNow = -Infinity;
  private dirty = false;

  constructor(targets: readonly Target[], calibration: Calibration, windows: JudgeWindows = DEFAULT_WINDOWS) {
    this.targets = [...targets];
    this.calibration = lockCalibration(calibration);
    this.windows = Object.freeze({ ...windows });
  }

  /** Record an input. `heard` is the song time heard at the event timestamp. */
  record(key: string, timestamp: number, heard: number): RawInput {
    const input: RawInput = { id: this.nextId++, key, timestamp, heard };
    this.raw.push(input);
    this.dirty = true;
    return input;
  }

  /** Re-judge up to the heard song time `heardNow`. Cheap when nothing changed. */
  advance(heardNow: number): JudgementUpdate {
    const now = inputSongTime(heardNow, this.calibration);
    if (!this.dirty && now <= this.lastNow) return { added: [], revised: [] };
    this.lastNow = Math.max(this.lastNow, now);
    this.dirty = false;
    const inputs = this.raw.map((r) => ({ id: r.id, time: inputSongTime(r.heard, this.calibration) }));
    const { judgements, strays } = judgeRun(this.targets, inputs, this.lastNow, this.windows);
    const added: Judgement[] = [];
    const revised: Judgement[] = [];
    for (const [id, j] of judgements) {
      const prev = this.current.get(id);
      if (!prev) added.push(j);
      else if (prev.inputId !== j.inputId || prev.verdict !== j.verdict) revised.push(j);
    }
    this.current = judgements;
    this.strayIds = strays;
    return { added, revised };
  }

  judgements(): Judgement[] {
    return [...this.current.values()].sort((a, b) => a.targetTime - b.targetTime);
  }

  strays(): RawInput[] {
    const s = new Set(this.strayIds);
    return this.raw.filter((r) => s.has(r.id));
  }

  inputs(): readonly RawInput[] {
    return this.raw;
  }
}
