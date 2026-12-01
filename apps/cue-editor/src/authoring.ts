import { CueKindRegistry, nearestMarker, type Anchor, type Chart, type Cue, type Marker } from "@skeleton-crew/engine";

/**
 * Chart edits the editor offers. Each returns a new chart and leaves the input
 * untouched, so the UI can keep the previous chart for undo or comparison.
 */

const level = (key: string) => ({ key, type: "number" as const, min: 0, max: 1 });

/** Cue kinds the editor authors. The boss fight reads warning and slam; the lighting preview reads all four. */
export const EDITOR_KINDS = new CueKindRegistry()
  .register("fade", { label: "Lighting fade", requiresLength: true, judged: false, fields: [level("from"), level("to")], defaults: { from: 0, to: 1 } })
  .register("flash", { label: "Flash", instant: true, judged: false })
  .register("warning", { label: "Attack warning", requiresLength: true, judged: false })
  .register("slam", { label: "Boss slam (parry)", instant: true, judged: true });

/** Input lane the boss fight parries slams from. */
export const PARRY_LANE = "parry";

/** Lowest `${prefix}${n}` id not used by a cue in the chart. */
export function nextCueId(chart: Chart, prefix: string): string {
  const used = new Set(chart.cues.map((c) => c.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const withCues = (chart: Chart, cues: Cue[]): Chart => ({ ...chart, cues });

function findOnset(chart: Chart, markerId: string): Marker {
  const m = chart.onsets.find((o) => o.id === markerId);
  if (!m) throw new Error(`No onset marker ${markerId}`);
  return m;
}

/** A judged parry slam snapped to an onset, with a warning that starts `warningBeats` earlier and ends on the slam. */
export function addImpact(chart: Chart, onsetId: string, options: { warningBeats?: number } = {}): { chart: Chart; slamId: string; warningId: string } {
  findOnset(chart, onsetId);
  const slamId = nextCueId(chart, "slam");
  const slam: Cue = { id: slamId, kind: "slam", at: { type: "onset", markerId: onsetId }, judged: true, lane: PARRY_LANE };
  const warningId = nextCueId(withCues(chart, [...chart.cues, slam]), "warn");
  const toSlam: Anchor = { type: "cue", cueId: slamId };
  const warning: Cue = { id: warningId, kind: "warning", at: toSlam, offsetBeats: -(options.warningBeats ?? 2), length: { until: toSlam } };
  return { chart: withCues(chart, [...chart.cues, slam, warning]), slamId, warningId };
}

/** A lighting fade starting on a beat or onset marker, `beats` long. */
export function addFade(chart: Chart, marker: Marker, options: { beats?: number; from?: number; to?: number } = {}): { chart: Chart; cueId: string } {
  const cueId = nextCueId(chart, "fade");
  const cue: Cue = {
    id: cueId,
    kind: "fade",
    at: { type: marker.kind, markerId: marker.id },
    length: { beats: options.beats ?? 4 },
    data: { from: options.from ?? 0, to: options.to ?? 1 },
  };
  return { chart: withCues(chart, [...chart.cues, cue]), cueId };
}

/** An instant cue at an exact song time, rounded to the millisecond. */
export function addCueAt(chart: Chart, kind: "flash" | "slam", time: number): { chart: Chart; cueId: string } {
  const cueId = nextCueId(chart, kind);
  const cue: Cue = { id: cueId, kind, at: { type: "time", time: Math.round(time * 1000) / 1000 } };
  if (kind === "slam") Object.assign(cue, { judged: true, lane: PARRY_LANE });
  return { chart: withCues(chart, [...chart.cues, cue]), cueId };
}

/**
 * Re-anchor a cue to the nearest onset or beat marker within `maxDistance` seconds of
 * its current start, dropping its offsets so it lands on the marker. `start` is the
 * cue's compiled start; without it, only a time-anchored cue can be snapped.
 */
export function snapCue(
  chart: Chart,
  cueId: string,
  kind: "onset" | "beat",
  maxDistance = 0.25,
  start?: number,
): { chart: Chart; markerId: string | null } {
  const cue = chart.cues.find((c) => c.id === cueId);
  if (!cue) throw new Error(`No cue ${cueId}`);
  const t = start ?? (cue.at.type === "time" ? cue.at.time + (cue.offsetSeconds ?? 0) : undefined);
  if (t === undefined) throw new Error(`Cue ${cueId} needs its compiled start to snap`);
  const marker = nearestMarker(kind === "onset" ? chart.onsets : chart.beats, t, maxDistance);
  if (!marker) return { chart, markerId: null };
  const { offsetBeats: _b, offsetSeconds: _s, ...rest } = cue;
  const snapped: Cue = { ...rest, at: { type: kind, markerId: marker.id } };
  return { chart: withCues(chart, chart.cues.map((c) => (c.id === cueId ? snapped : c))), markerId: marker.id };
}

/** Ids of cues whose start or `until` end anchors to `cueId`. */
function dependents(cues: readonly Cue[], cueId: string): string[] {
  const refers = (a: Anchor | undefined) => a?.type === "cue" && a.cueId === cueId;
  return cues.filter((c) => refers(c.at) || (c.length && "until" in c.length && refers(c.length.until))).map((c) => c.id);
}

/** Remove a cue and, transitively, every cue anchored to it, so the chart never points at a missing cue. */
export function removeCue(chart: Chart, cueId: string): Chart {
  const gone = new Set<string>();
  const queue = [cueId];
  while (queue.length) {
    const id = queue.pop()!;
    if (gone.has(id)) continue;
    gone.add(id);
    queue.push(...dependents(chart.cues, id));
  }
  return withCues(chart, chart.cues.filter((c) => !gone.has(c.id)));
}
