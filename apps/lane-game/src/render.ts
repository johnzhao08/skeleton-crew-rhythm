import type { CueTimeline } from "@skeleton-crew/engine";
import { NIGHT_LANES } from "./game.ts";
import { notesAt } from "./visuals.ts";

export interface StageState {
  /** Visual song time. */
  t: number;
  timeline: CueTimeline | null;
  /** Seconds from a note appearing to reaching the judge line. */
  ahead: number;
  /** Lanes whose key is down. */
  pressed: ReadonlySet<string>;
  /** Notes already hit, which leave the lane; a held hold stays until its end. */
  cleared: ReadonlySet<string>;
  /** Latest grade and the visual time it was shown at. */
  flash: { grade: Grade; at: number } | null;
  combo: number;
}

const LANES = NIGHT_LANES.settings.lanes.map((l) => l.id);
const LANE_LABELS = NIGHT_LANES.settings.lanes.map((l) => l.label ?? l.id);
export type Grade = "perfect" | "great" | "good" | "bad" | "miss";

const COLORS = { bg: "#0b0a1f", lane: "#18163a", edge: "#3b3780", line: "#ff4fa3", tap: "#f6f4ff", hold: "#4fe3ff", key: "#ff4fa3", mute: "#9b97cc" };
const GRADE_COLOR: Record<Grade, string> = { perfect: "#ffe14f", great: "#ff4fa3", good: "#4fe3ff", bad: "#9b97cc", miss: "#5c5891" };

/** Lanes narrow toward the top, so notes come from a vanishing stage. Returns x for a lane edge at depth p (0 top, 1 judge line). */
function geometry(w: number, h: number) {
  const top = h * 0.08;
  const judge = h * 0.84;
  const bottomWidth = Math.min(w * 0.92, 7 * 120);
  const topWidth = bottomWidth * 0.28;
  // Notes speed up as they near the line, like a track running toward the player.
  const y = (p: number) => top + (judge - top) * p * p;
  const width = (yy: number) => topWidth + ((yy - top) / (judge - top)) * (bottomWidth - topWidth);
  const x = (edge: number, yy: number) => w / 2 + (edge / 7 - 0.5) * width(yy);
  return { top, judge, y, x };
}

export function drawStage(canvas: HTMLCanvasElement, s: StageState): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = COLORS.bg;
  g.fillRect(0, 0, w, h);
  const { top, judge, y, x } = geometry(w, h);
  const quad = (l: number, r: number, y0: number, y1: number) => {
    g.beginPath();
    g.moveTo(x(l, y0), y0);
    g.lineTo(x(r, y0), y0);
    g.lineTo(x(r, y1), y1);
    g.lineTo(x(l, y1), y1);
    g.closePath();
  };

  // Lanes, lit while their key is down.
  LANES.forEach((lane, i) => {
    quad(i, i + 1, top, judge);
    g.fillStyle = s.pressed.has(lane) ? "#2a2660" : COLORS.lane;
    g.strokeStyle = COLORS.edge;
    g.fill();
    g.stroke();
  });

  // Notes: holds as bands from head to tail, taps as bars.
  if (s.timeline) {
    for (const n of notesAt(s.timeline, s.t, s.ahead)) {
      if (s.cleared.has(n.id) && !n.hold) continue;
      const i = LANES.indexOf(n.lane);
      if (i < 0) continue;
      const yh = y(n.head);
      if (n.hold) {
        quad(i + 0.12, i + 0.88, y(n.tail), yh);
        g.fillStyle = "rgba(79, 227, 255, 0.35)";
        g.fill();
      }
      const t = Math.max(4, 14 * n.head);
      quad(i + 0.06, i + 0.94, yh - t / 2, yh + t / 2);
      g.fillStyle = n.hold ? COLORS.hold : COLORS.tap;
      g.fill();
    }
  }

  // Judge line and key labels.
  g.fillStyle = COLORS.line;
  g.fillRect(x(0, judge), judge - 2, x(7, judge) - x(0, judge), 4);
  g.font = "700 15px system-ui, sans-serif";
  g.textAlign = "center";
  LANES.forEach((lane, i) => {
    g.fillStyle = s.pressed.has(lane) ? COLORS.key : COLORS.mute;
    g.fillText(LANE_LABELS[i]!, (x(i, judge) + x(i + 1, judge)) / 2, judge + 30);
  });

  // Grade and combo, fading 0.5 s after each grade.
  const age = s.flash ? s.t - s.flash.at : Infinity;
  if (s.flash && age >= 0 && age < 0.5) {
    g.globalAlpha = 1 - age / 0.5;
    g.fillStyle = GRADE_COLOR[s.flash.grade];
    g.font = `900 ${Math.round(34 + 8 * (1 - age / 0.5))}px system-ui, sans-serif`;
    g.fillText(s.flash.grade.toUpperCase(), w / 2, judge - h * 0.22);
    g.globalAlpha = 1;
  }
  if (s.combo >= 2) {
    g.fillStyle = COLORS.tap;
    g.font = "900 56px system-ui, sans-serif";
    g.fillText(String(s.combo), w / 2, judge - h * 0.34);
    g.fillStyle = COLORS.mute;
    g.font = "700 13px system-ui, sans-serif";
    g.fillText("COMBO", w / 2, judge - h * 0.34 + 22);
  }
}
