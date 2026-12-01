import type { BeatGrid, CueTimeline, Verdict } from "@skeleton-crew/engine";
import type { Score } from "@skeleton-crew/game";
import type { Direction } from "./game.ts";
import { attacksAt, beatPulse, damageTaken, shards, type Attack } from "./visuals.ts";

export interface ArenaView {
  /** Visual song time: heard time plus the player's visual offset. */
  t: number;
  timeline: CueTimeline | null;
  grid: Pick<BeatGrid, "beatAt"> | null;
  combat: Score | null;
  /** Latest verdict for each slam so far, by slam id, to draw parries and hits. */
  verdicts: ReadonlyMap<string, Verdict>;
  /** Latest feedback, shown for a moment after `at` (visual song time, seconds). */
  feedback: { text: string; verdict: Verdict; at: number } | null;
  /** Visual song time and direction of the last parry press, for the shield flash. */
  pressAt: number;
  pressDir: Direction | null;
  reducedMotion: boolean;
  /** The end-of-fight animation: the boss dying (won) or the player shattering (lost), 0 to 1. */
  outro?: { kind: "won" | "lost"; progress: number } | null;
}

const PLAYER_SHARDS = shards(7);

// The world: one danger colour (purple), one player colour (orange), on violet black.
const INK = "#0c0814";
const PURPLE = "#8f45ff";
const PURPLE_HI = "#c3a0ff";
const ORANGE = "#ff8a1f";
const BONE = "#f3ecff";
const VERDICT_INK: Record<Verdict, string> = { "on-time": ORANGE, early: BONE, late: BONE, miss: PURPLE_HI };
const DISPLAY = "Unbounded, system-ui, sans-serif";
const MONO = "'Martian Mono', ui-monospace, monospace";

const STEP: Record<Direction, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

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

const alpha = (hex: string, a: number) => `${hex}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0")}`;
const easeOut = (x: number) => 1 - (1 - x) ** 3;

interface Geometry {
  w: number;
  h: number;
  s: number;
  px: number;
  py: number;
  half: number;
  lane: number;
  bx: number;
  by: number;
  br: number;
}

/** The lane rectangle an attack from `dir` travels along, from the screen edge to the player's edge. */
function laneRect(G: Geometry, dir: Direction): { x: number; y: number; w: number; h: number; len: number } {
  const { px, py, half, lane } = G;
  const gap = half + 10 * G.s;
  switch (dir) {
    case "up":
      return { x: px - lane / 2, y: 0, w: lane, h: py - gap, len: py - gap };
    case "down":
      return { x: px - lane / 2, y: py + gap, w: lane, h: G.h - py - gap, len: G.h - py - gap };
    case "left":
      return { x: 0, y: py - lane / 2, w: px - gap, h: lane, len: px - gap };
    case "right":
      return { x: px + gap, y: py - lane / 2, w: G.w - px - gap, h: lane, len: G.w - px - gap };
  }
}

/** The part of a lane covered from its screen edge to `frac` of the way to the player. */
function fromEdge(r: ReturnType<typeof laneRect>, dir: Direction, frac: number): [number, number, number, number] {
  const f = Math.max(0, Math.min(1, frac));
  if (dir === "up") return [r.x, r.y, r.w, r.h * f];
  if (dir === "down") return [r.x, r.y + r.h * (1 - f), r.w, r.h * f];
  if (dir === "left") return [r.x, r.y, r.w * f, r.h];
  return [r.x + r.w * (1 - f), r.y, r.w * f, r.h];
}

function drawAttack(g: CanvasRenderingContext2D, G: Geometry, a: Attack, verdict: Verdict | undefined): void {
  const dir = a.direction ?? "up";
  const r = laneRect(G, dir);
  if (a.state === "windup") {
    const p = a.progress;
    g.fillStyle = alpha(PURPLE, 0.1 + 0.1 * p);
    g.fillRect(r.x, r.y, r.w, r.h);
    g.fillStyle = alpha(PURPLE, 0.55);
    g.fillRect(...fromEdge(r, dir, p));
    // The leading edge: where the fill will meet you on the beat.
    const [dx, dy] = STEP[dir];
    const edge = 6 * G.s;
    const [x, y, w, h] = fromEdge(r, dir, p);
    g.fillStyle = PURPLE_HI;
    if (dx) g.fillRect(dx < 0 ? x + w - edge : x, y, edge, h);
    if (dy) g.fillRect(x, dy < 0 ? y + h - edge : y, w, edge);
    return;
  }
  const p = a.progress;
  const parried = verdict !== undefined && verdict !== "miss";
  if (!parried) {
    g.fillStyle = alpha(PURPLE, 1 - p * p);
    g.fillRect(r.x, r.y, r.w, r.h);
    return;
  }
  // A parry throws an orange bolt from the player back to the boss.
  const k = easeOut(p);
  const sx = G.px + (G.bx - G.px) * k;
  const sy = G.py + (G.by - G.py) * k;
  const size = (verdict === "on-time" ? 26 : 16) * G.s;
  g.fillStyle = ORANGE;
  g.save();
  g.translate(sx, sy);
  g.rotate(k * Math.PI * 2);
  g.fillRect(-size / 2, -size / 2, size, size);
  g.restore();
}

/** The Drum Lich: a spiked purple star with one eye, breathing on the beat. */
/**
 * The boss's death: it seizes and flashes bone, then bursts into its spikes,
 * which fly out and fade, while two purple rings blow outward.
 */
function drawBossDeath(g: CanvasRenderingContext2D, G: Geometry, p: number, reducedMotion: boolean): void {
  const { bx, by, br } = G;
  const spikes = 9;
  const inner = br * 0.66;
  const seize = Math.min(1, p / 0.3);
  const burst = Math.max(0, (p - 0.3) / 0.7);
  const shake = reducedMotion || burst > 0 ? 0 : seize * 6 * G.s;
  const cx = bx + Math.sin(p * 160) * shake;
  const cy = by + Math.cos(p * 130) * shake;

  for (const [delay, color] of [[0, PURPLE], [0.15, PURPLE_HI]] as const) {
    const q = Math.max(0, (burst - delay) / (1 - delay));
    if (q <= 0 || q >= 1) continue;
    const r = br * (1 + q * 5);
    const thick = br * 0.35 * (1 - q);
    g.fillStyle = alpha(color, 1 - q);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.arc(cx, cy, Math.max(0, r - thick), 0, Math.PI * 2, true);
    g.fill();
  }

  const k = easeOut(burst);
  const swell = 1 + 0.15 * seize;
  for (let i = 0; i < spikes; i++) {
    const a = (i * 2 * Math.PI) / spikes;
    const half = Math.PI / spikes;
    const d = k * br * 3.2;
    g.save();
    g.translate(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    g.rotate(k * (i % 2 ? 2.4 : -2.4));
    const strobe = burst === 0 && seize > 0.4 && Math.floor(p * 40) % 2 === 1;
    g.fillStyle = burst > 0 ? alpha(PURPLE, 1 - burst) : strobe ? BONE : PURPLE;
    g.beginPath();
    g.moveTo(Math.cos(a - half) * inner, Math.sin(a - half) * inner);
    g.lineTo(Math.cos(a) * br * swell, Math.sin(a) * br * swell);
    g.lineTo(Math.cos(a + half) * inner, Math.sin(a + half) * inner);
    g.lineTo(0, 0);
    g.closePath();
    g.fill();
    g.restore();
  }

  // The eye shrinks to nothing as the body bursts.
  const eye = br * 0.24 * (1 - k);
  if (eye > 0.5) {
    g.fillStyle = BONE;
    g.beginPath();
    g.arc(cx, cy, eye, 0, Math.PI * 2);
    g.fill();
  }
}

/** The player's block shattering into sixteen orange pieces that fly out, spin, fall and fade. */
function drawPlayerShatter(g: CanvasRenderingContext2D, G: Geometry, p: number): void {
  const size = G.half * 2;
  const k = easeOut(p);
  for (const sh of PLAYER_SHARDS) {
    g.save();
    g.translate(G.px + (sh.x + sh.vx * 0.45 * k) * size * 1.4, G.py + (sh.y + sh.vy * 0.45 * k + 1.2 * p * p) * size * 1.4);
    g.rotate(sh.spin * k * Math.PI);
    g.fillStyle = alpha(p < 0.1 ? BONE : ORANGE, 1 - p * p);
    // Pieces start a little larger than a quarter block, so the burst reads as the block itself breaking.
    const q = (size / 2.2) * (1 - 0.5 * p);
    g.fillRect(-q / 2, -q / 2, q, q);
    g.restore();
  }
}

function drawBoss(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView, attacks: Attack[], pulse: number): void {
  const windup = attacks.filter((a) => a.state === "windup").reduce((m, a) => Math.max(m, a.progress), 0);
  const hurt = attacks.some((a) => a.state === "strike" && a.progress > 0.7 && (v.verdicts.get(a.id) ?? "miss") !== "miss");
  const { bx, by, br } = G;
  const spikes = 9;
  const outer = br * (1 + 0.07 * pulse + 0.18 * windup);
  const inner = br * 0.66;
  const turn = v.t * 0.35 + windup * 0.4;

  // Three satellites orbit on the bar.
  for (let i = 0; i < 3; i++) {
    const a = v.t * 0.9 + (i * Math.PI * 2) / 3;
    const d = br * 1.75;
    const q = br * (0.16 + 0.05 * pulse);
    g.save();
    g.translate(bx + Math.cos(a) * d, by + Math.sin(a) * d * 0.55);
    g.rotate(a * 2);
    g.fillStyle = alpha(PURPLE, 0.75);
    g.fillRect(-q / 2, -q / 2, q, q);
    g.restore();
  }

  g.fillStyle = hurt ? BONE : PURPLE;
  g.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = turn + (i * Math.PI) / spikes;
    const x = bx + Math.cos(a) * r;
    const y = by + Math.sin(a) * r;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.closePath();
  g.fill();

  // A hexagonal socket, and an eye that looks where the next attack comes from.
  g.fillStyle = INK;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = -turn * 0.5 + (i * Math.PI) / 3;
    const x = bx + Math.cos(a) * br * 0.46;
    const y = by + Math.sin(a) * br * 0.46;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.closePath();
  g.fill();
  const next = attacks.find((a) => a.state === "windup");
  const [lx, ly] = next?.direction ? STEP[next.direction] : [0, 1];
  g.fillStyle = BONE;
  g.beginPath();
  g.arc(bx, by, br * 0.24, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = windup > 0 ? PURPLE : INK;
  g.beginPath();
  g.arc(bx + lx * br * 0.11, by + ly * br * 0.11, br * (0.09 + 0.04 * windup), 0, Math.PI * 2);
  g.fill();
}

function hairline(g: CanvasRenderingContext2D, G: Geometry, y: number, frac: number, color: string, label: string, value: string, labelAbove: boolean): void {
  const pad = 28 * G.s;
  const thick = Math.max(3, 4 * G.s);
  const w = G.w - pad * 2;
  g.fillStyle = alpha(color, 0.2);
  g.fillRect(pad, y, w, thick);
  g.fillStyle = color;
  g.fillRect(pad, y, w * Math.max(0, Math.min(1, frac)), thick);
  const ty = labelAbove ? y - 10 * G.s : y + thick + 22 * G.s;
  g.fillStyle = BONE;
  g.font = `700 ${12 * G.s}px ${DISPLAY}`;
  g.textAlign = "left";
  g.fillText(label, pad, ty);
  g.font = `500 ${12 * G.s}px ${MONO}`;
  g.textAlign = "right";
  g.fillText(value, pad + w, ty);
  g.textAlign = "left";
}

/** Draw the arena. Every shape is a function of song time, the cues, and the verdicts so far. */
export function drawArena(canvas: HTMLCanvasElement, v: ArenaView): void {
  const { g, w, h } = fit(canvas);
  const s = Math.min(w, h) / 820;
  const G: Geometry = { w, h, s, px: w / 2, py: h * 0.6, half: 19 * s, lane: 62 * s, bx: w / 2, by: h * 0.24, br: Math.min(w, h) * 0.1 };
  const pulse = beatPulse(v.grid, v.t) * (v.reducedMotion ? 0.4 : 1);
  const outro = v.outro ?? null;
  const attacks = v.timeline && !outro ? attacksAt(v.timeline, v.t) : [];

  g.fillStyle = INK;
  g.fillRect(0, 0, w, h);
  g.fillStyle = alpha(PURPLE, 0.09 * pulse);
  g.fillRect(0, 0, w, h);

  // A miss shakes the whole arena for the length of the strike.
  const hit = attacks.find((a) => a.state === "strike" && v.verdicts.get(a.id) === "miss");
  g.save();
  if (hit && !v.reducedMotion) {
    const amp = (1 - hit.progress) * 12 * s;
    g.translate(Math.sin(v.t * 90) * amp, Math.cos(v.t * 110) * amp);
  }
  if (outro?.kind === "lost" && !v.reducedMotion && outro.progress < 0.35) {
    const amp = (1 - outro.progress / 0.35) * 16 * s;
    g.translate(Math.sin(outro.progress * 220) * amp, Math.cos(outro.progress * 180) * amp);
  }

  for (const a of attacks) drawAttack(g, G, a, v.verdicts.get(a.id));
  if (outro?.kind === "won") drawBossDeath(g, G, outro.progress, v.reducedMotion);
  else drawBoss(g, G, v, attacks, pulse);

  if (outro?.kind === "lost") {
    drawPlayerShatter(g, G, outro.progress);
    g.restore();
    drawHud(g, G, v);
    return;
  }

  // The player: an orange block. A press raises a shield on that side.
  const since = v.t - v.pressAt;
  const flash = since >= 0 ? Math.max(0, 1 - since / 0.16) : 0;
  const size = G.half * 2 * (1 + 0.08 * pulse);
  g.fillStyle = hit ? BONE : ORANGE;
  g.save();
  g.translate(G.px, G.py);
  if (flash > 0 && v.pressDir && !v.reducedMotion) g.rotate((STEP[v.pressDir][0] || STEP[v.pressDir][1]) * 0.12 * flash);
  g.beginPath();
  g.roundRect(-size / 2, -size / 2, size, size, 4 * s);
  g.fill();
  g.restore();
  if (flash > 0 && v.pressDir) {
    const [dx, dy] = STEP[v.pressDir];
    const off = G.half + 12 * s;
    const long = 70 * s;
    const thin = 9 * s;
    g.fillStyle = alpha(ORANGE, flash);
    if (dx) g.fillRect(G.px + dx * off - thin / 2, G.py - long / 2, thin, long);
    else g.fillRect(G.px - long / 2, G.py + dy * off - thin / 2, long, thin);
  }
  g.restore();

  drawHud(g, G, v);

  if (v.feedback && v.t >= v.feedback.at && v.t - v.feedback.at < 0.8) {
    const age = (v.t - v.feedback.at) / 0.8;
    const [, word = v.feedback.text, ms = ""] = /^(.*?)\s*([+−-]\d+ ms)?$/.exec(v.feedback.text) ?? [];
    const lift = v.reducedMotion ? 0 : easeOut(age) * 14 * s;
    g.globalAlpha = 1 - age ** 2;
    // On the diagonal below right of the player, where no lane runs.
    const fx = G.px + G.lane / 2 + 22 * s;
    const fy = G.py + G.lane / 2 + 44 * s;
    g.fillStyle = VERDICT_INK[v.feedback.verdict];
    g.font = `800 ${30 * s}px ${DISPLAY}`;
    g.fillText(word, fx, fy - lift);
    if (ms) {
      g.fillStyle = BONE;
      g.font = `500 ${13 * s}px ${MONO}`;
      g.fillText(ms, fx + 2 * s, fy + 24 * s - lift);
    }
    g.globalAlpha = 1;
    g.textAlign = "left";
  }
}

function drawHud(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  const { s, h } = G;
  if (v.combat) {
    const c = v.combat;
    // The damage the boss has taken, large, beside the boss.
    const x = G.bx + G.br + 36 * s;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.fillStyle = BONE;
    g.font = `700 ${12 * s}px ${DISPLAY}`;
    g.fillText("DAMAGE TAKEN", x, G.by - 30 * s);
    g.fillStyle = PURPLE_HI;
    g.font = `800 ${64 * s}px ${DISPLAY}`;
    g.fillText(String(Math.round(damageTaken(c))), x, G.by + 30 * s);
    hairline(g, G, h - 44 * s, c.player!.hp / c.player!.max, ORANGE, "YOU", `${c.combo > 1 ? `×${c.combo}   ` : ""}${Math.ceil(c.player!.hp)}`, false);
  }
}
