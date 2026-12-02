import { BOSSES } from "./bosses.ts";

/** The screens of the boss fight, and the moves between them. */
export type Screen = "menu" | "title" | "fight" | "take" | "end" | "author";
export type Action = "choose" | "back" | "start" | "finish" | "record" | "author";

const MOVES: Partial<Record<Screen, Partial<Record<Action, Screen>>>> = {
  menu: { choose: "title", author: "author" },
  title: { back: "menu", start: "fight" },
  fight: { finish: "end" },
  end: { start: "fight", back: "menu" },
  // A take records on the author screen's song and comes back there with its draft.
  author: { back: "menu", record: "take", start: "fight" },
  take: { finish: "author" },
};

/** Setup (calibration, charts, takes) is reachable only from the menu. */
export const setupAllowed = (screen: Screen): boolean => screen === "menu";

/** The menu's side panels, one open at a time. */
export type Panel = "calibration" | "setup";
export const PANELS: readonly Panel[] = ["calibration", "setup"];

/** Every panel follows the Setup rule: it opens only from the menu. */
export const panelAllowed = (screen: Screen, _panel: Panel): boolean => setupAllowed(screen);

/** The screen an action leads to; an action not in the table leaves the screen unchanged. */
export const nextScreen = (screen: Screen, action: Action): Screen => MOVES[screen]?.[action] ?? screen;

/** A click on a menu card: a boss not yet selected becomes selected; a click on the selected boss enters its fight. */
export const cardClick = (selected: string, clicked: string): "select" | "enter" => (selected === clicked ? "enter" : "select");

/** The menu's cards, left to right: each boss, then the author card. */
export const MENU_CARDS: readonly string[] = [...BOSSES.map((b) => b.id), "author"];

/** The card one step left or right of `current`; the ends do not wrap. */
export function menuStep(current: string, step: -1 | 1): string {
  const i = Math.max(0, Math.min(MENU_CARDS.length - 1, MENU_CARDS.indexOf(current) + step));
  return MENU_CARDS[i]!;
}
