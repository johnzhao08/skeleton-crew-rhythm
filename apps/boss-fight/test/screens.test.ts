import { describe, expect, it } from "vitest";
import { MENU_CARDS, authorControls, cardClick, endOffersAuthor, menuStep, nextScreen, setupAllowed, type Action, type Screen } from "../src/screens.ts";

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
    ["end", "author", "author"],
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
    expect(cardClick("star", "maestro")).toBe("select");
    expect(cardClick("maestro", "star")).toBe("select");
    expect(cardClick("star", "star")).toBe("enter");
    expect(cardClick("maestro", "maestro")).toBe("enter");
  });

  it("selects and enters the author card the same way", () => {
    expect(cardClick("star", "author")).toBe("select");
    expect(cardClick("maestro", "author")).toBe("select");
    expect(cardClick("author", "star")).toBe("select");
    expect(cardClick("author", "author")).toBe("enter");
  });
});

describe("MENU_CARDS", () => {
  it("lists the bosses in BOSSES order, then the author card", () => {
    expect([...MENU_CARDS]).toEqual(["star", "maestro", "author"]);
  });
});

describe("menuStep", () => {
  it.each([
    ["star", 1, "maestro"],
    ["maestro", 1, "author"],
    ["author", -1, "maestro"],
    ["maestro", -1, "star"],
  ] as [string, -1 | 1, string][])("%s step %i -> %s", (current, step, expected) => {
    expect(menuStep(current, step)).toBe(expected);
  });

  it("stays on the last card going right, with no wrap", () => {
    expect(menuStep("author", 1)).toBe("author");
  });

  it("stays on the first card going left, with no wrap", () => {
    expect(menuStep("star", -1)).toBe("star");
  });
});

describe("authorControls", () => {
  const idle = { pending: false, recording: false, draftHere: true, cues: 4, slams: 4, canUndo: true, hasTrack: true };
  const all = ["record", "undo", "clear", "export", "import", "fight", "choices", "upload"] as const;

  it("enables every control with a draft on the chosen song and nothing pending", () => {
    const c = authorControls(idle);
    for (const k of all) expect(c[k], k).toBe(true);
  });

  it("has no drum-click toggle: takes record over the song alone", () => {
    expect(Object.keys(authorControls(idle)).sort()).toEqual([...all].sort());
  });

  it("disables every control while analysis, take startup or an upload is pending", () => {
    const c = authorControls({ ...idle, pending: true });
    for (const k of all) expect(c[k], k).toBe(false);
  });

  it("enables them again once nothing is pending, whether the work succeeded or failed", () => {
    authorControls({ ...idle, pending: true });
    expect(authorControls(idle)).toEqual(authorControls({ ...idle }));
    expect(authorControls(idle).undo).toBe(true);
  });

  it("offers no undo, clear, export or fight for a draft recorded on another song", () => {
    const c = authorControls({ ...idle, draftHere: false });
    expect([c.undo, c.clear, c.export, c.fight]).toEqual([false, false, false, false]);
    expect(c.record).toBe(true);
  });

  it("cannot record before the chosen song has loaded", () => {
    expect(authorControls({ ...idle, hasTrack: false }).record).toBe(false);
  });

  it("offers import once the chosen song has loaded, with or without a draft on it", () => {
    expect(authorControls({ ...idle, draftHere: false, cues: 0, slams: 0, canUndo: false }).import).toBe(true);
    expect(authorControls({ ...idle, hasTrack: false }).import).toBe(false);
  });

  it("offers no import while a take is recording", () => {
    expect(authorControls({ ...idle, recording: true }).import).toBe(false);
  });
});

describe("endOffersAuthor", () => {
  it("offers the author screen after a fight on an authored chart only", () => {
    expect(endOffersAuthor("authored chart")).toBe(true);
    expect(endOffersAuthor("bundled encounter")).toBe(false);
    expect(endOffersAuthor(undefined)).toBe(false);
  });
});
