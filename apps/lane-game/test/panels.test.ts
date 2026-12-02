import { describe, expect, it } from "vitest";
import { PANELS, cornerToggles, panelAllowed, type Screen } from "../src/panels.ts";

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
