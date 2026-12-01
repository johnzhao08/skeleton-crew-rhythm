// Night Lanes' canvas stage. Everything here is a function of visual song time `t` and of
// events stamped with it, so a late frame or a seek draws the same picture.
import type { BeatGrid, CueTimeline } from "@skeleton-crew/engine";
import { CENTRE, LANE_COUNT, PALETTE, geometry, layers, moon, quad, rgba, type Geometry } from "./layers.ts";
import { drawBursts, drawCombo, drawCountdown, drawErrorBar, drawJudgement, drawReceptors, GRADE_COLOR, LANES, clamp01, type StageState } from "./stage-hud.ts";
import { beamAlpha, notesAt } from "./visuals.ts";

export type { Grade } from "./visuals.ts";
export type { Beam, Hit, StageState } from "./stage-hud.ts";
export { GRADE_COLOR };

export function drawStage(canvas: HTMLCanvasElement, s: StageState): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d")!;
  const g = geometry(w, h);
  const cached = layers(g, dpr);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(cached.sky, 0, 0);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMoon(c, g, s);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(cached.highway, 0, 0);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);

  drawBeatRings(c, g, s);
  drawBeams(c, g, s);
  if (s.timeline) drawNotes(c, g, s, s.timeline);
  drawBursts(c, g, s);
  drawReceptors(c, g, s);
  drawErrorBar(c, g, s);
  drawCombo(c, g, s);
  drawJudgement(c, g, s);
  drawCountdown(c, g, s);
}

/** Seconds since the latest beat, or Infinity without a grid. */
function sinceBeat(grid: BeatGrid | null, t: number): number {
  if (!grid) return Infinity;
  return t - grid.timeAt(Math.floor(grid.beatAt(t)));
}

function drawMoon(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const m = moon(g);
  const pulse = s.reduced ? 0 : Math.exp(-sinceBeat(s.grid, s.t) * 7);
  const r = m.r * (1 + 0.035 * pulse);
  c.globalCompositeOperation = "lighter";
  const halo = c.createRadialGradient(m.x, m.y, r * 0.9, m.x, m.y, r * 2.3);
  halo.addColorStop(0, rgba(PALETTE.bone, 0.07 + 0.05 * pulse));
  halo.addColorStop(1, rgba(PALETTE.bone, 0));
  c.fillStyle = halo;
  c.fillRect(m.x - r * 2.3, m.y - r * 2.3, r * 4.6, r * 4.6);
  const disc = c.createRadialGradient(m.x - r * 0.25, m.y - r * 0.3, r * 0.1, m.x, m.y, r);
  disc.addColorStop(0, rgba(PALETTE.bone, 0.2 + 0.04 * pulse));
  disc.addColorStop(1, rgba(PALETTE.bone, 0.1 + 0.03 * pulse));
  c.fillStyle = disc;
  c.beginPath();
  c.arc(m.x, m.y, r, 0, Math.PI * 2);
  c.fill();
  c.globalCompositeOperation = "source-over";
}

/** Thin lines that ride down the highway on every beat, so the floor scrolls with the music. */
function drawBeatRings(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  if (!s.grid || !s.timeline) return;
  const first = Math.ceil(s.grid.beatAt(s.t));
  c.globalCompositeOperation = "lighter";
  for (let b = first; ; b++) {
    const tb = s.grid.timeAt(b);
    if (tb - s.t > s.ahead) break;
    const p = 1 - (tb - s.t) / s.ahead;
    const yy = g.y(p);
    const bar = b % 4 === 0;
    c.strokeStyle = bar ? rgba(PALETTE.pink, 0.1 + 0.22 * p) : rgba(PALETTE.bone, 0.03 + 0.08 * p);
    c.lineWidth = Math.max(1, (bar ? 2.5 : 1.5) * p);
    c.beginPath();
    c.moveTo(g.x(0, yy), yy);
    c.lineTo(g.x(LANE_COUNT, yy), yy);
    c.stroke();
  }
  c.globalCompositeOperation = "source-over";
}

/** A column of light up each held lane, fading after release. */
function drawBeams(c: CanvasRenderingContext2D, g: Geometry, s: StageState): void {
  const yTop = g.y(0.42);
  c.globalCompositeOperation = "lighter";
  LANES.forEach((lane, i) => {
    const a = beamAlpha(s.beams[lane] ?? { downAt: null, upAt: null }, s.t);
    if (a <= 0) return;
    const color = i === CENTRE ? PALETTE.gold : PALETTE.pink;
    const grad = c.createLinearGradient(0, g.judge, 0, yTop);
    grad.addColorStop(0, rgba(color, 0.55 * a));
    grad.addColorStop(0.35, rgba(color, 0.18 * a));
    grad.addColorStop(1, rgba(color, 0));
    c.fillStyle = grad;
    quad(c, g, i + 0.04, i + 0.96, yTop, g.judge);
    c.fill();
  });
  c.globalCompositeOperation = "source-over";
}

function bar(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  c.beginPath();
  c.roundRect(x, y - h / 2, w, h, Math.min(h / 2, 6));
}

/** One note head: a thick rounded bar with a coloured rim and a bright core. */
function noteHead(c: CanvasRenderingContext2D, g: Geometry, i: number, yy: number, rim: string, core: string, alpha: number): void {
  const l = g.x(i + 0.05, yy);
  const r = g.x(i + 0.95, yy);
  const scale = g.width(yy) / g.near;
  const th = Math.max(3, g.u * 0.034 * scale);
  c.globalAlpha = alpha;
  c.fillStyle = rim;
  bar(c, l, yy, r - l, th);
  c.fill();
  const inset = Math.max(1, th * 0.22);
  c.fillStyle = core;
  bar(c, l + inset * 1.4, yy, r - l - inset * 2.8, th - inset * 2);
  c.fill();
  c.globalAlpha = 1;
}

function drawNotes(c: CanvasRenderingContext2D, g: Geometry, s: StageState, timeline: CueTimeline): void {
  const notes = notesAt(timeline, s.t, s.ahead);
  // Holds first, so tap heads always sit on top of hold bodies.
  for (const pass of [true, false]) {
    for (const n of notes) {
      if (n.hold !== pass) continue;
      if (s.cleared.has(n.id) && !n.hold) continue;
      const i = LANES.indexOf(n.lane);
      if (i < 0) continue;
      const fadeIn = clamp01(n.head * 4);
      const yh = g.y(n.head);
      const passed = n.head >= 1;
      if (n.hold) {
        const held = passed && s.cleared.has(n.id) && s.pressed.has(n.lane);
        const dead = passed && !held;
        const yt = g.y(n.tail);
        const a = fadeIn * (dead ? 0.45 : 1);
        quad(c, g, i + 0.18, i + 0.82, yt, yh);
        c.fillStyle = rgba(PALETTE.cyan, (held ? 0.42 : 0.22) * a);
        c.fill();
        if (held) {
          c.globalCompositeOperation = "lighter";
          const glow = c.createLinearGradient(0, yh, 0, yt);
          glow.addColorStop(0, rgba(PALETTE.cyan, 0.45));
          glow.addColorStop(1, rgba(PALETTE.cyan, 0.08));
          c.fillStyle = glow;
          quad(c, g, i + 0.18, i + 0.82, yt, yh);
          c.fill();
          c.globalCompositeOperation = "source-over";
        }
        c.strokeStyle = rgba(PALETTE.cyan, 0.7 * a);
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(g.x(i + 0.18, yt), yt);
        c.lineTo(g.x(i + 0.18, yh), yh);
        c.moveTo(g.x(i + 0.82, yt), yt);
        c.lineTo(g.x(i + 0.82, yh), yh);
        c.stroke();
        // End cap.
        const cl = g.x(i + 0.14, yt);
        const cr = g.x(i + 0.86, yt);
        c.globalAlpha = clamp01(n.tail * 4) * (dead ? 0.45 : 1);
        c.fillStyle = PALETTE.cyan;
        bar(c, cl, yt, cr - cl, Math.max(2, g.u * 0.014 * (g.width(yt) / g.near)));
        c.fill();
        c.globalAlpha = 1;
        noteHead(c, g, i, yh, PALETTE.cyan, held ? PALETTE.bone : "#c8f6ff", a);
      } else {
        noteHead(c, g, i, yh, i === CENTRE ? PALETTE.gold : PALETTE.cyan, PALETTE.bone, fadeIn * (passed ? 0.5 : 1));
      }
    }
  }
}

