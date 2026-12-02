// Which side panels Night Lanes has and where they can open. main.ts draws them.
export type Screen = "menu" | "title" | "custom" | "play" | "results";
export type Panel = "calibration" | "setup";

/** Calibration and Setup are separate panels, each with its own button. */
export const PANELS: readonly Panel[] = ["calibration", "setup"];

/** A panel opens anywhere but during a run. */
export const panelAllowed = (screen: Screen, _panel: Panel): boolean => screen !== "play";

/** The corner panel buttons show on the menu and song screens. Results has its own buttons. */
export const cornerToggles = (screen: Screen): boolean => screen === "menu" || screen === "title" || screen === "custom";

/** Results offers a way back to the Custom screen, with its draft, only after a run from it. */
export const offersCustom = (screen: Screen, entry: string): boolean => screen === "results" && entry === "custom";
