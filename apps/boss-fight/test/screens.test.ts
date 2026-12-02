import { describe, expect, it } from "vitest";
import { cardClick, nextScreen, setupAllowed, type Action, type Screen } from "../src/screens.ts";

const SCREENS: Screen[] = ["menu", "title", "fight", "take", "end"];
const ACTIONS: Action[] = ["choose", "back", "start", "finish", "record"];

describe("setupAllowed", () => {
  it("is true only on the menu", () => {
    expect(SCREENS.filter(setupAllowed)).toEqual(["menu"]);
  });
});

describe("nextScreen", () => {
  const moves: [Screen, Action, Screen][] = [
    ["menu", "choose", "title"],
    ["title", "back", "menu"],
    ["title", "start", "fight"],
    ["fight", "finish", "end"],
    ["end", "start", "fight"],
    ["end", "back", "menu"],
    ["menu", "record", "take"],
    ["take", "finish", "menu"],
  ];

  it.each(moves)("%s + %s -> %s", (screen, action, expected) => {
    expect(nextScreen(screen, action)).toBe(expected);
  });

  it.each([
    ["fight", "back"],
    ["take", "start"],
    ["menu", "start"],
    ["fight", "record"],
  ] as [Screen, Action][])("leaves %s unchanged on %s", (screen, action) => {
    expect(nextScreen(screen, action)).toBe(screen);
  });

  it("leaves the screen unchanged for every pair not in the table", () => {
    for (const screen of SCREENS) {
      for (const action of ACTIONS) {
        if (moves.some(([s, a]) => s === screen && a === action)) continue;
        expect(nextScreen(screen, action), `${screen} + ${action}`).toBe(screen);
      }
    }
  });
});

describe("cardClick", () => {
  it("selects a boss that is not selected, and enters the one that is", () => {
    expect(cardClick("lich", "maestro")).toBe("select");
    expect(cardClick("maestro", "lich")).toBe("select");
    expect(cardClick("lich", "lich")).toBe("enter");
    expect(cardClick("maestro", "maestro")).toBe("enter");
  });
});
