// Night Lanes' judge-line effects and HUD text: bursts, receptors, the hit-error bar, combo,
// judgement and countdown. Like the rest of the stage, each is a function of visual song time.
import type { BeatGrid, CueTimeline } from "@skeleton-crew/engine";
import { NIGHT_LANES } from "./game.ts";
import { CENTRE, DISPLAY, PALETTE, rgba, type Geometry } from "./layers.ts";
import { burstsAt, comboView, countdownAt, errorTicks, judgementPop, punch, type Grade } from "./visuals.ts";

export interface Beam {
  downAt: number | null;
  upAt: number | null;
}

export interface Hit {
  lane: string;
  at: number;
  grade: Grade;
  errorMs: number;
}

export interface StageState {
  /** Visual song time. */
  t: number;
  /** Null hides the notes (title and results screens). */
  timeline: CueTimeline | null;
  /** Seconds from a note appearing to reaching the judge line. */
  ahead: number;
  /** Lanes whose key is down. */
  pressed: ReadonlySet<string>;
  /** Notes already hit, which leave the lane; a held hold stays until its end. */
  cleared: ReadonlySet<string>;
  /** Press and release times per lane, in visual song time. */
  beams: Readonly<Record<string, Beam>>;
  /** Recent judged hits, for bursts and the hit-error bar. */
  hits: readonly Hit[];
  /** Latest grade, its signed error and the visual time it was shown at. */
  flash: { grade: Grade; at: number; errorMs: number } | null;
  combo: number;
  /** Time of the latest combo increment. */
  comboAt: number;
  /** The combo that just broke and when, so it can drop away. */
  comboBreak: { combo: number; at: number } | null;
  grid: BeatGrid | null;
  /** When the first note appears; null outside a scored run (no countdown). */
  go: number | null;
  reduced: boolean;
}

export const LANES = NIGHT_LANES.settings.lanes.map((l) => l.id);
export const LANE_LABELS = NIGHT_LANES.settings.lanes.map((l) => l.label ?? l.id);
export const PERFECT_MS = NIGHT_LANES.settings.grades[0]!.withinMs;
export const WINDOWS = NIGHT_LANES.settings.grades.map((g) => g.withinMs);
export const LIMIT_MS = WINDOWS[WINDOWS.length - 1]!;

/** Read from the live palette on every access, so it follows the theme. */
export const GRADE_COLOR: Readonly<Record<Grade, string>> = {
  get perfect() { return PALETTE.gold; }, get great() { return PALETTE.pink; }, get good() { return PALETTE.cyan; },
  get bad() { return PALETTE.bad; }, get miss() { return PALETTE.miss; },
};

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const easeOut = (p: number) => 1 - (1 - p) * (1 - p);

const SPARKS = [-1.1, -0.45, 0.45, 1.1];
const FLARE_STEPS = 256;
const flares = new Map<string, HTMLCanvasElement>();

/** A burst's vertical flare in one colour, 0.7 alpha at the bottom fading to 0 at the top, drawn once.
 *  A frame stretches it to the flare's size and fades it with globalAlpha. */
function flareSprite(color: string): HTMLCanvasElement {
  let strip = flares.get(color);
  if (strip) return strip;
  strip = document.createElement("canvas");
  strip.width = 1;
  strip.height = FLARE_STEPS;
  const c = strip.getContext("2d")!;
  const grad = c.createLinearGradient(0, FLARE_STEPS, 0, 0);
  grad.addColorStop(0, rgba(color, 0.7));
  grad.addColorStop(1, rgba(color, 0));
  c.fillStyle = grad;
  c.fillRect(0, 0, 1, FLARE_STEPS);
  flares.set(color, strip);
  return strip;
}

export function drawBursts(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const bursts = burstsAt(s.hits, s.t);
  if (!bursts.length) return;
  c.globalCompositeOperation = "lighter";
  for (const b of bursts) {
    const i = LANES.indexOf(b.lane);
    if (i < 0) continue;
    const color = GRADE_COLOR[b.grade];
    const p = b.progress;
    const e = easeOut(p);
    const fade = 1 - p;
    const lw = g.x(i + 1, g.judge) - g.x(i, g.judge);
    const cx = g.x(i + 0.5, g.judge);
    const big = b.grade === "perfect" ? 1.15 : 1;
    // Flat ring on the floor.
    c.strokeStyle = rgba(color, 0.9 * fade);
    c.lineWidth = 1 + 3 * fade;
    c.beginPath();
    const rx = lw * (0.35 + 0.7 * e) * big;
    c.ellipse(cx, g.judge, rx, rx * 0.26, 0, 0, Math.PI * 2);
    c.stroke();
    // Short vertical flare.
    const fh = g.u * 0.17 * (1 - 0.35 * p) * big;
    const fw = lw * 0.75 * (1 - 0.6 * p);
    c.globalAlpha = fade;
    c.drawImage(flareSprite(color), cx - fw / 2, g.judge - fh, fw, fh);
    c.globalAlpha = 1;
    // Four sparks flying up and out.
    c.fillStyle = rgba(color, fade);
    const size = 2 + 3 * fade;
    for (const k of SPARKS) {
      const d = lw * (0.15 + 0.95 * e) * big;
      const sx = cx + Math.sin(k) * d;
      const sy = g.judge - Math.cos(k) * d * 0.9;
      c.fillRect(sx - size / 2, sy - size / 2, size, size);
    }
  }
  c.globalCompositeOperation = "source-over";
}

export function drawReceptors(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const y0 = g.judge + g.u * 0.018;
  const ch = g.u * 0.058;
  LANES.forEach((lane, i) => {
    const l = g.x(i, g.judge);
    const lw = g.x(i + 1, g.judge) - l;
    const down = s.pressed.has(lane);
    const x = l + lw * 0.08;
    const cw = lw * 0.84;
    const y = y0 + (down ? 2 : 0);
    c.beginPath();
    c.roundRect(x, y, cw, ch, Math.min(8, ch * 0.18));
    c.fillStyle = down ? PALETTE.pink : PALETTE.laneAlt;
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = down ? rgba(PALETTE.bone, 0.6) : PALETTE.divider;
    c.stroke();
    if (!down) {
      // A lit top edge reads as the face of a key.
      c.fillStyle = rgba(PALETTE.bone, 0.08);
      c.fillRect(x + 3, y + 2, cw - 6, 2);
    }
    const ink = down ? PALETTE.ink : i === CENTRE ? PALETTE.gold : PALETTE.bone;
    const cx = x + cw / 2;
    const cy = y + ch / 2;
    if (i === CENTRE) {
      // The Space key: a drawn space-bar mark, not a glyph.
      const half = Math.min(cw * 0.26, ch * 0.5);
      c.strokeStyle = ink;
      c.lineWidth = Math.max(2, ch * 0.06);
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(cx - half, cy - ch * 0.1);
      c.lineTo(cx - half, cy + ch * 0.1);
      c.lineTo(cx + half, cy + ch * 0.1);
      c.lineTo(cx + half, cy - ch * 0.1);
      c.stroke();
      c.lineCap = "butt";
    } else {
      c.fillStyle = ink;
      c.font = `800 ${Math.round(ch * 0.5)}px ${DISPLAY}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(LANE_LABELS[i]!, cx, cy + 1);
    }
  });
  c.textBaseline = "alphabetic";
}

/** The hit-error bar's window bands, widest first: BAD, GOOD, GREAT, PERFECT. */
const bands = (): readonly (readonly [number, string])[] => [
  [LIMIT_MS, rgba(PALETTE.bad, 0.35)],
  [WINDOWS[2]!, rgba(PALETTE.cyan, 0.55)],
  [WINDOWS[1]!, rgba(PALETTE.pink, 0.7)],
  [WINDOWS[0]!, rgba(PALETTE.gold, 0.9)],
];

export function drawErrorBar(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const cx = g.w / 2;
  const yy = g.judge + g.u * 0.118;
  const half = g.u * (120 / 900);
  for (const [ms, color] of bands()) {
    const bw = (ms / LIMIT_MS) * half;
    c.fillStyle = color;
    c.fillRect(cx - bw, yy - 2, bw * 2, 4);
  }
  for (const k of errorTicks(s.hits, s.t, LIMIT_MS)) {
    c.fillStyle = rgba(PALETTE.bone, 0.9 * k.alpha);
    c.fillRect(cx + k.x * half - 1, yy - 8, 2, 16);
  }
  c.fillStyle = PALETTE.bone;
  c.fillRect(cx - 1, yy - 11, 2, 22);
  c.font = `600 ${Math.max(10, Math.round(g.u * 0.013))}px ${DISPLAY}`;
  c.fillStyle = PALETTE.mute;
  c.textBaseline = "middle";
  c.textAlign = "right";
  c.fillText("EARLY", cx - half - 10, yy);
  c.textAlign = "left";
  c.fillText("LATE", cx + half + 10, yy);
  c.textBaseline = "alphabetic";
}

/** Text drawn with a dark outline under it, so it reads over notes and beams. */
function outlined(c: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, outline: number): void {
  c.lineJoin = "round";
  c.lineWidth = outline;
  c.strokeStyle = rgba(PALETTE.ground, 0.85);
  c.strokeText(text, x, y);
  c.fillStyle = fill;
  c.fillText(text, x, y);
}

/** Reduced motion: no scale pops. */
const calm = (s: StageState, scale: number) => (s.reduced ? 1 : scale);

export function drawCombo(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const yy = g.judge - (g.judge - g.top) * 0.4;
  const size = Math.round(g.u * 0.12);
  c.textAlign = "center";
  if (s.comboBreak) {
    const p = (s.t - s.comboBreak.at) / 0.35;
    if (p >= 0 && p < 1) {
      c.globalAlpha = 0.7 * (1 - p);
      c.font = `800 ${size}px ${DISPLAY}`;
      outlined(c, String(s.comboBreak.combo), g.w / 2, yy + (s.reduced ? 0 : p * g.u * 0.07), PALETTE.miss, 6);
      c.globalAlpha = 1;
    }
  }
  const v = comboView(s.combo, s.comboAt, s.t);
  if (!v) return;
  const scale = calm(s, v.scale);
  c.save();
  c.translate(g.w / 2, yy);
  c.scale(scale, scale);
  c.font = `800 ${size}px ${DISPLAY}`;
  outlined(c, String(v.combo), 0, 0, v.milestone ? PALETTE.gold : PALETTE.bone, 7);
  c.restore();
  c.font = `600 ${Math.round(g.u * 0.022)}px ${DISPLAY}`;
  c.letterSpacing = `${Math.round(g.u * 0.008)}px`;
  outlined(c, "COMBO", g.w / 2 + g.u * 0.004, yy + g.u * 0.036, v.milestone ? PALETTE.gold : PALETTE.mute, 4);
  c.letterSpacing = "0px";
}

const SKEW = Math.tan((-10 * Math.PI) / 180);

export function drawJudgement(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const pop = judgementPop(s.flash, s.t, PERFECT_MS);
  if (!pop) return;
  const yy = g.judge - (g.judge - g.top) * 0.19;
  const scale = calm(s, pop.scale);
  c.save();
  c.globalAlpha = pop.alpha;
  c.translate(g.w / 2, yy);
  c.scale(scale, scale);
  c.transform(1, 0, SKEW, 1, 0, 0);
  c.textAlign = "center";
  c.font = `800 ${Math.round(g.u * 0.068)}px ${DISPLAY}`;
  c.letterSpacing = `${Math.round(g.u * 0.004)}px`;
  outlined(c, pop.grade.toUpperCase(), 0, 0, GRADE_COLOR[pop.grade], 7);
  if (pop.timing) {
    c.font = `800 ${Math.round(g.u * 0.022)}px ${DISPLAY}`;
    c.letterSpacing = `${Math.round(g.u * 0.006)}px`;
    outlined(c, pop.timing, 0, g.u * 0.034, pop.timing === "FAST" ? PALETTE.cyan : PALETTE.pink, 4);
  }
  c.letterSpacing = "0px";
  c.restore();
}

export function drawCountdown(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  if (s.go === null) return;
  const view = countdownAt(s.grid, s.go, s.t);
  if (!view) return;
  const go = view.label === "GO";
  const yy = g.top + (g.judge - g.top) * 0.46;
  const life = go ? 0.6 : 0.45;
  const alpha = clamp01(1 - Math.max(0, view.age - life * 0.55) / (life * 0.45));
  const color = go ? PALETTE.pink : PALETTE.bone;
  // A thin ring opening out behind the count.
  if (!s.reduced) {
    const p = clamp01(view.age / life);
    c.strokeStyle = rgba(color, 0.5 * (1 - p));
    c.lineWidth = 2;
    c.beginPath();
    c.arc(g.w / 2, yy - g.u * 0.07, g.u * (0.09 + 0.12 * easeOut(p)), 0, Math.PI * 2);
    c.stroke();
  }
  c.save();
  c.globalAlpha = alpha;
  c.translate(g.w / 2, yy);
  const scale = calm(s, punch(view.age, 1.5, 0.15));
  c.scale(scale, scale);
  if (go) c.transform(1, 0, SKEW, 1, 0, 0);
  c.textAlign = "center";
  c.font = `800 ${Math.round(g.u * 0.2)}px ${DISPLAY}`;
  outlined(c, view.label, 0, 0, color, 10);
  c.restore();
}
