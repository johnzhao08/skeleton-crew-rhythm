import type { Anchor, Cue, CueKindRegistry, CueLength } from "@skeleton-crew/engine";

/** One authored moment: where it lands, which input lane it belongs to, and how long it is held. */
export interface Hit {
  at: Anchor;
  /** Shift from the anchor in beats, e.g. 0.5 for an eighth note after a beat marker. */
  offsetBeats?: number;
  lane: string;
  /** Present for a hold. */
  length?: CueLength;
}

/**
 * Everything an app gives the editor. The editor knows no cue kinds of its own:
 * the app registers them and says which cues one hit becomes.
 */
export interface EditorPlugin {
  kinds: CueKindRegistry;
  /** The cues for one hit, e.g. a slam and its windup, or a lane note. `id(prefix)` returns an id unused in the chart. */
  place(hit: Hit, id: (prefix: string) => string): Cue[];
}
