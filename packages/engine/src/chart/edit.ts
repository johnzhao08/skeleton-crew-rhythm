import type { CompiledChart } from "./compile.ts";
import type { Anchor, Cue } from "./types.ts";

/** Song time of an anchor in a compiled chart; throws when it cannot be resolved. */
function anchorTime(a: Anchor, compiled: CompiledChart): number {
  switch (a.type) {
    case "time":
      return a.time;
    case "onset":
    case "beat": {
      const list = a.type === "onset" ? compiled.chart.onsets : compiled.chart.beats;
      const m = list.find((x) => x.id === a.markerId && x.kind === a.type);
      if (!m) throw new Error(`No ${a.type} marker ${a.markerId} in the chart`);
      return m.time;
    }
    case "bar": {
      if (!compiled.bars) throw new Error(`Cue anchors to bar ${a.bar} but the chart has no meter`);
      return compiled.bars.timeAt(a.bar, a.beat ?? 1);
    }
    case "cue": {
      const c = compiled.byId.get(a.cueId);
      if (!c) throw new Error(`No compiled cue ${a.cueId} in the chart`);
      return a.edge === "end" ? c.end : c.start;
    }
  }
}

/**
 * Move a cue to start at `newStart` while keeping its anchor. Beat offsets stay
 * in beats (so the cue follows tempo edits); otherwise the seconds offset changes.
 * With `subdivision` n, a beat offset is rounded to the nearest 1/n beat.
 */
export function reanchor(cue: Cue, newStart: number, compiled: CompiledChart, options: { subdivision?: number } = {}): Cue {
  const anchor = anchorTime(cue.at, compiled);
  const grid = compiled.grid;
  const out: Cue = { ...cue };

  if (cue.offsetBeats && grid) {
    let beats = grid.beatAt(newStart - (cue.offsetSeconds ?? 0)) - grid.beatAt(anchor);
    const n = options.subdivision;
    if (n) beats = Math.round(beats * n) / n;
    out.offsetBeats = beats;
    return out;
  }

  if (cue.offsetBeats && !grid) throw new Error(`Cue ${cue.id} uses beat offsets but the chart has no beat grid`);
  const offsetSeconds = newStart - anchor;
  if (offsetSeconds === 0 && cue.offsetSeconds === undefined) delete out.offsetSeconds;
  else out.offsetSeconds = offsetSeconds;
  return out;
}
