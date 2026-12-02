// The Phantom Maestro: a floating ghost conductor in flat shapes. Every shape is a function of
// song time and the attacks at that time, like the Drum Star in render.ts.
import type { Theme } from "./bosses.ts";
import type { Attack } from "./visuals.ts";

const alpha = (hex: string, a: number) => `${hex}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0")}`;
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const TAU = Math.PI * 2;

/**
 * The ghost's outline at the origin: a dome flowing down slightly bulging sides into a hem of
 * five rounded scallops that ripple. The hem is a smooth curve through the midpoints between
 * alternating scallop bottoms and crests, so it has no corners.
 */
function ghost(g: CanvasRenderingContext2D, R: number, t: number, ripple: number): void {
  const top = -0.2 * R;
  const hem = 0.62 * R;
  const lobes = 5;
  const pts: [number, number][] = [];
  for (let i = 0; i <= lobes * 2; i++) {
    const x = R * 1.04 - (R * 2.08 * i) / (lobes * 2);
    pts.push([x, i % 2 ? hem + R * 0.42 * (1 + ripple * Math.sin(t * 7 + i * 1.3)) : hem]);
  }
  const mid = (i: number): [number, number] => [(pts[i]![0] + pts[i + 1]![0]) / 2, (pts[i]![1] + pts[i + 1]![1]) / 2];
  g.beginPath();
  g.moveTo(-R, top);
  g.arc(0, top, R, Math.PI, TAU);
  // Each side ends heading along the hem's first curve, so the join is smooth.
  g.bezierCurveTo(R * 1.02, top + 0.5 * R, pts[0]![0], pts[0]![1], ...mid(0));
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i]![0], pts[i]![1], ...mid(i));
  const last = pts[pts.length - 1]!;
  g.bezierCurveTo(last[0], last[1], -R * 1.02, top + 0.5 * R, -R, top);
  g.closePath();
  g.fill();
}

/** A wisp: a teardrop with a curling tail trailing behind the way it moves (`angle`). */
function wisp(g: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(-r * 2.8, r * 0.35);
  g.quadraticCurveTo(-r * 1.1, r * 1.1, 0, r);
  g.arc(0, 0, r, Math.PI / 2, -Math.PI / 2, true);
  g.quadraticCurveTo(-r * 1.3, -r * 0.8, -r * 2.8, r * 0.35);
  g.fill();
  g.restore();
}

/** Two rings blowing outward from (cx, cy) as the body goes, `burst` 0 to 1. */
function rings(g: CanvasRenderingContext2D, cx: number, cy: number, br: number, burst: number, T: Theme): void {
  for (const [delay, color] of [[0, T.danger], [0.15, T.dangerHi]] as const) {
    const q = Math.max(0, (burst - delay) / (1 - delay));
    if (q <= 0 || q >= 1) continue;
    const r = br * (1 + q * 5);
    g.fillStyle = alpha(color, 1 - q);
    g.beginPath();
    g.arc(cx, cy, r, 0, TAU);
    g.arc(cx, cy, Math.max(0, r - br * 0.35 * (1 - q)), 0, TAU, true);
    g.fill();
  }
}

/**
 * The maestro at (bx, by). Its hem ripples on the beat, its eyes follow the player along
 * (lookX, lookY), and its baton rises through the windup and snaps down on the slam.
 */
export function drawMaestro(g: CanvasRenderingContext2D, G: { bx: number; by: number; br: number; lookX: number; lookY: number }, t: number, attacks: readonly Attack[], windup: number, hurt: boolean, pulse: number, T: Theme): void {
  const { bx, by, br } = G;
  const R = br * 0.9 * (1 + 0.05 * pulse + 0.12 * windup);
  const top = -0.2 * R;

  // Three wisps orbit on the bar, tails trailing.
  g.fillStyle = alpha(T.danger, 0.75);
  for (let i = 0; i < 3; i++) {
    const a = t * 0.9 + (i * TAU) / 3;
    wisp(g, bx + Math.cos(a) * br * 1.75, by + Math.sin(a) * br * 1.75 * 0.55, br * (0.11 + 0.03 * pulse), Math.atan2(Math.cos(a) * 0.55, -Math.sin(a)));
  }

  g.save();
  g.translate(bx, by);
  g.fillStyle = hurt ? T.bone : T.danger;
  ghost(g, R, t, 0.25 + 0.6 * pulse);

  // Tall hollow sockets with bone pupils that watch the player, and a mouth that sings on the beat.
  g.fillStyle = T.ink;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(side * 0.36 * R, top + 0.05 * R, 0.21 * R, 0.26 * R * (1 + 0.2 * windup), 0, 0, TAU);
    g.fill();
  }
  g.beginPath();
  g.ellipse(0, top + 0.6 * R, 0.12 * R, R * (0.06 + 0.08 * pulse + 0.08 * windup), 0, 0, TAU);
  g.fill();
  g.fillStyle = T.bone;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.arc(side * 0.36 * R + G.lookX * 0.08 * R, top + 0.05 * R + G.lookY * 0.1 * R, 0.1 * R, 0, TAU);
    g.fill();
  }

  // The baton: held out to the side, raised by the windup, snapped down as a slam strikes.
  const strike = attacks.filter((a) => a.state === "strike").reduce((m, a) => Math.min(m, a.progress), 1);
  const snap = Math.max(0, 1 - strike / 0.35);
  const raised = 0.9 - 1.2 * easeOut(windup);
  const angle = raised + (2.3 - raised) * snap;
  g.translate(R * 0.95, top + 0.75 * R);
  g.fillStyle = hurt ? T.bone : T.danger;
  g.beginPath();
  g.arc(0, 0, R * 0.17, 0, TAU);
  g.fill();
  g.rotate(angle);
  g.fillStyle = T.bone;
  const thin = Math.max(2, R * 0.07);
  // A rounded shaft with a ball tip, rising from the round hand.
  g.beginPath();
  g.roundRect(-thin / 2, -R * 1.15, thin, R * 1.15, thin / 2);
  g.fill();
  g.beginPath();
  g.arc(0, -R * 1.15, thin * 0.95, 0, TAU);
  g.fill();
  g.restore();
}

/** A piece split off the maestro: a small wisp ghost with hollow eyes, bobbing as it goes. */
export function drawWispGhost(g: CanvasRenderingContext2D, x: number, y: number, r: number, fade: number, t: number, pulse: number, T: Theme): void {
  g.save();
  g.translate(x, y + Math.sin(t * 4) * r * 0.1);
  g.fillStyle = alpha(T.danger, 0.95 * fade);
  ghost(g, r * 0.85, t, 0.3 + 0.5 * pulse);
  g.fillStyle = alpha(T.ink, fade);
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(side * 0.3 * r, -0.17 * r, 0.14 * r, 0.19 * r, 0, 0, TAU);
    g.fill();
  }
  g.restore();
}

/**
 * The maestro's death: it seizes and flashes bone, then stretches upward and dissolves
 * into rising wisps while two green rings blow outward.
 */
export function drawMaestroDeath(g: CanvasRenderingContext2D, G: { bx: number; by: number; br: number }, p: number, T: Theme): void {
  const { bx, by, br } = G;
  const seize = Math.min(1, p / 0.3);
  const burst = Math.max(0, (p - 0.3) / 0.7);
  const k = easeOut(burst);
  rings(g, bx, by, br, burst, T);

  const strobe = burst === 0 && seize > 0.4 && Math.floor(p * 40) % 2 === 1;
  g.save();
  g.translate(bx, by - k * br * 1.2);
  g.scale(1 - 0.6 * k, 1 + 1.6 * k + 0.1 * seize);
  g.fillStyle = alpha(strobe ? T.bone : T.danger, 1 - burst);
  ghost(g, br * 0.9, p * 4, 0.4);
  g.restore();

  g.fillStyle = alpha(T.danger, 1 - burst);
  for (let i = 0; i < 7; i++) {
    const q = Math.max(0, (burst - i * 0.05) / (1 - i * 0.05));
    if (q <= 0) continue;
    const x = bx + (i - 3) * br * 0.35 + Math.sin(i * 2.1 + q * 6) * br * 0.2;
    const y = by - easeOut(q) * br * (2 + (i % 3) * 0.8);
    wisp(g, x, y, br * 0.14 * (1 - 0.4 * q), -Math.PI / 2);
  }
}
