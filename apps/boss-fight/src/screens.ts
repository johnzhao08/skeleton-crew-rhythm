import { BOSSES } from "./bosses.ts";

/** The screens of the boss fight, and the moves between them. */
export type Screen = "menu" | "title" | "fight" | "take" | "end" | "author";
export type Action = "choose" | "back" | "start" | "finish" | "record" | "author";

const MOVES: Partial<Record<Screen, Partial<Record<Action, Screen>>>> = {
  menu: { choose: "title", author: "author" },
  title: { back: "menu", start: "fight" },
  fight: { finish: "end" },
  // After a fight on a draft, the end card can go back to the author screen to keep editing it.
  end: { start: "fight", back: "menu", author: "author" },
  // A take records on the author screen's song and comes back there with its draft.
  author: { back: "menu", record: "take", start: "fight" },
  take: { finish: "author" },
};

/** The end card offers the author screen only after a fight on the authored chart. */
export const endOffersAuthor = (source: string | undefined): boolean => source === "authored chart";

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

/** What the author screen knows when it decides which controls to offer. */
export interface AuthorState {
  /** Analysis, take startup or an upload decode is under way. */
  pending: boolean;
  recording: boolean;
  /** The draft was recorded on the chosen song's audio. */
  draftHere: boolean;
  /** Cues and slams in the draft. */
  cues: number;
  slams: number;
  canUndo: boolean;
  /** The chosen song's audio has loaded. */
  hasTrack: boolean;
}

/**
 * Which author-screen controls are enabled (true) for a state. While anything is pending, nothing
 * that changes the draft, the song or the boss is offered, so stale work cannot land on a newer choice.
 */
export function authorControls(s: AuthorState): Record<"record" | "undo" | "clear" | "export" | "import" | "fight" | "choices" | "upload" | "clicks", boolean> {
  const free = !s.pending;
  const has = free && s.draftHere && s.cues > 0 && !s.recording;
  return {
    record: free && (s.hasTrack || s.recording),
    undo: free && s.draftHere && s.canUndo && !s.recording,
    clear: has,
    export: has,
    import: free && s.hasTrack && !s.recording,
    fight: free && s.draftHere && s.slams > 0 && !s.recording,
    choices: free,
    upload: free,
    clicks: free,
  };
}
