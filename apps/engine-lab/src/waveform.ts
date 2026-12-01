import type { CompiledCue, Marker } from "@skeleton-crew/engine";

const BUCKET = 256;

export interface WaveView {
  start: number;
  end: number;
  playhead: number;
  beats: readonly Marker[];
  onsets: readonly Marker[];
  cues: readonly CompiledCue[];
  selectedId: string | null;
  truthBeats?: readonly number[];
}

/** Waveform with beat and onset lanes. Peaks are cached once per recording. */
export class Waveform {
  private min = new Float32Array(0);
  private max = new Float32Array(0);
  private sampleRate = 44100;
  private view: WaveView | null = null;
  private colors: Record<string, string> = {};

  constructor(readonly canvas: HTMLCanvasElement) {
    this.readColors();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.readColors());
  }

  private readColors(): void {
    const s = getComputedStyle(document.documentElement);
    for (const k of ["wave", "beat", "low", "mid", "high", "accent", "fg", "muted", "line", "miss", "late", "ok", "now"]) {
      this.colors[k] = s.getPropertyValue(`--${k}`).trim();
    }
  }

  setAudio(mono: Float32Array, sampleRate: number): void {
    this.sampleRate = sampleRate;
    const n = Math.ceil(mono.length / BUCKET);
    this.min = new Float32Array(n);
    this.max = new Float32Array(n);
    for (let b = 0; b < n; b++) {
      let lo = 0;
      let hi = 0;
      const end = Math.min(mono.length, (b + 1) * BUCKET);
      for (let i = b * BUCKET; i < end; i++) {
        const v = mono[i]!;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      this.min[b] = lo;
      this.max[b] = hi;
    }
  }

  timeAtX(clientX: number): number {
    const r = this.canvas.getBoundingClientRect();
    const v = this.view!;
    return v.start + ((clientX - r.left) / r.width) * (v.end - v.start);
  }

  /** Marker under a click: beats in the top lane, onsets in the bottom lane. */
  markerAt(clientX: number, clientY: number): Marker | undefined {
    if (!this.view) return;
    const r = this.canvas.getBoundingClientRect();
    const t = this.timeAtX(clientX);
    const tol = (6 / r.width) * (this.view.end - this.view.start);
    const lane = (clientY - r.top) / r.height < 0.5 ? this.view.beats : this.view.onsets;
    let best: Marker | undefined;
    for (const m of lane) if (Math.abs(m.time - t) <= tol && (!best || Math.abs(m.time - t) < Math.abs(best.time - t))) best = m;
    return best;
  }

  draw(view: WaveView): void {
    this.view = view;
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr);
    const h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    const span = view.end - view.start;
    const x = (t: number) => ((t - view.start) / span) * w;
    const col = this.colors;

    // Cue spans behind everything.
    for (const cue of view.cues) {
      if (cue.end < view.start || cue.start > view.end) continue;
      g.fillStyle = cue.kind === "warning" ? "rgba(255,90,110,0.14)" : cue.kind === "fade" ? "rgba(160,107,255,0.16)" : "transparent";
      if (!cue.instant) g.fillRect(x(cue.start), 0, Math.max(1, x(cue.end) - x(cue.start)), h);
      g.fillStyle = cue.judged ? col.miss! : col.accent!;
      g.fillRect(x(cue.start) - dpr, 0, 2 * dpr, h);
      g.font = `${10 * dpr}px "Red Hat Mono", ui-monospace, monospace`;
      g.fillText(cue.id, x(cue.start) + 3 * dpr, h * 0.5 - 4 * dpr);
    }

    // Waveform.
    const mid = h * 0.5;
    const amp = h * 0.36;
    g.fillStyle = col.wave!;
    const bucketsPerSec = this.sampleRate / BUCKET;
    for (let px = 0; px < w; px++) {
      const t0 = view.start + (px / w) * span;
      const t1 = view.start + ((px + 1) / w) * span;
      const b0 = Math.max(0, Math.floor(t0 * bucketsPerSec));
      const b1 = Math.min(this.min.length, Math.max(b0 + 1, Math.ceil(t1 * bucketsPerSec)));
      let lo = 0;
      let hi = 0;
      for (let b = b0; b < b1; b++) {
        if (this.min[b]! < lo) lo = this.min[b]!;
        if (this.max[b]! > hi) hi = this.max[b]!;
      }
      if (hi - lo > 0) g.fillRect(px, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
    }

    // Ground-truth beats (demo track only), as faint ticks at the very top.
    if (view.truthBeats) {
      g.fillStyle = col.muted!;
      for (const t of view.truthBeats) if (t >= view.start && t <= view.end) g.fillRect(x(t), 0, dpr, 6 * dpr);
    }
    // Beats lane (top).
    for (const m of view.beats) {
      if (m.time < view.start || m.time > view.end) continue;
      g.fillStyle = m.id === view.selectedId ? col.fg! : col.beat!;
      const lw = m.id === view.selectedId ? 3 : m.origin === "detected" ? 1.5 : 2.5;
      g.fillRect(x(m.time) - (lw * dpr) / 2, 8 * dpr, lw * dpr, h * 0.22);
    }
    // Onsets lane (bottom), height by strength.
    for (const m of view.onsets) {
      if (m.time < view.start || m.time > view.end) continue;
      const sel = m.id === view.selectedId;
      g.fillStyle = sel ? col.fg! : col[m.band ?? "mid"]!;
      const lw = sel ? 3 : m.origin === "detected" ? 1.5 : 2.5;
      const len = h * 0.08 + h * 0.18 * m.strength;
      g.fillRect(x(m.time) - (lw * dpr) / 2, h - len, lw * dpr, len);
    }

    // Seconds ruler.
    g.fillStyle = col.muted!;
    g.font = `${10 * dpr}px "Red Hat Mono", ui-monospace, monospace`;
    const step = span > 30 ? 5 : span > 8 ? 1 : 0.5;
    for (let t = Math.ceil(view.start / step) * step; t <= view.end; t += step) {
      g.fillRect(x(t), mid - 2 * dpr, dpr, 4 * dpr);
      g.fillText(`${+t.toFixed(1)}`, x(t) + 2 * dpr, mid + 12 * dpr);
    }

    // Playhead, in the "now" colour.
    g.fillStyle = col.now || col.fg!;
    g.fillRect(x(view.playhead) - dpr, 0, 2 * dpr, h);
  }
}
