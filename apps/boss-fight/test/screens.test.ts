import { describe, expect, it } from "vitest";
import { MENU_CARDS, cardClick, menuStep, nextScreen, setupAllowed, type Action, type Screen } from "../src/screens.ts";

const SCREENS: Screen[] = ["menu", "title", "fight", "take", "end", "author"];
const ACTIONS: Action[] = ["choose", "back", "start", "finish", "record", "author"];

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
    ["menu", "author", "author"],
    ["author", "back", "menu"],
    ["author", "record", "take"],
    ["author", "start", "fight"],
    ["take", "finish", "author"],
  ];

  it.each(moves)("%s + %s -> %s", (screen, action, expected) => {
    expect(nextScreen(screen, action)).toBe(expected);
  });

  it.each([
    ["fight", "back"],
    ["take", "start"],
    ["menu", "start"],
    ["fight", "record"],
    ["menu", "record"],
    ["author", "finish"],
    ["author", "choose"],
    ["title", "author"],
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

  it("selects and enters the author card the same way", () => {
    expect(cardClick("lich", "author")).toBe("select");
    expect(cardClick("maestro", "author")).toBe("select");
    expect(cardClick("author", "lich")).toBe("select");
    expect(cardClick("author", "author")).toBe("enter");
  });
});

describe("MENU_CARDS", () => {
  it("lists the bosses in BOSSES order, then the author card", () => {
    expect([...MENU_CARDS]).toEqual(["lich", "maestro", "author"]);
  });
});

describe("menuStep", () => {
  it.each([
    ["lich", 1, "maestro"],
    ["maestro", 1, "author"],
    ["author", -1, "maestro"],
    ["maestro", -1, "lich"],
  ] as [string, -1 | 1, string][])("%s step %i -> %s", (current, step, expected) => {
    expect(menuStep(current, step)).toBe(expected);
  });

  it("stays on the last card going right, with no wrap", () => {
    expect(menuStep("author", 1)).toBe("author");
  });

  it("stays on the first card going left, with no wrap", () => {
    expect(menuStep("lich", -1)).toBe("lich");
  });
});
