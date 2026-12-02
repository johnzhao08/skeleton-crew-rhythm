import { describe, expect, it } from "vitest";
import { REST_MOVE, restAmount, restSpot } from "../src/visuals.ts";

describe("restSpot: where the boss settles on the defeat screen", () => {
  it("sits in the empty right half on a wide screen, clear of the end card on the left", () => {
    const w = 1600;
    const h = 900;
    const br = Math.min(w, h) * 0.1;
    const spot = restSpot(w, h, true);
    // Its orbiting satellites (1.75 radii out) stay right of the centre line and on screen.
    expect(spot.x - br * 1.75).toBeGreaterThan(w / 2);
    expect(spot.x + br * 1.75).toBeLessThan(w);
    expect(spot.y).toBeGreaterThan(h * 0.25);
    expect(spot.y).toBeLessThan(h * 0.6);
  });

  it("sits centred above the end card on a narrow screen, where the card fills the bottom", () => {
    const spot = restSpot(390, 844, false);
    expect(spot.x).toBe(195);
    expect(spot.y).toBeLessThan(844 / 3);
  });
});

describe("restAmount: how far the boss has moved to its rest spot", () => {
  it("starts where the fight froze and arrives after REST_MOVE seconds", () => {
    expect(restAmount(0)).toBe(0);
    expect(restAmount(-1)).toBe(0);
    expect(restAmount(REST_MOVE)).toBe(1);
    expect(restAmount(REST_MOVE * 5)).toBe(1);
  });

  it("only moves forward on the way there", () => {
    let last = 0;
    for (let i = 1; i <= 20; i++) {
      const k = restAmount((i / 20) * REST_MOVE);
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
  });
});
