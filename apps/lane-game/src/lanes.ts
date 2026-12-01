import type { EditorPlugin, RecordOptions } from "@skeleton-crew/editor";
import { compileChart, CueKindRegistry, targetsFromCues, type Chart, type CompiledChart, type CompiledCue, type Cue, type Target } from "@skeleton-crew/engine";

/** Seven lanes, left to right. Each is an input lane. */
export const LANES = ["l1", "l2", "l3", "l4", "l5", "l6", "l7"] as const;
export type Lane = (typeof LANES)[number];

/** S D F on the left hand, Space for the middle lane, J K L on the right, by key code. */
export const LANE_KEYS: Readonly<Record<string, Lane>> = Object.freeze({
  KeyS: "l1", KeyD: "l2", KeyF: "l3", Space: "l4", KeyJ: "l5", KeyK: "l6", KeyL: "l7",
});

/** Key label for each lane, for the screen. */
export const LANE_LABELS: readonly string[] = ["S", "D", "F", "␣", "J", "K", "L"];

const inLane = (_: unknown, cue: Readonly<Cue>) => (LANES.includes(cue.lane as Lane) ? [] : [`lane ${cue.lane ?? "(none)"} is not one of the seven lanes`]);

/** A tap is pressed on time; a hold is pressed at its start and released at its end. */
export const LANE_KINDS = new CueKindRegistry()
  .register("tap", { label: "Tap", instant: true, judged: true, validate: inLane })
  .register("hold", { label: "Hold", requiresLength: true, judged: true, validate: inLane });

/** The game's editor plugin: a hit is a tap on its lane, or a hold when it has a length. */
export const LANE_PLUGIN: EditorPlugin = {
  kinds: LANE_KINDS,
  place(hit, id) {
    const at = { at: hit.at, ...(hit.offsetBeats ? { offsetBeats: hit.offsetBeats } : {}), judged: true, lane: hit.lane };
    if (hit.length) return [{ id: id("hold"), kind: "hold", ...at, length: hit.length, hold: true }];
    return [{ id: id("tap"), kind: "tap", ...at }];
  },
};

/** Recorded taps land on the quarter-beat grid, ignoring onsets; a press of a quarter second or more is a hold. */
export const LANE_RECORDING: RecordOptions = { onsetWindow: 0, subdivision: 4, minHold: 0.25 };

export interface Song {
  compiled: CompiledChart;
  /** Taps and holds in time order. */
  notes: CompiledCue[];
  targets: Target[];
  ok: boolean;
  errors: string[];
}

/** Compile a chart for play. Calibration is applied later, to inputs and visuals only. */
export function loadSong(chart: Chart): Song {
  const compiled = compileChart(chart, { kinds: LANE_KINDS });
  const notes = compiled.cues.filter((c) => (c.kind === "tap" || c.kind === "hold") && c.judged);
  const errors = compiled.issues.filter((i) => i.severity === "error").map((i) => (i.cueId ? `${i.cueId}: ${i.message}` : i.message));
  return { compiled, notes, targets: targetsFromCues(notes), ok: compiled.ok, errors };
}
