import { placeHit } from "@skeleton-crew/editor";
import { createChart, CueTimeline, type Chart, type Marker } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { FIGHT, type Direction } from "../src/game.ts";
import { maestroSpot, roamAt, type RoamArea } from "../src/visuals.ts";

const beat = (id: string, time: number): Marker => ({ id, kind: "beat", time, strength: 1, origin: "detected" });
const onset = (id: string, time: number): Marker => ({ id, kind: "onset", time, strength: 1, band: "mid", origin: "detected" });
const rec = { name: "t.wav", sha256: "ab", byteLength: 1, duration: 60 };
const base = () =>
  createChart(rec, {
    beats: Array.from({ length: 121 }, (_, i) => beat(`b-${i}`, i * 0.5)),
    onsets: [onset("o12", 12), onset("o13", 13), onset("o15", 15), onset("o40", 40)],
  });
const withSlams = (chart: Chart, ids: string[]) =>
  ids.reduce((c, markerId) => placeHit(c, FIGHT.plugin, { at: { type: "onset", markerId }, lane: "left" as Direction }).chart, chart);
const tl = (ids: string[]) => new CueTimeline(FIGHT.load(withSlams(base(), ids)).compiled.cues);
const steps = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

// A 1440 x 900 arena: the player sits at (720, 540) and the boss keeps 220 px clear of it.
const AREA: RoamArea = { w: 1440, h: 900, px: 720, py: 540, keepOut: 220, margin: 90 };

describe("roamAt", () => {
  // Slams at 12, 13 and 15 s (gaps under 2 s), then a quiet stretch from 15.3 s to the warning at 39 s.
  const fight = tl(["o12", "o13", "o15", "o40"]);

  it("does not roam while an attack is on or in a short gap", () => {
    for (const t of steps(11, 15.3, 0.05)) expect(roamAt(fight, t, AREA).amount).toBe(0);
  });

  it("does not roam on the menu (no fight timeline)", () => {
    expect(roamAt(null, 3, AREA).amount).toBe(0);
  });

  it("roams fully in the middle of a long quiet stretch and is home before the next warning", () => {
    expect(roamAt(fight, 27, AREA).amount).toBe(1);
    expect(roamAt(fight, 38.98, AREA).amount).toBeLessThan(0.05);
    expect(roamAt(fight, 39, AREA).amount).toBe(0);
  });

  it("covers the screen: over the quiet stretch it crosses most of the width and much of the height", () => {
    const pts = steps(17, 37, 0.05).map((t) => roamAt(fight, t, AREA));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.55 * AREA.w);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.35 * AREA.h);
  });

  it("never touches the player and stays on screen", () => {
    for (const t of steps(0, 60, 0.01)) {
      const p = roamAt(fight, t, AREA);
      if (p.amount === 0) continue;
      expect(Math.hypot(p.x - AREA.px, p.y - AREA.py)).toBeGreaterThanOrEqual(AREA.keepOut - 1e-6);
      expect(p.x).toBeGreaterThanOrEqual(AREA.margin - 1e-6);
      expect(p.x).toBeLessThanOrEqual(AREA.w - AREA.margin + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(AREA.margin - 1e-6);
      expect(p.y).toBeLessThanOrEqual(AREA.h - AREA.margin + 1e-6);
    }
  });

  it("glides: at 120 frames a second it never moves more than 1.5% of the width in a frame", () => {
    let prev = roamAt(fight, 15.3, AREA);
    for (const t of steps(15.3 + 1 / 120, 39, 1 / 120)) {
      const p = roamAt(fight, t, AREA);
      expect(Math.abs(p.x - prev.x)).toBeLessThan(0.015 * AREA.w);
      expect(Math.abs(p.y - prev.y)).toBeLessThan(0.015 * AREA.w);
      prev = p;
    }
  });

  it("is a function of song time alone", () => {
    const a = roamAt(fight, 25, AREA);
    roamAt(fight, 50, AREA);
    expect(roamAt(fight, 25, AREA)).toEqual(a);
  });
});

describe("maestroSpot", () => {
  // The fight ends at 30 s, deep in the quiet stretch from 15.3 s to the warning at 39 s; song time freezes there for the outro.
  const fight = tl(["o12", "o13", "o15", "o40"]);
  const home = { x: 720, y: 230 };
  const opts = { area: AREA, br: 90, reducedMotion: false };

  it("is the roamed spot, away from the station, when song time freezes in a quiet stretch", () => {
    const spot = maestroSpot(home, fight, 30, opts);
    expect(Math.hypot(spot.x - home.x, spot.y - home.y)).toBeGreaterThan(100);
  });

  it("stays put while song time stays frozen, so the death bursts where the boss floated to", () => {
    expect(maestroSpot(home, fight, 30, opts)).toEqual(maestroSpot(home, fight, 30, opts));
  });

  it("is the station while an attack is on", () => {
    const spot = maestroSpot(home, fight, 12, opts);
    expect(spot.x).toBeCloseTo(home.x, 6);
    expect(spot.y).toBeCloseTo(home.y, 6);
  });
});
