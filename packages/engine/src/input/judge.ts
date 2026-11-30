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
  /** App-defined input lane. A target with no lane accepts inputs of any lane. */
  lane?: string;
  /** Song time a hold ends; the press that hits the target must be released near it. */
  release?: number;
}

/** An input as recorded: the raw timestamp and the heard song time at it. */
export interface RawInput {
  id: number;
  key: string;
  /** Event timestamp, performance.now() ms (KeyboardEvent.timeStamp). */
  timestamp: number;
  /** Song time heard at `timestamp`, before player calibration. */
  heard: number;
  /** Resolved input lane: the explicit lane, else the key's mapped lane. */
  lane?: string;
  /** "release" for a key release; absent for presses. */
  type?: "press" | "release";
}

export type ReleaseVerdict = "early" | "on-time" | "late" | "broken" | "held";

export interface ReleaseJudgement {
  /** "broken" = let go more than the hit window early; "held" = still held past the window, or released after it. */
  verdict: ReleaseVerdict;
  /** Signed error in ms: positive = late. NaN when there is no release. */
  errorMs: number;
  inputId: number | null;
  /** Calibrated song time of the release. */
  inputTime: number | null;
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
  /** Hold targets hit by a press only, once a release exists or the release window has closed. */
  release?: ReleaseJudgement;
}

export interface JudgeInput {
  id: number;
  /** Calibrated song time, seconds. */
  time: number;
  lane?: string;
  /** Key that made the input; a hold's release must use the key of its press. */
  key?: string;
  /** Absent = press. */
  type?: "press" | "release";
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

/** Lanes are compatible when either side has none or both are equal. */
const lanesMatch = (a: string | undefined, b: string | undefined): boolean => a === undefined || b === undefined || a === b;

/**
 * Pure judgement of a whole run. Each press (in time order) takes the nearest
 * unjudged target with a compatible lane within the hit window; equal distances
 * go to the earlier target. Presses that match nothing are strays. Targets whose window has closed by
 * `now` without an input are misses. A hit hold target is ended by the first
 * release of the press's key after the press; releases never take press targets
 * and are never strays. The result depends only on the inputs' times, never on
 * when they were processed.
 */
export function judgeRun(
  targets: readonly Target[],
  inputs: readonly JudgeInput[],
  now: number,
  windows: JudgeWindows = DEFAULT_WINDOWS,
): { judgements: Map<string, Judgement>; strays: number[] } {
  const ts = [...targets].sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byTime = (a: JudgeInput, b: JudgeInput) => a.time - b.time || a.id - b.id;
  const ins = inputs.filter((i) => i.type !== "release").sort(byTime);
  const releases = inputs.filter((i) => i.type === "release").sort(byTime);
  const judgements = new Map<string, Judgement>();
  const strays: number[] = [];
  let first = 0; // first target that could still be hit
  for (const input of ins) {
    while (first < ts.length && ts[first]!.time + windows.hit + TIE_EPSILON < input.time) first++;
    let hit: Target | undefined;
    let hitDistance = Infinity;
    for (let i = first; i < ts.length && ts[i]!.time - windows.hit - TIE_EPSILON <= input.time; i++) {
      const t = ts[i]!;
      if (judgements.has(t.id) || !lanesMatch(t.lane, input.lane)) continue;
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
    const release = hit.release === undefined ? undefined : judgeRelease(hit.release, input, releases, now, windows);
    judgements.set(hit.id, {
      targetId: hit.id,
      targetTime: hit.time,
      verdict: classify(error, windows)!,
      errorMs: error * 1000,
      inputId: input.id,
      inputTime: input.time,
      ...(release === undefined ? {} : { release }),
    });
  }
  for (const t of ts) {
    if (!judgements.has(t.id) && t.time + windows.hit + TIE_EPSILON < now) {
      judgements.set(t.id, { targetId: t.id, targetTime: t.time, verdict: "miss", errorMs: NaN, inputId: null, inputTime: null });
    }
  }
  return { judgements, strays };
}

/**
 * Judge the end of a hold at `end` pressed by `press`. `releases` are sorted by time.
 * Undefined while the hold is still undecided: no release yet and the window still open.
 */
function judgeRelease(
  end: number,
  press: JudgeInput,
  releases: readonly JudgeInput[],
  now: number,
  windows: JudgeWindows,
): ReleaseJudgement | undefined {
  const r = releases.find((x) => x.key === press.key && x.time > press.time);
  if (!r) {
    if (end + windows.hit + TIE_EPSILON >= now) return undefined;
    return { verdict: "held", errorMs: NaN, inputId: null, inputTime: null };
  }
  const error = r.time - end;
  const verdict = classify(error, windows) ?? (error < 0 ? "broken" : "held");
  return { verdict, errorMs: error * 1000, inputId: r.id, inputTime: r.time };
}

const sameRelease = (a: ReleaseJudgement | undefined, b: ReleaseJudgement | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.verdict === b.verdict && a.inputId === b.inputId);

export interface JudgementUpdate {
  /** Targets judged for the first time in this update. */
  added: Judgement[];
  /** Targets whose judgement changed, e.g. a provisional miss replaced by an input delivered late. */
  revised: Judgement[];
  /** Targets whose judgement became final in this update. Final judgements never change. */
  final: Judgement[];
}

export interface JudgementSessionOptions {
  /** Lane for each key, used when `record` or `release` is given no explicit lane. */
  keyLanes?: Readonly<Record<string, string>>;
  /** Seconds after a target's hit window closes before its judgement is final. Default 0.05. */
  finalizeAfter?: number;
}

const DEFAULT_FINALIZE_AFTER = 0.05;

/**
 * A scored run. Calibration is locked at construction so it cannot change
 * mid-run, and every raw input is kept for troubleshooting and replay.
 * A judgement is provisional until the calibrated now passes
 * `target.time + windows.hit + finalizeAfter` (for a hold hit by a press,
 * `target.release + windows.hit + finalizeAfter`); after that it is final and later
 * inputs can neither take that target nor reassign the inputs that hit and released it.
 */
export class JudgementSession {
  readonly calibration: Readonly<Calibration>;
  readonly windows: Readonly<JudgeWindows>;
  private readonly targets: readonly Target[];
  private readonly keyLanes: Readonly<Record<string, string>>;
  private readonly finalizeAfter: number;
  private readonly raw: RawInput[] = [];
  private current = new Map<string, Judgement>();
  private readonly finals = new Map<string, Judgement>();
  /** Inputs that hit or released a final target; they are fixed and never judged again. */
  private readonly fixedInputs = new Set<number>();
  private strayIds: number[] = [];
  private nextId = 1;
  private lastNow = -Infinity;
  private dirty = false;

  constructor(
    targets: readonly Target[],
    calibration: Calibration,
    windows: JudgeWindows = DEFAULT_WINDOWS,
    options: JudgementSessionOptions = {},
  ) {
    this.targets = [...targets];
    this.calibration = lockCalibration(calibration);
    this.windows = Object.freeze({ ...windows });
    this.keyLanes = { ...options.keyLanes };
    this.finalizeAfter = options.finalizeAfter ?? DEFAULT_FINALIZE_AFTER;
  }

  /**
   * Record an input. `heard` is the song time heard at the event timestamp.
   * `lane` defaults to the lane mapped to `key`, if any.
   */
  record(key: string, timestamp: number, heard: number, lane?: string): RawInput {
    return this.add(key, timestamp, heard, lane, false);
  }

  /** Record a key release, with the same lane resolution as `record`. */
  release(key: string, timestamp: number, heard: number, lane?: string): RawInput {
    return this.add(key, timestamp, heard, lane, true);
  }

  private add(key: string, timestamp: number, heard: number, lane: string | undefined, isRelease: boolean): RawInput {
    const resolved = lane ?? (Object.hasOwn(this.keyLanes, key) ? this.keyLanes[key] : undefined);
    const input: RawInput = {
      id: this.nextId++,
      key,
      timestamp,
      heard,
      ...(resolved === undefined ? {} : { lane: resolved }),
      ...(isRelease ? { type: "release" as const } : {}),
    };
    this.raw.push(input);
    this.dirty = true;
    return input;
  }

  /** Re-judge up to the heard song time `heardNow`. Cheap when nothing changed. */
  advance(heardNow: number): JudgementUpdate {
    const now = inputSongTime(heardNow, this.calibration);
    if (!this.dirty && now <= this.lastNow) return { added: [], revised: [], final: [] };
    this.lastNow = Math.max(this.lastNow, now);
    this.dirty = false;
    // Final targets and the inputs that hit them are fixed: leave them out of the re-judgement.
    const open = this.targets.filter((t) => !this.finals.has(t.id));
    const inputs = this.raw
      .filter((r) => !this.fixedInputs.has(r.id))
      .map((r): JudgeInput => ({
        id: r.id,
        time: inputSongTime(r.heard, this.calibration),
        key: r.key,
        ...(r.lane === undefined ? {} : { lane: r.lane }),
        ...(r.type === undefined ? {} : { type: r.type }),
      }));
    const { judgements, strays } = judgeRun(open, inputs, this.lastNow, this.windows);
    const added: Judgement[] = [];
    const revised: Judgement[] = [];
    const final: Judgement[] = [];
    for (const [id, j] of judgements) {
      const prev = this.current.get(id);
      if (!prev) added.push(j);
      else if (prev.inputId !== j.inputId || prev.verdict !== j.verdict || !sameRelease(prev.release, j.release)) revised.push(j);
    }
    for (const t of open) {
      const j = judgements.get(t.id);
      // A hold hit by a press stays open until its release window has closed.
      const closes = t.release !== undefined && j?.inputId != null ? t.release : t.time;
      if (!j || closes + this.windows.hit + this.finalizeAfter + TIE_EPSILON >= this.lastNow) continue;
      this.finals.set(t.id, j);
      if (j.inputId !== null) this.fixedInputs.add(j.inputId);
      if (j.release?.inputId != null) this.fixedInputs.add(j.release.inputId);
      final.push(j);
    }
    for (const [id, j] of this.finals) judgements.set(id, j);
    this.current = judgements;
    this.strayIds = strays;
    return { added, revised, final };
  }

  /** Whether the target's judgement is final and can no longer change. */
  isFinal(targetId: string): boolean {
    return this.finals.has(targetId);
  }

  /** Final judgements, sorted by target time. */
  finalJudgements(): Judgement[] {
    return [...this.finals.values()].sort((a, b) => a.targetTime - b.targetTime);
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
