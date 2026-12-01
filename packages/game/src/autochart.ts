import { beatIndex, placeHit } from "@skeleton-crew/editor";
import type { Chart, Marker } from "@skeleton-crew/engine";
import type { Game } from "./game.ts";

/** An onset this far from its half-beat slot, seconds, is between slots and gets no note. */
const SLOT_TOLERANCE = 0.08;

/**
 * A playable chart from the analysis, following the game's autochart settings: one note
 * per half-beat slot with a drum hit (the strongest wins), laned by drum band, plus
 * regular holds. Nothing else lands in a lane while it holds.
 */
export function autoChart(game: Game, chart: Chart): Chart {
  const a = game.settings.autochart;
  if (!a) throw new Error("This game has no autochart settings");
  const beats = chart.beats;
  const leadIn = a.leadIn ?? 0;
  const slotTime = (half: number) => {
    const i = Math.floor(half / 2);
    const from = beats[i]!;
    const to = beats[i + 1] ?? from;
    return from.time + ((half % 2) / 2) * (to.time - from.time);
  };

  const slots = new Map<number, Marker>();
  for (const o of chart.onsets) {
    const idx = beatIndex(beats, o.time);
    if (idx === null || !o.band || !a.bandLanes[o.band]?.length) continue;
    const half = Math.round(idx * 2);
    if (half < leadIn * 2 || half >= (beats.length - 1) * 2 || Math.abs(slotTime(half) - o.time) > SLOT_TOLERANCE) continue;
    const prev = slots.get(half);
    if (!prev || o.strength > prev.strength) slots.set(half, o);
  }

  let out: Chart = { ...chart, cues: [] };
  const holds: { lane: string; from: number; to: number }[] = [];
  if (game.settings.holds && a.holdEvery && a.holdBeats && a.holdLanes?.length) {
    for (let b = a.holdFrom ?? leadIn, k = 0; b + a.holdBeats < beats.length; b += a.holdEvery, k++) {
      const lane = a.holdLanes[k % a.holdLanes.length]!;
      holds.push({ lane, from: b * 2, to: (b + a.holdBeats) * 2 });
      out = placeHit(out, game.plugin, { at: { type: "beat", markerId: beats[b]!.id }, lane, length: { beats: a.holdBeats } }).chart;
    }
  }
  const held = (lane: string, half: number) => holds.some((h) => h.lane === lane && half >= h.from && half <= h.to);

  const turn = new Map<string, number>();
  for (const half of [...slots.keys()].sort((x, y) => x - y)) {
    const band = slots.get(half)!.band!;
    const cycle = a.bandLanes[band]!;
    let lane: string | null = null;
    for (let tries = 0; tries < cycle.length && !lane; tries++) {
      const n = turn.get(band) ?? 0;
      turn.set(band, n + 1);
      if (!held(cycle[n % cycle.length]!, half)) lane = cycle[n % cycle.length]!;
    }
    if (!lane) continue;
    const at = { type: "beat" as const, markerId: beats[Math.floor(half / 2)]!.id };
    out = placeHit(out, game.plugin, { at, ...(half % 2 ? { offsetBeats: 0.5 } : {}), lane }).chart;
  }
  return out;
}
