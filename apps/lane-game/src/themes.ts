// Night Lanes' color themes. Only colors change between themes; layout, type and shapes stay.
// The key names pink, cyan and gold are roles named after Night's colors: pink is the accent
// (rails, judge line, beams, Great), cyan is the notes (Good), gold is the centre lane and Perfect.

export interface ThemeColors {
  ground: string; sky: string; lane: string; laneAlt: string; divider: string; panel: string;
  pink: string; pinkHover: string; cyan: string; noteCore: string; gold: string; bone: string;
  mute: string; bad: string; miss: string; ink: string; keycap: string;
}
export type ThemeId = "night" | "ember" | "aurora" | "frost";
export interface Theme { id: ThemeId; name: string; colors: ThemeColors }

export const THEMES: Record<ThemeId, Theme> = {
  night: { id: "night", name: "Night", colors: {
    ground: "#07061a", sky: "#120f33", lane: "#100e2c", laneAlt: "#141238", divider: "#2b2766", panel: "#0c0a24",
    pink: "#ff4fa3", pinkHover: "#ff6db4", cyan: "#4fe3ff", noteCore: "#c8f6ff", gold: "#ffd84f", bone: "#f6f4ff",
    mute: "#9b97cc", bad: "#8a86c4", miss: "#ff5b6e", ink: "#2a0018", keycap: "#1d1a4a",
  } },
  ember: { id: "ember", name: "Ember", colors: {
    ground: "#12060a", sky: "#2e0f16", lane: "#1c0a0f", laneAlt: "#241016", divider: "#4d2030", panel: "#170a0e",
    pink: "#ff5f3a", pinkHover: "#ff7f5e", cyan: "#ffc857", noteCore: "#fff0c8", gold: "#9dffcf", bone: "#fff4ec",
    mute: "#c79a95", bad: "#a37f86", miss: "#ff4d6d", ink: "#2a0800", keycap: "#3a1620",
  } },
  aurora: { id: "aurora", name: "Aurora", colors: {
    ground: "#03100f", sky: "#0a2a2a", lane: "#071a1a", laneAlt: "#0b2222", divider: "#1c4a48", panel: "#061716",
    pink: "#3dffb4", pinkHover: "#6fffc8", cyan: "#b18cff", noteCore: "#e2d6ff", gold: "#ffe66b", bone: "#f0fff9",
    mute: "#8fbcb3", bad: "#7fa39c", miss: "#ff5b6e", ink: "#00261a", keycap: "#123634",
  } },
  frost: { id: "frost", name: "Frost", colors: {
    ground: "#070d1c", sky: "#14223f", lane: "#0d1730", laneAlt: "#111d3a", divider: "#2a3d6a", panel: "#0b1428",
    pink: "#5fb2ff", pinkHover: "#86c5ff", cyan: "#e9f3ff", noteCore: "#ffffff", gold: "#ff9ad5", bone: "#f2f6ff",
    mute: "#93a6cc", bad: "#7f8fb3", miss: "#ff5b6e", ink: "#04162e", keycap: "#1b2a52",
  } },
};

/** Themes a player can pick for an uploaded song, in menu order. */
export const CUSTOM_THEMES: readonly ThemeId[] = ["night", "ember", "aurora", "frost"];

export const isThemeId = (x: unknown): x is ThemeId => typeof x === "string" && Object.hasOwn(THEMES, x);

/** One CSS custom property per color: laneAlt -> --lane-alt. */
export function cssVars(theme: Theme): Record<string, string> {
  return Object.fromEntries(Object.entries(theme.colors).map(([k, v]) => [`--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, v]));
}

/** The active colors. One object for the app's lifetime: applyTheme copies into it. */
export const PALETTE: ThemeColors = { ...THEMES.night.colors };

let version = 0;
/** Bumps on every applyTheme, so caches drawn from PALETTE know to redraw. */
export const paletteVersion = () => version;

export function applyTheme(theme: Theme, root?: { style: { setProperty(name: string, value: string): void } }): void {
  Object.assign(PALETTE, theme.colors);
  version++;
  if (root) for (const [name, value] of Object.entries(cssVars(theme))) root.style.setProperty(name, value);
}
