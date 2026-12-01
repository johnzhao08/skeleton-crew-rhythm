// The Night Lanes stage's palette, perspective geometry, the two static layers (sky and
// highway) and the light sprites (moon, key beams). All are drawn once per canvas size into
// offscreen canvases, so a frame only blits them and spends its time on what moves with the song.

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
  /** The geometry these layers were drawn for, reused by every frame at this size. */
  g: Geometry;
  sky: HTMLCanvasElement;
  highway: HTMLCanvasElement;
  /** Moon sprites at the resting radius; the beat swell scales and fades them. */
  halo: Sprite;
  disc: Sprite;
  /** The part of the disc that brightens on the beat, drawn on top at the pulse's alpha. */
  discPulse: Sprite;
  /** One lit column per lane, at full strength; a frame draws it at the beam's alpha. */
  beams: Sprite[];
}

/** An offscreen image and where it sits in CSS pixels (relative to a centre for the moon). */
export interface Sprite {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Peak halo alpha (0.07 resting + 0.05 on the beat); the sprite is drawn at this and faded down. */
export const HALO_PEAK = 0.12;
/** Beams reach this high up the highway (depth 0..1). */
export const BEAM_TOP = 0.42;

let cache: Layers | null = null;

function sprite(w: number, h: number, dpr: number, draw: (c: CanvasRenderingContext2D) => void, x = 0, y = 0): Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(w * dpr));
  canvas.height = Math.max(1, Math.ceil(h * dpr));
  const c = canvas.getContext("2d")!;
  c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  draw(c);
  return { canvas, x, y, w, h };
}

/** The static layers and sprites for this size, drawn once and reused until the size changes. */
export function layers(w: number, h: number, dpr: number): Layers {
  const key = `${w}x${h}@${dpr}`;
  if (cache?.key === key) return cache;
  const g = geometry(w, h);
  const r = moon(g).r;
  const R = r * 2.3;
  const halo = sprite(R * 2, R * 2, dpr, (c) => {
    const grad = c.createRadialGradient(R, R, r * 0.9, R, R, R);
    grad.addColorStop(0, rgba(PALETTE.bone, HALO_PEAK));
    grad.addColorStop(1, rgba(PALETTE.bone, 0));
    c.fillStyle = grad;
    c.fillRect(0, 0, R * 2, R * 2);
  }, -R, -R);
  // The disc's gradient is 0.2 -> 0.1 at rest plus 0.04 -> 0.03 times the pulse; drawn additively
  // the two sprites sum to the same light.
  const disc = (inner: number, outer: number) => sprite(r * 2, r * 2, dpr, (c) => {
    const grad = c.createRadialGradient(r - r * 0.25, r - r * 0.3, r * 0.1, r, r, r);
    grad.addColorStop(0, rgba(PALETTE.bone, inner));
    grad.addColorStop(1, rgba(PALETTE.bone, outer));
    c.fillStyle = grad;
    c.beginPath();
    c.arc(r, r, r, 0, Math.PI * 2);
    c.fill();
  }, -r, -r);
  const yTop = g.y(BEAM_TOP);
  const beams = Array.from({ length: LANE_COUNT }, (_, i) => {
    // Off-centre lanes lean in perspective, so the box spans both the top and bottom edges.
    const x0 = Math.floor(Math.min(g.x(i + 0.04, g.judge), g.x(i + 0.04, yTop)));
    const x1 = Math.ceil(Math.max(g.x(i + 0.96, g.judge), g.x(i + 0.96, yTop)));
    const y0 = Math.floor(yTop);
    const color = i === CENTRE ? PALETTE.gold : PALETTE.pink;
    return sprite(x1 - x0, g.judge - y0, dpr, (c) => {
      c.translate(-x0, -y0);
      const grad = c.createLinearGradient(0, g.judge, 0, yTop);
      grad.addColorStop(0, rgba(color, 0.55));
      grad.addColorStop(0.35, rgba(color, 0.18));
      grad.addColorStop(1, rgba(color, 0));
      c.fillStyle = grad;
      quad(c, g, i + 0.04, i + 0.96, yTop, g.judge);
      c.fill();
    }, x0, y0);
  });
  const full = (draw: (c: CanvasRenderingContext2D) => void) => sprite(w, h, dpr, draw).canvas;
  cache = {
    key, g, beams,
    sky: full((c) => drawSky(c, g)),
    highway: full((c) => drawHighway(c, g)),
    halo, disc: disc(0.2, 0.1), discPulse: disc(0.04, 0.03),
  };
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
