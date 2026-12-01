import type { CueTimeline, Verdict } from "@skeleton-crew/engine";
import type { CombatState } from "./combat.ts";
import type { Direction } from "./encounter.ts";
import { bossPose } from "./visuals.ts";

export interface ArenaView {
  /** Visual song time: heard time plus the player's visual offset. */
  t: number;
  timeline: CueTimeline | null;
  combat: CombatState | null;
  /** Latest feedback, shown for a moment after `at` (performance.now ms). */
  feedback: { text: string; verdict: Verdict; at: number } | null;
  /** performance.now ms of the last parry press, for the shield flash. */
  pressAt: number;
  /** Direction of the last parry press. */
  pressDir?: Direction | null;
  now: number;
  /** Hint drawn under the shield while no fight runs. */
  prompt?: string | null;
}

const VERDICT: Record<Verdict, string> = { "on-time": "#3fcf8e", early: "#5aa9ff", late: "#f2a13d", miss: "#e5484d" };

function fit(canvas: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number; dpr: number } {
  const dpr = devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { g: canvas.getContext("2d")!, w, h, dpr };
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frac: number, color: string, label: string, dpr: number): void {
  g.fillStyle = "#26222e";
  g.fillRect(x, y, w, h);
  g.fillStyle = color;
  g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
  g.fillStyle = "#e9e4f2";
  g.font = `600 ${11 * dpr}px ui-monospace, monospace`;
  g.fillText(label, x, y - 5 * dpr);
}

const STEP: Record<Direction, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** A filled triangle at (x, y) pointing along (dx, dy). */
function arrow(g: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x + dx * size, y + dy * size);
  g.lineTo(x - dy * size * 0.8, y + dx * size * 0.8);
  g.lineTo(x + dy * size * 0.8, y - dx * size * 0.8);
  g.closePath();
  g.fill();
}

/** Draw the arena. Boss pose and the closing warning ring come from song time only. */
export function drawArena(canvas: HTMLCanvasElement, v: ArenaView): void {
  const { g, w, h, dpr } = fit(canvas);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#120e1c");
  sky.addColorStop(1, "#231833");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  const pose = v.timeline ? bossPose(v.timeline, v.t) : { state: "idle" as const, progress: 0, direction: null };
  const cx = w / 2;
  const bossY = h * 0.36;
  const s = Math.min(w, h) / 420;
  const bob = pose.state === "idle" ? Math.sin(v.t * 3) * 4 * s : 0;

  // Strike: shockwave and screen flash.
  if (pose.state === "strike") {
    const p = pose.progress;
    g.fillStyle = `rgba(255,240,220,${0.35 * (1 - p)})`;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = `rgba(255,170,90,${1 - p})`;
    g.lineWidth = 6 * s;
    g.beginPath();
    g.ellipse(cx, h * 0.8, p * w * 0.45, p * h * 0.08, 0, 0, Math.PI * 2);
    g.stroke();
  }

  // Boss: a skeleton drummer. Arms rise with the windup and crash down on the strike.
  const armUp = pose.state === "windup" ? pose.progress : pose.state === "strike" ? -0.4 * (1 - pose.progress) : 0.1;
  g.strokeStyle = "#e8e1d0";
  g.lineCap = "round";
  g.lineWidth = 9 * s;
  const shoulderY = bossY + 50 * s + bob;
  for (const side of [-1, 1]) {
    const angle = (Math.PI / 2) * (1 - armUp) + 0.2;
    const ex = cx + side * (40 * s + Math.sin(angle) * 55 * s);
    const ey = shoulderY + Math.cos(angle) * 55 * s;
    g.beginPath();
    g.moveTo(cx + side * 30 * s, shoulderY);
    g.lineTo(ex, ey);
    g.stroke();
    g.fillStyle = "#c9b48a";
    g.beginPath();
    g.arc(ex, ey, 10 * s, 0, Math.PI * 2);
    g.fill();
  }
  // Ribs.
  g.lineWidth = 5 * s;
  for (let i = 0; i < 4; i++) {
    const y = shoulderY + 12 * s + i * 16 * s;
    g.beginPath();
    g.moveTo(cx - (34 - i * 4) * s, y);
    g.quadraticCurveTo(cx, y + 8 * s, cx + (34 - i * 4) * s, y);
    g.stroke();
  }
  // Skull with eyes that glow brighter through the windup.
  g.fillStyle = "#efe8d6";
  g.beginPath();
  g.arc(cx, bossY + bob, 38 * s, 0, Math.PI * 2);
  g.fill();
  const glow = pose.state === "windup" ? 0.3 + 0.7 * pose.progress : pose.state === "strike" ? 1 : 0.25;
  g.fillStyle = `rgba(255,${Math.round(90 - 60 * glow)},60,${glow})`;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.arc(cx + side * 14 * s, bossY - 4 * s + bob, 8 * s, 0, Math.PI * 2);
    g.fill();
  }

  // Player shield, and the warning ring closing onto it exactly at the slam.
  const shieldY = h * 0.8;
  const shieldR = 34 * s;
  const flash = Math.max(0, 1 - (v.now - v.pressAt) / 150);
  g.fillStyle = `rgba(120,180,255,${0.25 + 0.6 * flash})`;
  g.beginPath();
  g.arc(cx, shieldY, shieldR, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#8fc1ff";
  g.lineWidth = 3 * s;
  g.stroke();
  if (pose.state === "windup") {
    const [dx, dy] = pose.direction ? STEP[pose.direction] : [0, -1];
    const d = shieldR + 14 * s + (1 - pose.progress) * 180 * s;
    arrow(g, cx + dx * d, shieldY + dy * d, -dx, -dy, 16 * s, `rgba(240,80,70,${0.4 + 0.6 * pose.progress})`);
  }
  if (flash > 0 && v.pressDir) {
    const [dx, dy] = STEP[v.pressDir];
    arrow(g, cx + dx * (shieldR + 4 * s), shieldY + dy * (shieldR + 4 * s), dx, dy, 12 * s, `rgba(143,193,255,${flash})`);
  }

  if (v.combat) {
    const c = v.combat;
    bar(g, 20 * dpr, 28 * dpr, w * 0.4, 12 * dpr, c.bossHp / Math.max(1, c.bossMax), "#d8434f", `DRUM LICH ${Math.ceil(c.bossHp)}/${c.bossMax}`, dpr);
    bar(g, w * 0.6 - 20 * dpr, 28 * dpr, w * 0.4, 12 * dpr, c.playerHp / c.playerMax, "#4f9cf0", `YOU ${Math.ceil(c.playerHp)}/${c.playerMax}${c.streak > 1 ? `  ×${c.streak}` : ""}`, dpr);
  }

  if (v.prompt) {
    g.fillStyle = "rgba(233,228,242,0.72)";
    g.font = `500 ${14 * dpr}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.fillText(v.prompt, cx, Math.min(h - 14 * dpr, shieldY + shieldR + 34 * s));
    g.textAlign = "start";
  }

  if (v.feedback && v.now - v.feedback.at < 900) {
    const a = 1 - (v.now - v.feedback.at) / 900;
    g.globalAlpha = a;
    g.fillStyle = VERDICT[v.feedback.verdict];
    g.font = `700 ${28 * dpr}px ui-monospace, monospace`;
    g.textAlign = "center";
    g.fillText(v.feedback.text, cx, Math.min(h - 12 * dpr, shieldY + shieldR + 36 * s));
    g.textAlign = "start";
    g.globalAlpha = 1;
  }
}
