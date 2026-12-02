import { describe, expect, it } from "vitest";
import { PANELS, panelAllowed, type Screen } from "../src/screens.ts";

const SCREENS: Screen[] = ["menu", "title", "fight", "take", "end", "author"];

describe("menu panels", () => {
  it("are calibration and setup, each its own panel", () => {
    expect([...PANELS]).toEqual(["calibration", "setup"]);
  });

  it("open only from the menu", () => {
    for (const panel of PANELS) {
      for (const screen of SCREENS) expect(panelAllowed(screen, panel)).toBe(screen === "menu");
    }
  });
});
