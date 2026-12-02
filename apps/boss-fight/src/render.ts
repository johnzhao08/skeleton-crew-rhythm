import type { BeatGrid, CueTimeline, Verdict } from "@skeleton-crew/engine";
import type { Score } from "@skeleton-crew/game";
import { PLAYER_ORANGE, type BossDef, type Theme } from "./bosses.ts";
import type { Direction } from "./game.ts";
import { drawMaestro, drawMaestroDeath, drawWispGhost } from "./maestro.ts";
import { attacksAt, beatPulse, bossClock, bossMoves, bossPlace, bossSplits, countdownAt, countdownTimes, damageChips, damageCounter, damageTop, edgeWave, FIGHT_HOLD, healthGhost, launchAt, maestroSpot, shockFronts, sineEnvelope, sineWave, throwerAt, punch, restAmount, restSpot, shards, songProgress, piecesAt, spring, wavesAt, type Attack, type BossMove, type Hit, type Piece, type Split } from "./visuals.ts";

export interface ArenaView {
  /** Visual song time: heard time plus the player's visual offset. */
  t: number;
  timeline: CueTimeline | null;
  grid: Pick<BeatGrid, "beatAt" | "timeAt"> | null;
  combat: Score | null;
  /** Latest verdict for each slam so far, by slam id, to draw parries and hits. */
  verdicts: ReadonlyMap<string, Verdict>;
  /** Latest feedback, shown for a moment after `at` (visual song time, seconds). */
  feedback: { text: string; verdict: Verdict; at: number } | null;
  /** Visual song time and direction of the last parry press, for the shield flash. */
  pressAt: number;
  pressDir: Direction | null;
  reducedMotion: boolean;
  /** Damage dealt to the boss, each stamped with the visual song time it landed. */
  hits: readonly Hit[];
  /** Hits on the player, each with the visual song time and the health after it. */
  playerHits: readonly { at: number; hp: number }[];
  /** Visual song time of the last combo increment. */
  comboAt: number;
  /** Visual song time of the first warning, for the countdown; null outside a fight. */
  go: number | null;
  /** The countdown's last label at `go`. Default FIGHT. */
  goLabel?: string;
  /** Where the fight starts and the song ends, for the progress line; null outside a fight. */
  span: { start: number; end: number } | null;
  /** The end-of-fight animation: the boss dying (won) or the player shattering (lost), 0 to 1, and wall-clock seconds since it began. */
  outro?: { kind: "won" | "lost"; progress: number; since?: number } | null;
  /** The boss in view: its look, nameplate and colours. */
  boss: Pick<BossDef, "id" | "name" | "theme">;
  /** Wall-clock seconds, used only to float the boss on screens with no fight timeline (menu, title). */
  idleClock?: number;
}

const PLAYER_SHARDS = shards(7);

// The world: one danger colour from the boss in view, one player colour (orange), on the boss's ground.
// The boss's colours are set from the view at the start of each drawArena call.
let INK = "";
let DANGER = "";
let DANGER_HI = "";
const ORANGE = PLAYER_ORANGE;
let BONE = "";
let MUTE = "";
let VERDICT_INK: Record<Verdict, string>;
function useTheme(t: Theme): void {
  ({ ink: INK, danger: DANGER, dangerHi: DANGER_HI, bone: BONE, mute: MUTE } = t);
  VERDICT_INK = { "on-time": ORANGE, early: BONE, late: BONE, miss: DANGER_HI };
}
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
  /** The boss's resting height at the top, where it waits before the fight; the countdown sits under it. */
  topY: number;
  /** Device pixels per CSS pixel, to line canvas drawing up with the HTML buttons. */
  dpr: number;
}

/** Where the boss rests on each side: at the far end of that side's lane, clear of the screen edge. */
function station(G: Pick<Geometry, "w" | "h" | "px" | "py" | "br">, dir: Direction): [number, number] {
  const side = Math.max(G.br * 1.5, G.w * 0.13);
  switch (dir) {
    case "up":
      return [G.px, G.h * 0.22];
    case "down":
      return [G.px, G.h * 0.84];
    case "left":
      return [side, G.py];
    case "right":
      return [G.w - side, G.py];
  }
}

/** Angle and distance of a station from the player, so a hop swings around the player instead of through it. */
function polar(G: Pick<Geometry, "w" | "h" | "px" | "py" | "br">, dir: Direction): [number, number] {
  const [x, y] = station(G, dir);
  return [Math.atan2(y - G.py, x - G.px), Math.hypot(x - G.px, y - G.py)];
}

/** Moves are a function of the cues alone, so work them out once per timeline. */
const MOVES = new WeakMap<CueTimeline, BossMove[]>();
function movesFor(timeline: CueTimeline | null): BossMove[] {
  if (!timeline) return [];
  let m = MOVES.get(timeline);
  if (!m) MOVES.set(timeline, (m = bossMoves(timeline)));
  return m;
}

/** Splits, like moves, are a function of the cues alone. */
const SPLITS = new WeakMap<CueTimeline, Split[]>();
function splitsFor(timeline: CueTimeline | null, moves: readonly BossMove[]): Split[] {
  if (!timeline) return [];
  let m = SPLITS.get(timeline);
  if (!m) SPLITS.set(timeline, (m = bossSplits(timeline, moves)));
  return m;
}

interface BossBody {
  x: number;
  y: number;
  /** Stretch along `angle` (above 1) or squash (below 1); the other axis keeps the area. */
  stretch: number;
  angle: number;
  /** Seconds since the last landing, or null before the first hop. */
  landed: number | null;
  /** The side the boss stands on, or is hopping to. */
  side: Direction;
}

/**
 * The boss's body at song time t. A hop springs around the player, overshooting and settling;
 * it stretches along its path on the way and squashes flat against the edge on landing.
 */
function bossBody(G: Pick<Geometry, "w" | "h" | "px" | "py" | "br">, moves: readonly BossMove[], t: number, reducedMotion: boolean): BossBody {
  const place = bossPlace(moves, t);
  const [a0, r0] = polar(G, place.from);
  const [a1, r1] = polar(G, place.to);
  let d = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
  if (Math.abs(Math.abs(d) - Math.PI) < 1e-6) {
    // Straight across: left and right swing over the top, up and down swing round the right.
    const mid = Math.abs(Math.cos(a0)) > 0.5 ? -Math.PI / 2 : 0;
    const ahead = (sign: number) => Math.abs(Math.atan2(Math.sin(a0 + (sign * Math.PI) / 2 - mid), Math.cos(a0 + (sign * Math.PI) / 2 - mid)));
    d = ahead(1) <= ahead(-1) ? Math.PI : -Math.PI;
  }
  const e = reducedMotion ? 1 - (1 - place.k) ** 3 : spring(place.k);
  // The swing past the station is the same size on every hop, so a hop across the arena does not fling the boss off screen.
  const a = a0 + d * Math.min(1, e) + Math.sign(d) * Math.max(0, e - 1) * (Math.PI / 2);
  const r = r0 + (r1 - r0) * Math.min(1, e);
  const x = Math.max(G.br * 0.9, Math.min(G.w - G.br * 0.9, G.px + Math.cos(a) * r));
  const y = Math.max(G.br * 0.9, Math.min(G.h - G.br * 0.9, G.py + Math.sin(a) * r));
  const landed = place.landedAt === null || place.k < 1 ? null : t - place.landedAt;
  let stretch = 1;
  let angle = a + Math.PI / 2;
  if (!reducedMotion && place.k < 1) stretch = 1 + 0.3 * Math.sin(Math.PI * place.k);
  else if (!reducedMotion && landed !== null && landed < 0.5) {
    // Squash against the edge, then wobble back to round.
    stretch = 1 - 0.28 * Math.exp(-landed * 9) * Math.cos(landed * 34);
    angle = a;
  }
  return { x, y, stretch, angle, landed, side: place.to };
}

/** The step from the player toward a side, for the eye and the landing kick. */
const toward = (dir: Direction) => STEP[dir];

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

/** The part of a lane between `a` and `b`, measured from its screen edge toward the player. */
function span(r: ReturnType<typeof laneRect>, dir: Direction, a: number, b: number): [number, number, number, number] {
  const lo = Math.max(0, Math.min(r.len, a));
  const hi = Math.max(lo, Math.min(r.len, b));
  if (dir === "up") return [r.x, r.y + lo, r.w, hi - lo];
  if (dir === "down") return [r.x, r.y + r.h - hi, r.w, hi - lo];
  if (dir === "left") return [r.x + lo, r.y, hi - lo, r.h];
  return [r.x + r.w - hi, r.y, hi - lo, r.h];
}

/** How far the boss's resting spot on a side is from that screen edge, along the lane. */
function stationDepth(G: Geometry, dir: Direction): number {
  const [x, y] = station(G, dir);
  return dir === "up" ? y : dir === "down" ? G.h - y : dir === "left" ? x : G.w - x;
}

/**
 * An attack. Its lane shows faintly from the warning, but the fill only leaves once the boss
 * stands on that side, growing out of the boss's body so its leading edge meets you on the slam.
 * An attack from a side the boss is not on (two at once) comes in from the screen edge.
 * When the boss would get there too late, a piece split off it throws the attack from the same spot.
 */
function drawAttack(g: CanvasRenderingContext2D, G: Geometry, moves: readonly BossMove[], t: number, a: Attack, verdict: Verdict | undefined, shock = false): void {
  const dir = a.direction ?? "up";
  const r = laneRect(G, dir);
  const fromBoss = a.direction !== null && throwerAt(moves, a.at).side === dir;
  const origin = fromBoss ? stationDepth(G, dir) : 0;
  if (a.state === "windup") {
    g.fillStyle = alpha(DANGER, 0.06 + 0.08 * a.progress);
    g.fillRect(r.x, r.y, r.w, r.h);
    const launch = launchAt(moves, a, true);
    if (t < launch) return;
    const f = Math.min(1, (t - launch) / Math.max(1e-6, a.at - launch));
    if (shock) return drawShock(g, G, dir, origin, shockFronts(f), 0);
    const front = origin + (r.len - origin) * f;
    const [x, y, w, h] = span(r, dir, origin, front);
    g.fillStyle = alpha(DANGER, 0.55);
    g.fillRect(x, y, w, h);
    // The leading edge: where the fill will meet you on the beat.
    const [dx, dy] = STEP[dir];
    const edge = 6 * G.s;
    g.fillStyle = DANGER_HI;
    if (dx) g.fillRect(dx < 0 ? x + w - edge : x, y, edge, h);
    if (dy) g.fillRect(x, dy < 0 ? y + h - edge : y, w, edge);
    return;
  }
  const p = a.progress;
  const parried = verdict !== undefined && verdict !== "miss";
  if (!parried && shock) return drawShock(g, G, dir, origin, shockFronts(1), p);
  if (!parried) {
    g.fillStyle = alpha(DANGER, 1 - p * p);
    g.fillRect(...span(r, dir, origin, r.len));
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

/**
 * The maestro's attack: concentric crescents bowed toward the player, travelling down the lane.
 * `fronts` are each arc's share of the way from the thrower (`origin`, along the lane from the
 * screen edge) to the player's edge, lead first. On a miss (`burst` 0 to 1 through the strike)
 * the arcs carry on through the player, widening and fading.
 */
function drawShock(g: CanvasRenderingContext2D, G: Geometry, dir: Direction, origin: number, fronts: readonly number[], burst: number): void {
  const r = laneRect(G, dir);
  // Lane-local axes: x runs from the screen edge toward the player, y across the lane.
  const ends: Record<Direction, [number, number, number]> = {
    up: [G.px, 0, Math.PI / 2],
    down: [G.px, G.h, -Math.PI / 2],
    left: [0, G.py, 0],
    right: [G.w, G.py, Math.PI],
  };
  const [ox, oy, rot] = ends[dir];
  const through = burst > 0 ? easeOut(burst) * (G.half * 2 + 20 * G.s) : 0;
  g.save();
  g.translate(ox, oy);
  g.rotate(rot);
  fronts.forEach((q, i) => {
    if (q <= 0 && burst === 0) return;
    const x = origin + (r.len - origin) * q + through;
    const wide = G.lane * (0.45 + 0.55 * q) * (1 + 0.6 * burst);
    const bow = G.lane * (0.45 + 0.55 * q) * 0.45;
    const thick = (i === 0 ? 11 : 8) * G.s;
    // Tapered at the tips: two curves through the same ends, the outer bowed by `bow`, the inner by `bow - thick`.
    g.fillStyle = i === 0 ? alpha(DANGER_HI, 1 - burst * burst) : alpha(DANGER, (1 - i * 0.22) * (1 - burst * burst));
    g.beginPath();
    g.moveTo(x - bow, -wide);
    g.quadraticCurveTo(x + bow, 0, x - bow, wide);
    g.quadraticCurveTo(x + bow - thick * 2, 0, x - bow, -wide);
    g.fill();
  });
  g.restore();
}

/** The Drum Star: a spiked purple star with one eye, breathing on the beat. */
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

  for (const [delay, color] of [[0, DANGER], [0.15, DANGER_HI]] as const) {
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
    g.fillStyle = burst > 0 ? alpha(DANGER, 1 - burst) : strobe ? BONE : DANGER;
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

function drawBoss(g: CanvasRenderingContext2D, G: Geometry & { lookX: number; lookY: number }, v: ArenaView, attacks: Attack[], pulse: number): void {
  const windup = attacks.filter((a) => a.state === "windup").reduce((m, a) => Math.max(m, a.progress), 0);
  const hurt = attacks.some((a) => a.state === "strike" && a.progress > 0.7 && (v.verdicts.get(a.id) ?? "miss") !== "miss");
  if (v.boss.id === "maestro") return drawMaestro(g, G, v.t, attacks, windup, hurt, pulse, v.boss.theme);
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
    g.fillStyle = alpha(DANGER, 0.75);
    g.fillRect(-q / 2, -q / 2, q, q);
    g.restore();
  }

  g.fillStyle = hurt ? BONE : DANGER;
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
  // The eye watches the player: (lookX, lookY) is the unit step from the boss toward them.
  const lx = G.lookX;
  const ly = G.lookY;
  g.fillStyle = BONE;
  g.beginPath();
  g.arc(bx, by, br * 0.24, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = windup > 0 ? DANGER : INK;
  g.beginPath();
  g.arc(bx + lx * br * 0.11, by + ly * br * 0.11, br * (0.09 + 0.04 * windup), 0, Math.PI * 2);
  g.fill();
}

/**
 * A piece split off the boss: a small spiked star that springs from where the boss was to the
 * attack's side, throws the attack from there, and melts back into the boss when it lands on it.
 * With reduced motion it fades in on its side instead of flying.
 */
function drawPiece(g: CanvasRenderingContext2D, G: Geometry, moves: readonly BossMove[], v: ArenaView, p: Piece, pulse: number): void {
  const [ax, ay] = station(G, p.side);
  let x = ax;
  let y = ay;
  let size = 1;
  let fade = 1;
  if (p.state === "fly") {
    if (v.reducedMotion) fade = p.k;
    else {
      // Swing around the player like a hop, from where the boss stood as the piece broke off.
      const from = bossBody(G, moves, p.leaveAt, false);
      const a0 = Math.atan2(from.y - G.py, from.x - G.px);
      const r0 = Math.hypot(from.x - G.px, from.y - G.py);
      const [a1, r1] = polar(G, p.side);
      let d = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
      if (Math.abs(Math.abs(d) - Math.PI) < 1e-6) d = Math.PI;
      const e = spring(p.k);
      const a = a0 + d * e;
      const r = r0 + (r1 - r0) * Math.min(1, e);
      x = G.px + Math.cos(a) * r;
      y = G.py + Math.sin(a) * r;
      size = 0.6 + 0.4 * Math.min(1, p.k * 2);
    }
  } else if (p.state === "merge") {
    size = 1 - p.k;
    fade = 1 - p.k;
  }
  const r = G.br * 0.5 * size * (1 + 0.07 * pulse);
  if (r <= 0) return;
  if (v.boss.id === "maestro") drawWispGhost(g, x, y, r, fade, v.t, pulse, v.boss.theme);
  else {
    const turn = -v.t * 1.4;
    g.fillStyle = alpha(DANGER, 0.95 * fade);
    g.beginPath();
    for (let i = 0; i < 12; i++) {
      const q = i % 2 ? r * 0.62 : r;
      const a = turn + (i * Math.PI) / 6;
      if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.closePath();
    g.fill();
    g.fillStyle = alpha(BONE, fade);
    g.beginPath();
    g.arc(x, y, r * 0.28, 0, Math.PI * 2);
    g.fill();
  }
  // The boss taking it back: a bright ring blows outward.
  if (p.state === "merge" && !v.reducedMotion) {
    g.strokeStyle = alpha(DANGER_HI, 1 - p.k);
    g.lineWidth = 3 * G.s;
    g.beginPath();
    g.arc(ax, ay, G.br * (0.6 + 0.9 * p.k), 0, Math.PI * 2);
    g.stroke();
  }
}

/**
 * A wave of small blocks along one screen edge, springing in from the edge one after another,
 * starting beside the boss and running outward. Drawn under the lanes: it never hurts.
 */
function drawWave(g: CanvasRenderingContext2D, G: Geometry, side: Direction, age: number): void {
  const vertical = side === "left" || side === "right";
  const len = vertical ? G.h : G.w;
  const cell = 30 * G.s;
  const n = Math.max(8, Math.floor(len / cell));
  const pitch = len / n;
  const thick = pitch * 0.62;
  const origin = vertical ? G.py / G.h : G.px / G.w;
  const out = edgeWave(age, n, origin);
  for (let i = 0; i < n; i++) {
    const k = out[i]!;
    if (k <= 0) continue;
    const u = (i + 0.5) / n;
    // Blocks next to the boss reach furthest.
    const depth = 64 * G.s * (0.45 + 0.55 * Math.max(0, 1 - Math.abs(u - origin) * 2.2)) * k;
    const along = i * pitch + (pitch - thick) / 2;
    g.fillStyle = alpha(k > 1 ? DANGER_HI : DANGER, 0.35 + 0.35 * Math.min(1, k));
    if (side === "left") g.fillRect(0, along, depth, thick);
    else if (side === "right") g.fillRect(G.w - depth, along, depth, thick);
    else if (side === "up") g.fillRect(along, 0, thick, depth);
    else g.fillRect(along, G.h - depth, thick, depth);
  }
}

/**
 * The maestro's wave: a filled band from one screen edge whose inner side is a sine, its crests
 * running in from both ends and swelling as they converge on the boss. Drawn under the lanes.
 */
function drawSineWave(g: CanvasRenderingContext2D, G: Geometry, side: Direction, age: number): void {
  const vertical = side === "left" || side === "right";
  const len = vertical ? G.h : G.w;
  const n = Math.max(40, Math.round(len / (6 * G.dpr)));
  const origin = vertical ? G.py / G.h : G.px / G.w;
  const env = sineEnvelope(age, n, origin);
  const wave = sineWave(age, n, origin);
  const reach = 60 * G.s;
  // A point `a` along the edge and `d` in from it, on screen.
  const pt = (a: number, d: number): [number, number] =>
    side === "left" ? [d, a] : side === "right" ? [G.w - d, a] : side === "up" ? [a, d] : [a, G.h - d];
  // Never below the edge: the swell holds the band out and the sine rides on it.
  const depth = env.map((e, i) => reach * (0.55 * e + 0.45 * wave[i]!));
  const along = (i: number) => ((i + 0.5) / n) * len;
  g.fillStyle = alpha(DANGER, 0.5);
  g.beginPath();
  g.moveTo(...pt(0, 0));
  g.lineTo(...pt(0, depth[0]!));
  for (let i = 0; i < n - 1; i++) g.quadraticCurveTo(...pt(along(i), depth[i]!), ...pt((along(i) + along(i + 1)) / 2, (depth[i]! + depth[i + 1]!) / 2));
  g.lineTo(...pt(len, depth[n - 1]!));
  g.lineTo(...pt(len, 0));
  g.closePath();
  g.fill();
}

/** Draw the arena. Every shape is a function of song time, the cues, and the verdicts so far. */
export function drawArena(canvas: HTMLCanvasElement, v: ArenaView): void {
  useTheme(v.boss.theme);
  const { g, w, h, dpr } = fit(canvas);
  const s = Math.min(w, h) / 820;
  const base = { w, h, px: w / 2, py: h * 0.6, br: Math.min(w, h) * 0.1 };
  const moves = movesFor(v.timeline);
  const body = bossBody(base, moves, v.t, v.reducedMotion);
  // The maestro drifts about in quiet stretches and roams the whole screen in long ones (see maestroSpot).
  // Its spot is a function of song time alone, so in the outro, with song time frozen, it bursts where it floated to.
  const outro = v.outro ?? null;
  // After you fall, the boss glides off to the empty side beside the end card and keeps idling there.
  // Song time is frozen, so its motion carries on from the frozen time on the wall clock (nothing is judged now).
  const fallen = outro?.kind === "lost" ? Math.max(0, outro.since ?? 0) : 0;
  const rest = outro?.kind === "lost" ? restAmount(fallen) : 0;
  const home = restSpot(w, h, w / dpr > 860);
  const clock = outro?.kind === "lost" ? v.t + fallen : bossClock(v.timeline, v.t, v.idleClock);
  let sway = 0;
  if (v.boss.id === "maestro") {
    const opts = { area: { w, h, px: base.px, py: base.py, keepOut: base.br * 1.6 + 40 * s, margin: base.br * 1.1, bottom: base.br * 1.2 + 70 * s }, br: base.br, reducedMotion: v.reducedMotion, idleClock: v.idleClock };
    const spot = maestroSpot(body, v.timeline, v.t, opts);
    const settled = rest > 0 ? maestroSpot(home, null, clock, { ...opts, idleClock: clock }) : spot;
    body.x = spot.x + (settled.x - spot.x) * rest;
    body.y = spot.y + (settled.y - spot.y) * rest;
    sway = spot.sway + (settled.sway - spot.sway) * rest;
  } else if (rest > 0) {
    body.x += (home.x - body.x) * rest;
    body.y += (home.y - body.y) * rest;
  }
  // A boss frozen mid-hop or mid-squash eases back to round as it goes.
  body.stretch = 1 + (body.stretch - 1) * (1 - rest);
  const G: Geometry = { ...base, s, half: 19 * s, lane: 62 * s, bx: body.x, by: body.y, topY: station(base, "up")[1], dpr };
  const pulse = beatPulse(v.grid, v.t) * (v.reducedMotion ? 0.4 : 1);
  const attacks = v.timeline && !outro ? attacksAt(v.timeline, v.t) : [];

  g.fillStyle = INK;
  g.fillRect(0, 0, w, h);
  g.fillStyle = alpha(DANGER, 0.09 * pulse);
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
  // Each landing kicks the arena toward that side, and it springs back.
  if (!v.reducedMotion && !outro && body.landed !== null && body.landed < 0.4) {
    const [dx, dy] = toward(body.side);
    const kick = 7 * s * Math.exp(-body.landed * 10) * Math.cos(body.landed * 30);
    g.translate(dx * kick, dy * kick);
  }

  if (!v.reducedMotion && !outro) for (const wave of v.timeline ? wavesAt(v.timeline, moves, v.t, true) : []) (v.boss.id === "maestro" ? drawSineWave : drawWave)(g, G, wave.side, wave.age);
  for (const a of attacks) drawAttack(g, G, moves, v.t, a, v.verdicts.get(a.id), v.boss.id === "maestro");
  if (!outro) for (const p of piecesAt(splitsFor(v.timeline, moves), v.t)) drawPiece(g, G, moves, v, p, pulse);
  if (outro?.kind === "won" && v.boss.id === "maestro") drawMaestroDeath(g, G, outro.progress, v.boss.theme);
  else if (outro?.kind === "won") drawBossDeath(g, G, outro.progress, v.reducedMotion);
  else {
    // Draw the boss at the origin inside its squash and stretch, which keeps its area.
    g.save();
    g.translate(G.bx, G.by);
    g.rotate(body.angle);
    g.scale(body.stretch, 1 / body.stretch);
    g.rotate(-body.angle);
    if (sway) g.rotate(sway);
    const look = Math.hypot(G.px - G.bx, G.py - G.by) || 1;
    // The body spins and sways on bossClock, so it keeps moving on the menu and title too.
    drawBoss(g, { ...G, bx: 0, by: 0, lookX: (G.px - G.bx) / look, lookY: (G.py - G.by) / look }, { ...v, t: clock }, attacks, pulse);
    g.restore();
  }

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

  drawFeedback(g, G, v);
}

// ---------- HUD ----------
// Every number and motion here is a function of v.t and events stamped in the same visual song time.

/** A solid colour between two hex colours, `k` of the way from `a` to `b`. */
function mix(a: string, b: string, k: number): string {
  const q = Math.max(0, Math.min(1, k));
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const c = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * q));
  return `rgb(${c[0]} ${c[1]} ${c[2]})`;
}

/** Fill text with every digit in a cell as wide as "0", so a changing number never jitters. Returns the width drawn. */
function fillTabular(g: CanvasRenderingContext2D, text: string, x: number, y: number): number {
  const cell = g.measureText("0").width;
  const align = g.textAlign;
  g.textAlign = "center";
  let cx = x;
  for (const ch of text) {
    const wide = /\d/.test(ch) ? cell : g.measureText(ch).width;
    g.fillText(ch, cx + wide / 2, y);
    cx += wide;
  }
  g.textAlign = align;
  return cx - x;
}

/** A small text size scaled with the arena, but never below three quarters of its design size, so it stays readable on phones. */
const small = (n: number, s: number) => Math.max(n * s, n * 0.75);

const clock = (t: number) => {
  const sec = Math.max(0, Math.floor(t));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};

function drawHud(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  g.save();
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  drawProgress(g, G, v);
  drawNameplate(g, G, v);
  if (v.combat) {
    // The damage counter belongs to a fight: the title screen and a stopped fight's end card show none.
    // During an outro it fades out over the first half, leaving the result card as the one total.
    const fade = v.outro ? Math.max(0, 1 - v.outro.progress / 0.5) : 1;
    if (v.span && fade > 0) drawDamage(g, G, v, fade);
    drawPlayerBar(g, G, v);
    if (!v.outro && v.span) drawCombo(g, G, v);
  }
  if (!v.outro) drawCountdown(g, G, v);
  g.restore();
}

/** A danger-coloured hairline across the very top: the song so far. */
function drawProgress(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  if (!v.span) return;
  const thick = Math.max(2, 3 * G.s);
  g.fillStyle = alpha(DANGER, 0.2);
  g.fillRect(0, 0, G.w, thick);
  g.fillStyle = DANGER;
  g.fillRect(0, 0, G.w * songProgress(v.t, v.span.start, v.span.end), thick);
}

/** The boss's name top centre with a short danger-coloured bar under it, and the song clock during a fight. */
function drawNameplate(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  const { s } = G;
  const y = 40 * s;
  g.textAlign = "center";
  g.fillStyle = BONE;
  g.font = `800 ${small(14, s)}px ${DISPLAY}`;
  g.letterSpacing = `${(small(14, s) * 0.08).toFixed(2)}px`;
  g.fillText(v.boss.name.toUpperCase(), G.w / 2, y);
  g.letterSpacing = "0px";
  g.fillStyle = DANGER;
  g.fillRect(G.w / 2 - 18 * s, y + 9 * s, 36 * s, 3 * s);
  if (v.span) {
    // Bone, not mute: the up lane runs behind the clock. The HUD is drawn after the lanes, so it sits on top.
    g.fillStyle = BONE;
    g.font = `500 ${small(10, s)}px ${MONO}`;
    g.fillText(`${clock(v.t - v.span.start)} / ${clock(v.span.end - v.span.start)}`, G.w / 2, y + 30 * s);
  }
  g.textAlign = "left";
}

/**
 * The damage the boss has taken, beside it: quiet at rest, it pops large and orange on each hit,
 * then fades slowly back. "+N" chips rise from the boss's lower edge where the bolt lands.
 */
function drawDamage(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView, fade = 1): void {
  const { s, bx, by, br } = G;
  const c = damageCounter(v.hits, v.t);
  const scale = v.reducedMotion ? Math.min(c.scale, 1.1) : c.scale;
  // Fixed in the top right, so the total stays readable while the boss hops about.
  let size = 72 * s;
  g.font = `800 ${size}px ${DISPLAY}`;
  const digits = Math.max(3, String(Math.round(c.value)).length);
  // On a narrow screen, shrink the total so it fits beside the nameplate (with room for its punch).
  const room = (G.w / 2 - 130 * s) / 1.2;
  if (g.measureText("0").width * digits > room) size *= room / (g.measureText("0").width * digits);
  g.font = `800 ${size}px ${DISPLAY}`;
  const wide = g.measureText("0").width * digits;
  const x = G.w - 28 * s - wide;
  const top = damageTop(s, G.dpr);
  const cy = top + size * 0.36 * 1.45 + 14 * s;
  g.globalAlpha = c.alpha * fade;
  g.fillStyle = MUTE;
  g.font = `700 ${small(11, s)}px ${DISPLAY}`;
  g.letterSpacing = `${(small(11, s) * 0.08).toFixed(2)}px`;
  // Above the number's cap height even at the top of its punch.
  g.fillText("DMG", x + 2 * s, cy - size * 0.36 * 1.45 - 8 * s);
  g.letterSpacing = "0px";
  g.save();
  // Punch about the right edge, so it grows into the arena and not off screen.
  g.translate(x + wide, cy);
  g.scale(scale, scale);
  g.translate(-wide, 0);
  g.fillStyle = mix(BONE, ORANGE, c.flash);
  g.font = `800 ${size}px ${DISPLAY}`;
  // Cap height is about 0.72 em: this baseline centres the digits on the boss.
  fillTabular(g, String(Math.round(c.value)), 0, size * 0.36);
  g.restore();
  g.globalAlpha = 1;

  const chips = damageChips(v.hits, v.t);
  const first = v.hits.filter((h) => h.at <= v.t).length - chips.length;
  g.font = `800 ${24 * s}px ${DISPLAY}`;
  g.fillStyle = ORANGE;
  chips.forEach((chip, i) => {
    const side = (first + i) % 2 ? 1 : 0;
    // Just outside the boss's lower spikes on the side facing the middle, clear of its body.
    const flip = bx > G.w / 2 ? -1 : 1;
    const cx = bx + flip * (br * 1.12 + side * 50 * s) - (flip < 0 ? 48 * s : 0);
    const cy = by + br * 1.25 - chip.rise * 60 * s + side * 14 * s;
    const k = v.reducedMotion ? Math.min(chip.scale, 1.1) : chip.scale;
    g.save();
    g.globalAlpha = chip.alpha * fade;
    g.translate(cx, cy);
    g.scale(k, k);
    g.fillText(`+${Math.round(chip.amount)}`, 0, 0);
    g.restore();
  });
  g.globalAlpha = 1;
}

/** Your health along the bottom: orange health, a bone ghost of what you just lost, blinking on the beat when low. */
function drawPlayerBar(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  const { s } = G;
  const p = v.combat!.player;
  if (!p) return;
  // Song time freezes when the fight ends, so the ghost is dropped then instead of hanging mid-drain.
  const bar = healthGhost(p.max, v.playerHits, v.t);
  const hp = bar.hp;
  const ghost = v.outro ? hp : bar.ghost;
  const pad = 28 * s;
  const thick = 8 * s;
  const y = G.h - 46 * s;
  const w = G.w - pad * 2;
  const frac = (x: number) => Math.max(0, Math.min(1, x / p.max));
  const low = hp > 0 && hp <= p.max * 0.25;
  const beat = v.grid ? v.grid.beatAt(v.t) : v.t * 2;
  const blink = low && beat - Math.floor(beat) >= 0.5 ? 0.45 : 1;

  g.fillStyle = alpha(ORANGE, 0.2);
  g.fillRect(pad, y, w, thick);
  g.globalAlpha = blink;
  g.fillStyle = BONE;
  g.fillRect(pad + w * frac(hp), y, w * (frac(ghost) - frac(hp)), thick);
  g.fillStyle = ORANGE;
  g.fillRect(pad, y, w * frac(hp), thick);
  g.globalAlpha = 1;

  const ty = y - 12 * s;
  g.fillStyle = BONE;
  g.font = `700 ${small(12, s)}px ${DISPLAY}`;
  g.letterSpacing = `${(small(12, s) * 0.08).toFixed(2)}px`;
  g.fillText("YOU", pad, ty);
  g.letterSpacing = "0px";
  g.fillStyle = low ? ORANGE : BONE;
  g.font = `500 ${small(13, s)}px ${MONO}`;
  g.textAlign = "right";
  g.fillText(`${Math.ceil(hp)} / ${p.max}`, pad + w, ty);
  g.textAlign = "left";
}

/** Combo milestones that flash the number bone. */
const MILESTONE = (n: number) => n === 25 || (n > 0 && n % 50 === 0);

/** "×12" above-left of the player, punching on every increment. */
function drawCombo(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  const combo = v.combat!.combo;
  if (combo < 2) return;
  const { s } = G;
  const age = v.t - v.comboAt;
  const k = Math.min(punch(age, 1.35, 0.12), v.reducedMotion ? 1.1 : Infinity);
  // On the diagonal above-left of the player, where no lane runs.
  const x = G.px - G.lane / 2 - 24 * s;
  const y = G.py - G.lane / 2 - 44 * s;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.textAlign = "right";
  g.fillStyle = MILESTONE(combo) && age >= 0 && age < 0.2 ? BONE : ORANGE;
  g.font = `800 ${34 * s}px ${DISPLAY}`;
  g.fillText(`×${combo}`, 0, 0);
  g.restore();
  g.textAlign = "right";
  g.fillStyle = MUTE;
  g.font = `700 ${small(10, s)}px ${DISPLAY}`;
  g.letterSpacing = `${(small(10, s) * 0.1).toFixed(2)}px`;
  g.fillText("COMBO", x, y + 16 * s);
  g.letterSpacing = "0px";
  g.textAlign = "left";
}

/** 3, 2, 1 on the beats before the first warning, then FIGHT (or `goLabel`) as it starts, between the boss and you. */
function drawCountdown(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  if (v.go === null) return;
  const last = v.goLabel ?? "FIGHT";
  const c = countdownAt(v.grid, v.go, v.t, last);
  if (!c) return;
  const times = countdownTimes(v.grid, v.go);
  const i = c.label === last ? 3 : ["3", "2", "1"].indexOf(c.label);
  const life = i === 3 ? FIGHT_HOLD : times[i + 1]! - times[i]!;
  const q = c.age / life;
  const k = punch(c.age, v.reducedMotion ? 1.1 : 1.6, 0.18);
  g.save();
  g.globalAlpha = q > 0.7 ? Math.max(0, 1 - (q - 0.7) / 0.3) : 1;
  g.translate(G.w / 2, (G.topY + G.br + G.py - G.half) / 2);
  g.scale(k, k);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = i === 3 ? ORANGE : BONE;
  g.font = `800 ${120 * G.s}px ${DISPLAY}`;
  g.letterSpacing = `${(-0.03 * 120 * G.s).toFixed(2)}px`;
  g.fillText(c.label, 0, 0);
  g.restore();
}

/** ON TIME / EARLY / LATE / MISS below-right of the player: pops in, rises a little, fades. */
function drawFeedback(g: CanvasRenderingContext2D, G: Geometry, v: ArenaView): void {
  if (!v.feedback || v.t < v.feedback.at || v.t - v.feedback.at >= 0.8) return;
  const { s } = G;
  const sec = v.t - v.feedback.at;
  const age = sec / 0.8;
  const [, word = v.feedback.text, ms = ""] = /^(.*?)\s*([+−-]\d+ ms)?$/.exec(v.feedback.text) ?? [];
  const lift = v.reducedMotion ? 0 : easeOut(age) * 14 * s;
  const k = punch(sec, v.reducedMotion ? 1.1 : 1.4, 0.12);
  // On the diagonal below right of the player, where no lane runs.
  const fx = G.px + G.lane / 2 + 22 * s;
  const fy = G.py + G.lane / 2 + 44 * s;
  g.save();
  g.globalAlpha = 1 - age ** 2;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.save();
  g.translate(fx, fy - lift);
  g.scale(k, k);
  g.fillStyle = VERDICT_INK[v.feedback.verdict];
  g.font = `800 ${30 * s}px ${DISPLAY}`;
  g.fillText(word, 0, 0);
  g.restore();
  if (ms) {
    g.fillStyle = BONE;
    g.font = `500 ${small(13, s)}px ${MONO}`;
    g.fillText(ms, fx + 2 * s, fy + 24 * s - lift);
  }
  g.restore();
}
