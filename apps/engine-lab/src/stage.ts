import type { CueTimeline } from "@skeleton-crew/engine";
import { drawApproach, type ApproachView } from "./approach.ts";

/**
 * A lighting preview whose look is a pure function of song time, so seeking
 * into a fade shows it at the matching brightness.
 *  - fade: lamps ramp from data.from (default 0) to data.to (default 1)
 *  - warning: a red ring closes in until the impact
 *  - slam / flash: a white burst that decays over 250 ms
 * Below the lamps, every judged cue gets an approach note (see approach.ts).
 */
export function drawStage(canvas: HTMLCanvasElement, timeline: CueTimeline | null, t: number, approach?: Omit<ApproachView, "t">): void {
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
  const laneH = approach ? Math.round(h * 0.34) : 0;
  const top = h - laneH; // lamps area height

  let level = 0;
  let warning: number | null = null;
  let burst = 0;
  if (timeline) {
    const lastFade = timeline.latest(t, "fade");
    if (lastFade) {
      const from = Number(lastFade.data.from ?? 0);
      const to = Number(lastFade.data.to ?? 1);
      const p = lastFade.instant ? 1 : Math.min(1, (t - lastFade.start) / (lastFade.end - lastFade.start));
      level = from + (to - from) * p;
    }
    for (const a of timeline.activeAt(t)) if (a.cue.kind === "warning") warning = a.progress;
    for (const cue of timeline.cues) {
      if (cue.kind !== "slam" && cue.kind !== "flash") continue;
      const dt = t - cue.start;
      if (dt >= 0 && dt < 0.25) burst = Math.max(burst, 1 - dt / 0.25);
    }
  }

  const n = 5;
  const r = Math.min(w / (n * 3), top * 0.18);
  for (let i = 0; i < n; i++) {
    const cx = ((i + 0.5) / n) * w;
    const cy = top * 0.42;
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
    const cx = w / 2;
    const cy = top * 0.42;
    const rr = (1 - warning) * Math.min(w, top) * 0.6 + r;
    g.strokeStyle = `rgba(230,70,60,${0.4 + 0.6 * warning})`;
    g.lineWidth = 4 * dpr;
    g.beginPath();
    g.arc(cx, cy, rr, 0, Math.PI * 2);
    g.stroke();
  }
  if (burst > 0) {
    g.fillStyle = `rgba(255,255,255,${0.75 * burst})`;
    g.fillRect(0, 0, w, top);
  }
  if (approach) drawApproach(g, { x: 0, y: top, w, h: laneH }, { ...approach, t }, dpr);
  g.fillStyle = "#9898a3";
  g.font = `${11 * dpr}px ui-monospace, monospace`;
  g.fillText(`t = ${t.toFixed(3)} s   lamp level ${(level * 100).toFixed(0)}%${warning !== null ? `   warning ${(warning * 100).toFixed(0)}%` : ""}`, 8 * dpr, top - 10 * dpr);
}
