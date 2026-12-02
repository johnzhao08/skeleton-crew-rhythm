import { describe, expect, it } from "vitest";
import { PANELS, cornerToggles, offersCustom, panelAllowed, type Screen } from "../src/panels.ts";

const SCREENS: Screen[] = ["menu", "title", "custom", "play", "results"];

describe("Night Lanes panels", () => {
  it("are calibration and setup, each its own panel", () => {
    expect([...PANELS]).toEqual(["calibration", "setup"]);
  });

  it("open from every screen but a run", () => {
    for (const panel of PANELS) {
      for (const screen of SCREENS) expect(panelAllowed(screen, panel)).toBe(screen !== "play");
    }
  });

  it("show their corner buttons on the menu and song screens; results has its own", () => {
    for (const screen of SCREENS) expect(cornerToggles(screen)).toBe(screen === "menu" || screen === "title" || screen === "custom");
  });
});

describe("offersCustom", () => {
  it("offers a way back to the Custom screen only on results after a Custom run", () => {
    for (const screen of SCREENS) {
      expect(offersCustom(screen, "custom")).toBe(screen === "results");
      expect(offersCustom(screen, "435")).toBe(false);
    }
  });
});
