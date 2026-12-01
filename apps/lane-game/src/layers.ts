// The Night Lanes stage's palette, perspective geometry and the two static layers (sky and
// highway). The static layers are drawn once per canvas size into offscreen canvases, so a
// frame only blits them and spends its time on what moves with the song.

export const PALETTE = {
  ground: "#07061a",
  sky: "#120f33",
  lane: "#100e2c",
  laneAlt: "#141238",
  divider: "#2b2766",
  pink: "#ff4fa3",
  cyan: "#4fe3ff",
  gold: "#ffd84f",
  bone: "#f6f4ff",
  mute: "#9b97cc",
  bad: "#8a86c4",
  miss: "#ff5b6e",
} as const;

export const DISPLAY = '"Saira Condensed", "Arial Narrow", sans-serif';
export const UI = 'Saira, system-ui, sans-serif';

/** Index of the centre (Space) lane. */
export const CENTRE = 3;
export const LANE_COUNT = 7;

export interface Geometry {
  w: number;
  h: number;
  /** min(w, h): every size scales from it. */
  u: number;
  /** y of the far end of the highway. */
  top: number;
  /** y of the judge line. */
  judge: number;
  /** y at depth p (0 far end, 1 judge line); notes speed up as they near the line. */
  y(p: number): number;
  /** x of lane edge `edge` (0..7) at height y. */
  x(edge: number, y: number): number;
  /** Highway width at height y. */
  width(y: number): number;
  /** Width at the judge line. */
  near: number;
}

export function geometry(w: number, h: number): Geometry {
  const u = Math.min(w, h);
  const top = h * 0.18;
  const judge = h - u * 0.21;
  const near = Math.min(w * 0.94, u * 0.95);
  const far = near * 0.26;
  const width = (yy: number) => far + ((yy - top) / (judge - top)) * (near - far);
  return {
    w, h, u, top, judge, near, width,
    y: (p) => top + (judge - top) * p * p,
    x: (edge, yy) => w / 2 + (edge / LANE_COUNT - 0.5) * width(yy),
  };
}

/** Moon centre and resting radius, behind the far end of the highway. */
export function moon(g: Geometry): { x: number; y: number; r: number } {
  return { x: g.w / 2, y: g.top - g.u * 0.02, r: g.u * 0.12 };
}

export function quad(c: CanvasRenderingContext2D, g: Geometry, l: number, r: number, y0: number, y1: number): void {
  c.beginPath();
  c.moveTo(g.x(l, y0), y0);
  c.lineTo(g.x(r, y0), y0);
  c.lineTo(g.x(r, y1), y1);
  c.lineTo(g.x(l, y1), y1);
  c.closePath();
}

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export interface Layers {
  key: string;
  sky: HTMLCanvasElement;
  highway: HTMLCanvasElement;
}

let cache: Layers | null = null;

/** The sky and highway layers for this size, drawn once and reused until the size changes. */
export function layers(g: Geometry, dpr: number): Layers {
  const key = `${g.w}x${g.h}@${dpr}`;
  if (cache?.key === key) return cache;
  const make = (draw: (c: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(g.w * dpr);
    canvas.height = Math.round(g.h * dpr);
    const c = canvas.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(c);
    return canvas;
  };
  cache = { key, sky: make((c) => drawSky(c, g)), highway: make((c) => drawHighway(c, g)) };
  return cache;
}

function drawSky(c: CanvasRenderingContext2D, g: Geometry): void {
  c.fillStyle = PALETTE.ground;
  c.fillRect(0, 0, g.w, g.h);
  // A band of lighter night toward the vanishing point.
  const band = c.createLinearGradient(0, 0, 0, g.h);
  band.addColorStop(0, PALETTE.ground);
  band.addColorStop(g.top / g.h, PALETTE.sky);
  band.addColorStop(Math.min(1, (g.top + (g.judge - g.top) * 0.45) / g.h), PALETTE.ground);
  c.fillStyle = band;
  c.fillRect(0, 0, g.w, g.h);
  const glow = c.createRadialGradient(g.w / 2, g.top, 0, g.w / 2, g.top, Math.max(g.w, g.h) * 0.55);
  glow.addColorStop(0, rgba(PALETTE.pink, 0.07));
  glow.addColorStop(1, rgba(PALETTE.pink, 0));
  c.fillStyle = glow;
  c.fillRect(0, 0, g.w, g.h);
  // Stars from a fixed seed, so the sky is the same every load.
  let seed = 20261031;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 140; i++) {
    const x = rand() * g.w;
    const y = rand() * g.judge * 0.8;
    const r = 0.4 + rand() * 1.1;
    c.fillStyle = rgba(PALETTE.bone, 0.12 + rand() * 0.45);
    c.fillRect(x, y, r, r);
  }
}

function drawHighway(c: CanvasRenderingContext2D, g: Geometry): void {
  const { top, judge, h } = g;
  // Lanes, alternating tints, run past the judge line to the bottom edge as the key deck.
  for (let i = 0; i < LANE_COUNT; i++) {
    quad(c, g, i, i + 1, top, h);
    c.fillStyle = i % 2 ? PALETTE.laneAlt : PALETTE.lane;
    c.fill();
  }
  quad(c, g, CENTRE, CENTRE + 1, top, h);
  c.fillStyle = rgba(PALETTE.gold, 0.05);
  c.fill();
  // Dividers.
  c.lineWidth = 1;
  c.strokeStyle = PALETTE.divider;
  for (let i = 1; i < LANE_COUNT; i++) {
    c.beginPath();
    c.moveTo(g.x(i, top), top);
    c.lineTo(g.x(i, judge), judge);
    c.stroke();
  }
  // Key deck below the judge line, a little darker.
  quad(c, g, 0, LANE_COUNT, judge, h);
  c.fillStyle = rgba(PALETTE.ground, 0.55);
  c.fill();
  // Side rails: a thin pink line with additive glow strokes around it.
  c.globalCompositeOperation = "lighter";
  for (const [width, alpha] of [[g.u * 0.028, 0.05], [g.u * 0.012, 0.12], [2.5, 0.95]] as const) {
    c.lineWidth = width;
    c.strokeStyle = rgba(PALETTE.pink, alpha);
    for (const edge of [0, LANE_COUNT]) {
      c.beginPath();
      c.moveTo(g.x(edge, top), top);
      c.lineTo(g.x(edge, h), h);
      c.stroke();
    }
  }
  c.globalCompositeOperation = "source-over";
  // The far end fades into the night, so notes come out of the dark.
  const fadeEnd = top + (judge - top) * 0.38;
  const fade = c.createLinearGradient(0, top, 0, fadeEnd);
  fade.addColorStop(0, rgba(PALETTE.ground, 0.8));
  fade.addColorStop(1, rgba(PALETTE.ground, 0));
  c.fillStyle = fade;
  quad(c, g, -0.15, LANE_COUNT + 0.15, top, fadeEnd);
  c.fill();
  // Judge line: a bright pink bar with soft light above and below.
  const l = g.x(0, judge);
  const r = g.x(LANE_COUNT, judge);
  c.globalCompositeOperation = "lighter";
  const above = c.createLinearGradient(0, judge - g.u * 0.07, 0, judge);
  above.addColorStop(0, rgba(PALETTE.pink, 0));
  above.addColorStop(1, rgba(PALETTE.pink, 0.32));
  c.fillStyle = above;
  quad(c, g, 0, LANE_COUNT, judge - g.u * 0.07, judge);
  c.fill();
  const below = c.createLinearGradient(0, judge, 0, judge + g.u * 0.025);
  below.addColorStop(0, rgba(PALETTE.pink, 0.3));
  below.addColorStop(1, rgba(PALETTE.pink, 0));
  c.fillStyle = below;
  quad(c, g, 0, LANE_COUNT, judge, judge + g.u * 0.025);
  c.fill();
  c.globalCompositeOperation = "source-over";
  c.fillStyle = PALETTE.pink;
  c.fillRect(l, judge - 2.5, r - l, 5);
  c.fillStyle = rgba(PALETTE.bone, 0.85);
  c.fillRect(l, judge - 0.75, r - l, 1.5);
}
