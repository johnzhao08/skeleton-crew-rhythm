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

/** Input lane every slam is parried from. */
export const PARRY_LANE = "parry";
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
  return { compiled, slams, targets: targetsFromCues(slams), ok: compiled.ok, errors };
}

export function slamDamage(cue: CompiledCue): number {
  const d = Number(cue.data.damage);
  return Number.isFinite(d) ? d : DEFAULT_SLAM_DAMAGE;
}

/**
 * Author slams on the snare-like (mid band) onsets nearest each requested time,
 * within 100 ms, each with a warning that starts `warningBeats` earlier on the
 * beat map. This is how the bundled encounter was made; the cue editor builds the same shape.
 */
export function buildEncounter(chart: Chart, times: readonly number[], options: { warningBeats?: number; damage?: number } = {}): Chart {
  const snares = chart.onsets.filter((o) => o.band === "mid");
  const cues: Cue[] = [];
  const used = new Set<string>();
  for (const t of times) {
    const m = nearestMarker(snares, t, 0.1);
    if (!m || used.has(m.id)) continue;
    used.add(m.id);
    const id = `slam${used.size}`;
    cues.push(
      { id, kind: "slam", at: { type: "onset", markerId: m.id }, judged: true, lane: PARRY_LANE, data: { damage: options.damage ?? DEFAULT_SLAM_DAMAGE } },
      { id: `warn${used.size}`, kind: "warning", at: { type: "cue", cueId: id }, offsetBeats: -(options.warningBeats ?? 2), length: { until: { type: "cue", cueId: id } } },
    );
  }
  return { ...chart, cues };
}
