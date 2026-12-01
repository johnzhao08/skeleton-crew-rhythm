import type { Band } from "@skeleton-crew/engine";

/** One input lane and the keys (by key code) that play it. */
export interface LaneSetting {
  id: string;
  keys: readonly string[];
  /** Label for the screen; defaults to the id. */
  label?: string;
}

/** What one grade does. Grades run best to worst; a hit takes the first whose window its error fits. */
export interface GradeSetting {
  name: string;
  /** Largest |timing error| for this grade, ms. Errors past the engine's 150 ms hit window are never hits. */
  withinMs: number;
  /** Points added. Default 0. */
  points?: number;
  /** False breaks the combo. Default true. */
  combo?: boolean;
  /** Share of the note's damage dealt to the foe (health games). Default 0. */
  foeDamage?: number;
  /** Share of the note's damage dealt to the player (health games). Default 0. */
  playerDamage?: number;
}

/**
 * Everything that makes one game different from another. The skeleton turns these
 * settings into cue kinds, an editor plugin, key mapping, grading and scoring, so an
 * app is its settings plus its screens.
 */
export interface GameSettings {
  lanes: readonly LaneSetting[];
  /** Lanes in older charts that any key plays. */
  anyLane?: readonly string[];
  /** Cue kind names in the chart. Defaults: "note", "hold", "windup". */
  kinds?: { note?: string; hold?: string; windup?: string };
  /** Notes can be held. */
  holds: boolean;
  /** Give each note a windup cue this many beats earlier, ending on the note. Off when absent or 0. */
  windupBeats?: number;
  grades: readonly GradeSetting[];
  /** What a missed note does. */
  miss: Omit<GradeSetting, "withinMs">;
  /** Health instead of a points-only run: the foe holds every note's damage, and the player loses at 0. */
  health?: { player: number; noteDamage: number };
  /** Letter ranks by share of the best possible points, highest share first. */
  ranks?: readonly { letter: string; share: number }[];
  /** How recorded taps become notes. */
  recording: { onsetWindowMs?: number; subdivision?: number; minHoldMs?: number };
  /** Settings for generating a chart from a recording's drum hits. */
  autochart?: {
    /** Lanes each drum band cycles through. */
    bandLanes: Partial<Record<Band, readonly string[]>>;
    /** Beats left empty at the start. */
    leadIn?: number;
    /** A hold every `holdEvery` beats from beat `holdFrom`, `holdBeats` long, cycling `holdLanes`. */
    holdEvery?: number;
    holdFrom?: number;
    holdBeats?: number;
    holdLanes?: readonly string[];
  };
}
