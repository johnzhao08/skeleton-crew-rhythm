import {
  compileChart,
  CueKindRegistry,
  nearestMarker,
  targetsFromCues,
  type Chart,
  type CompiledChart,
  type CompiledCue,
  type Cue,
  type Target,
} from "@skeleton-crew/engine";

/** Lane of older charts, where one key parried every slam. Any direction key parries these. */
export const PARRY_LANE = "parry";

/** The four directions an attack can come from. Each is an input lane. */
export type Direction = "up" | "down" | "left" | "right";
export const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

/** Arrow keys and WASD, by key code. Space is left out so it can never parry a directional attack. */
export const DIRECTION_KEYS: Readonly<Record<string, Direction>> = Object.freeze({
  ArrowUp: "up", KeyW: "up",
  ArrowDown: "down", KeyS: "down",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
});

const isDirection = (lane: string | undefined): lane is Direction => DIRECTIONS.includes(lane as Direction);

/** The direction a slam comes from, or null for a slam outside the four directions (any key parries it). */
export function slamDirection(cue: CompiledCue): Direction | null {
  return isDirection(cue.lane) ? cue.lane : null;
}
export const DEFAULT_SLAM_DAMAGE = 15;

/**
 * The cue kinds this fight gives meaning to. A warning is the boss winding up;
 * a slam is the impact the player parries. Other kinds (such as the editor's
 * lighting fades) compile with a warning and are ignored.
 */
export const FIGHT_KINDS = new CueKindRegistry()
  .register("warning", { label: "Windup", requiresLength: true, judged: false })
  .register("slam", {
    label: "Slam",
    instant: true,
    judged: true,
    fields: [{ key: "damage", type: "number", min: 1, max: 100 }],
    defaults: { damage: DEFAULT_SLAM_DAMAGE },
  });

export interface Encounter {
  compiled: CompiledChart;
  /** Slam cues in time order. */
  slams: CompiledCue[];
  /** One judgement target per slam. */
  targets: Target[];
  ok: boolean;
  /** Error messages; empty when ok. */
  errors: string[];
}

/** Compile a chart for the fight. Chart times are never changed here; calibration is applied later, to inputs and visuals only. */
export function loadEncounter(chart: Chart): Encounter {
  const compiled = compileChart(chart, { kinds: FIGHT_KINDS });
  const slams = compiled.cues.filter((c) => c.kind === "slam" && c.judged);
  const errors = compiled.issues.filter((i) => i.severity === "error").map((i) => i.message);
  // A slam outside the four directions gets no lane, so any direction key parries it.
  const targets = targetsFromCues(slams).map(({ lane, ...t }) => (isDirection(lane) ? { ...t, lane } : t));
  return { compiled, slams, targets, ok: compiled.ok, errors };
}

export function slamDamage(cue: CompiledCue): number {
  const d = Number(cue.data.damage);
  return Number.isFinite(d) ? d : DEFAULT_SLAM_DAMAGE;
}

/** A slam time to author, with an optional direction that overrides the one picked from the drum. */
export type SlamRequest = number | { time: number; lane?: Direction };

/**
 * Author a slam on the drum onset nearest each requested time, within 100 ms,
 * each with a warning that starts `warningBeats` earlier on the beat map.
 * The drum picks the direction: kicks come from below, hi-hats from above and
 * snares alternate left and right. This is how the bundled encounter was made.
 */
export function buildEncounter(chart: Chart, requests: readonly SlamRequest[], options: { warningBeats?: number; damage?: number } = {}): Chart {
  const drums = chart.onsets.filter((o) => o.band !== undefined);
  const cues: Cue[] = [];
  const used = new Set<string>();
  let side = 0;
  for (const r of requests) {
    const { time, lane } = typeof r === "number" ? { time: r, lane: undefined } : r;
    const m = nearestMarker(drums, time, 0.1);
    if (!m || used.has(m.id)) continue;
    used.add(m.id);
    const id = `slam${used.size}`;
    const direction = lane ?? (m.band === "low" ? "down" : m.band === "high" ? "up" : side++ % 2 === 0 ? "left" : "right");
    cues.push(
      { id, kind: "slam", at: { type: "onset", markerId: m.id }, judged: true, lane: direction, data: { damage: options.damage ?? DEFAULT_SLAM_DAMAGE } },
      { id: `warn${used.size}`, kind: "warning", at: { type: "cue", cueId: id }, offsetBeats: -(options.warningBeats ?? 2), length: { until: { type: "cue", cueId: id } } },
    );
  }
  return { ...chart, cues };
}
