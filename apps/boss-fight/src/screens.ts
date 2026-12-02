/** The screens of the boss fight, and the moves between them. */
export type Screen = "menu" | "title" | "fight" | "take" | "end";
export type Action = "choose" | "back" | "start" | "finish" | "record";

const MOVES: Partial<Record<Screen, Partial<Record<Action, Screen>>>> = {
  menu: { choose: "title", record: "take" },
  title: { back: "menu", start: "fight" },
  fight: { finish: "end" },
  end: { start: "fight", back: "menu" },
  take: { finish: "menu" },
};

/** Setup (calibration, charts, takes) is reachable only from the menu. */
export const setupAllowed = (screen: Screen): boolean => screen === "menu";

/** The menu's side panels, one open at a time. */
export type Panel = "calibration" | "authoring" | "setup";
export const PANELS: readonly Panel[] = ["calibration", "authoring", "setup"];

/** Every panel follows the Setup rule: it opens only from the menu. */
export const panelAllowed = (screen: Screen, _panel: Panel): boolean => setupAllowed(screen);

/** The screen an action leads to; an action not in the table leaves the screen unchanged. */
export const nextScreen = (screen: Screen, action: Action): Screen => MOVES[screen]?.[action] ?? screen;

/** A click on a menu card: a boss not yet selected becomes selected; a click on the selected boss enters its fight. */
export const cardClick = (selected: string, clicked: string): "select" | "enter" => (selected === clicked ? "enter" : "select");
