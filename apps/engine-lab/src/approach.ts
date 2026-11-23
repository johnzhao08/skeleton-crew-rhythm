import { DEFAULT_WINDOWS, type BeatGrid, type CompiledCue, type Judgement, type JudgeWindows } from "@skeleton-crew/engine";

/** What the approach lane shows. Every field is in song time, so the drawing is a pure function of `t`. */
export interface ApproachView {
  /** Visual song time (heard time plus the player's visual offset). */
  t: number;
  /** Judged cues. Each one gets an approach note automatically; no warn cue is needed. */
  targets: readonly CompiledCue[];
  /** Beat grid. When present, notes move at a constant speed in beats, so their spacing follows the tempo. */
  grid: BeatGrid | null;
  /** How far ahead the lane shows, in beats (or half-seconds without a grid). */
  leadBeats: number;
  /** Judgements of the current or last run, by target id. */
  judgements?: ReadonlyMap<string, Judgement>;
  /** Calibrated song times of the presses in the current or last run. */
  presses?: readonly number[];
  windows?: JudgeWindows;
}

const VERDICT_COLOR: Record<Judgement["verdict"], string> = {
  "on-time": "#3fcf8e",
  early: "#f2b33d",
  late: "#f2b33d",
  miss: "#e5484d",
};

/**
 * Draw a note lane in `rect`: notes travel from the right edge to the hit line
 * and arrive exactly at their cue time. The shaded band around the hit line is
 * the judgement window converted to distance at the current tempo, so it
 * narrows as the tempo slows down.
 */
export function drawApproach(g: CanvasRenderingContext2D, rect: { x: number; y: number; w: number; h: number }, v: ApproachView, dpr: number): void {
  const windows = v.windows ?? DEFAULT_WINDOWS;
  const lead = Math.max(0.25, v.leadBeats);
  const hitX = rect.x + rect.w * 0.14;
  const span = rect.x + rect.w - hitX;
  const past = (hitX - rect.x) / span; // fraction of the lead shown behind the hit line
  const pos = (time: number): number => {
    const u = v.grid ? (v.grid.beatAt(time) - v.grid.beatAt(v.t)) / lead : (time - v.t) / (lead * 0.5);
    return hitX + u * span;
  };
  const visible = (x: number) => x >= rect.x - 20 * dpr && x <= rect.x + rect.w + 20 * dpr;
  const midY = rect.y + rect.h / 2;

  g.save();
  g.beginPath();
  g.rect(rect.x, rect.y, rect.w, rect.h);
  g.clip();
  g.fillStyle = "#14141c";
  g.fillRect(rect.x, rect.y, rect.w, rect.h);

  // Beat and bar lines.
  if (v.grid) {
    const b0 = Math.floor(v.grid.beatAt(v.t) - lead * past) - 1;
    const b1 = Math.ceil(v.grid.beatAt(v.t) + lead) + 1;
    for (let b = b0; b <= b1; b++) {
      const x = pos(v.grid.timeAt(b));
      if (!visible(x)) continue;
      const bar = ((b % 4) + 4) % 4 === 0;
      g.fillStyle = bar ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.08)";
      g.fillRect(Math.round(x), rect.y, Math.max(1, (bar ? 2 : 1) * dpr), rect.h);
    }
  }

  // Judgement windows around the hit line.
  const band = (half: number, color: string) => {
    const x0 = pos(v.t - half);
    const x1 = pos(v.t + half);
    g.fillStyle = color;
    g.fillRect(x0, rect.y, x1 - x0, rect.h);
  };
  band(windows.hit, "rgba(242,179,61,0.13)");
  band(windows.onTime, "rgba(63,207,142,0.2)");
  g.fillStyle = "#e8e8ee";
  g.fillRect(hitX - dpr, rect.y, 2 * dpr, rect.h);

  // Presses: thin ticks where each input landed in song time.
  g.fillStyle = "rgba(255,255,255,0.85)";
  for (const p of v.presses ?? []) {
    const x = pos(p);
    if (visible(x)) g.fillRect(x - 0.5 * dpr, rect.y + rect.h * 0.12, dpr, rect.h * 0.76);
  }

  // Notes.
  const r = Math.min(rect.h * 0.26, 14 * dpr);
  for (const cue of v.targets) {
    const x = pos(cue.start);
    if (!visible(x)) continue;
    const j = v.judgements?.get(cue.id);
    if (j && j.inputTime !== null) {
      // Error bar from the note to the press that hit it.
      const px = pos(j.inputTime);
      g.strokeStyle = VERDICT_COLOR[j.verdict];
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.moveTo(x, midY);
      g.lineTo(px, midY);
      g.stroke();
    }
    const color = j ? VERDICT_COLOR[j.verdict] : cue.kind === "slam" ? "#ff8a3d" : "#c9b8ff";
    const arriving = cue.start >= v.t ? Math.max(0, 1 - (x - hitX) / (span * 0.25)) : 0;
    const rr = r * (1 + 0.25 * arriving);
    g.beginPath();
    g.moveTo(x, midY - rr);
    g.lineTo(x + rr, midY);
    g.lineTo(x, midY + rr);
    g.lineTo(x - rr, midY);
    g.closePath();
    if (j?.verdict === "miss") {
      g.strokeStyle = color;
      g.lineWidth = 2 * dpr;
      g.stroke();
    } else {
      g.fillStyle = color;
      g.globalAlpha = j ? 0.9 : 1;
      g.fill();
      g.globalAlpha = 1;
    }
  }

  g.fillStyle = "#9898a3";
  g.font = `${10 * dpr}px ui-monospace, monospace`;
  const label = v.grid ? `approach · ${lead} beats` : `approach · ${(lead * 0.5).toFixed(1)} s (no beat grid)`;
  g.textAlign = "right";
  g.fillText(label, rect.x + rect.w - 6 * dpr, rect.y + rect.h - 6 * dpr);
  g.restore();
}
