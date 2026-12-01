import type { CueTimeline } from "@skeleton-crew/engine";
import { lightingAt } from "./lighting.ts";

/** Draw a row of stage lamps for song time t. Everything shown comes from lightingAt, so a seek redraws the right state. */
export function drawStage(canvas: HTMLCanvasElement, timeline: CueTimeline | null, t: number): void {
  const dpr = devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#0b0b10";
  g.fillRect(0, 0, w, h);
  const { level, warning, burst } = timeline ? lightingAt(timeline, t) : { level: 0, warning: null, burst: 0 };

  const n = 5;
  const cy = h * 0.45;
  const r = Math.min(w / (n * 3), h * 0.16);
  for (let i = 0; i < n; i++) {
    const cx = ((i + 0.5) / n) * w;
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, r * 3);
    glow.addColorStop(0, `rgba(255,190,90,${0.85 * level})`);
    glow.addColorStop(1, "rgba(255,190,90,0)");
    g.fillStyle = glow;
    g.fillRect(cx - r * 3, cy - r * 3, r * 6, r * 6);
    g.beginPath();
    g.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    g.fillStyle = `rgb(${60 + 195 * level}, ${50 + 140 * level}, ${40 + 50 * level})`;
    g.fill();
  }
  if (warning !== null) {
    g.strokeStyle = `rgba(230,70,60,${0.4 + 0.6 * warning})`;
    g.lineWidth = 4 * dpr;
    g.beginPath();
    g.arc(w / 2, cy, (1 - warning) * Math.min(w, h) * 0.6 + r, 0, Math.PI * 2);
    g.stroke();
  }
  if (burst > 0) {
    g.fillStyle = `rgba(255,255,255,${0.75 * burst})`;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = "#9898a3";
  g.font = `${11 * dpr}px ui-monospace, monospace`;
  const parts = [`t = ${t.toFixed(3)} s`, `lamps ${(level * 100).toFixed(0)}%`];
  if (warning !== null) parts.push(`warning ${(warning * 100).toFixed(0)}%`);
  g.fillText(parts.join("   "), 8 * dpr, h - 10 * dpr);
}
