import { beatIndex, placeHit } from "@skeleton-crew/editor";
import type { Chart, Marker } from "@skeleton-crew/engine";
import { LANE_PLUGIN, type Lane } from "./lanes.ts";

/** Lanes each drum band cycles through: kicks in the middle, snares inside, hats on the outside. */
const BAND_LANES: Readonly<Record<NonNullable<Marker["band"]>, readonly Lane[]>> = {
  low: ["l4", "l3", "l5"],
  mid: ["l2", "l6"],
  high: ["l1", "l7"],
};
/** An onset this far from its half-beat slot, seconds, is between slots and gets no note. */
const SLOT_TOLERANCE = 0.08;
/** A hold every HOLD_EVERY beats from beat HOLD_FROM, HOLD_BEATS long, alternating the snare lanes. */
const HOLD_FROM = 8;
const HOLD_EVERY = 16;
const HOLD_BEATS = 4;
/** Beats left empty at the start. */
const LEAD_IN = 2;

/**
 * A playable chart from the analysis: one note per half-beat slot that has a drum hit
 * (the strongest one wins), laned by drum band, plus regular holds. Nothing else lands
 * in a lane while it holds. This is how the bundled chart was made.
 */
export function autoChart(chart: Chart): Chart {
  const beats = chart.beats;
  const slotTime = (half: number) => {
    const i = Math.floor(half / 2);
    const a = beats[i]!;
    const b = beats[i + 1] ?? a;
    return a.time + ((half % 2) / 2) * (b.time - a.time);
  };

  // Strongest drum onset per half-beat slot.
  const slots = new Map<number, Marker>();
  for (const o of chart.onsets) {
    const idx = beatIndex(beats, o.time);
    if (idx === null || !o.band) continue;
    const half = Math.round(idx * 2);
    if (half < LEAD_IN * 2 || half >= (beats.length - 1) * 2 || Math.abs(slotTime(half) - o.time) > SLOT_TOLERANCE) continue;
    const prev = slots.get(half);
    if (!prev || o.strength > prev.strength) slots.set(half, o);
  }

  let out: Chart = { ...chart, cues: [] };
  const holds: { lane: Lane; from: number; to: number }[] = [];
  for (let b = HOLD_FROM, k = 0; b + HOLD_BEATS < beats.length; b += HOLD_EVERY, k++) {
    const lane = k % 2 ? "l6" : "l2";
    holds.push({ lane, from: b * 2, to: (b + HOLD_BEATS) * 2 });
    out = placeHit(out, LANE_PLUGIN, { at: { type: "beat", markerId: beats[b]!.id }, lane, length: { beats: HOLD_BEATS } }).chart;
  }
  const held = (lane: Lane, half: number) => holds.some((h) => h.lane === lane && half >= h.from && half <= h.to);

  const turn: Record<string, number> = { low: 0, mid: 0, high: 0 };
  for (const half of [...slots.keys()].sort((a, b) => a - b)) {
    const band = slots.get(half)!.band!;
    const cycle = BAND_LANES[band];
    // The next lane in the band's cycle that is not holding.
    let lane: Lane | null = null;
    for (let tries = 0; tries < cycle.length && !lane; tries++) {
      const l = cycle[turn[band]!++ % cycle.length]!;
      if (!held(l, half)) lane = l;
    }
    if (!lane) continue;
    const at = { type: "beat" as const, markerId: beats[Math.floor(half / 2)]!.id };
    out = placeHit(out, LANE_PLUGIN, { at, ...(half % 2 ? { offsetBeats: 0.5 } : {}), lane }).chart;
  }
  return out;
}
