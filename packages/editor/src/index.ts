// Headless cue editor: chart authoring on top of the engine, with no UI.
// Each app supplies an EditorPlugin (its cue kinds and how a hit becomes cues) and draws its own screens.
export type { EditorPlugin, Hit } from "./plugin.ts";
export { beatIndex, nextCueId, placeHit, removeCue, snapCue, snapTime, type SnapOptions, type Snapped } from "./edits.ts";
export { recordTaps, TapRecorder, type RecordOptions, type Tap } from "./record.ts";
export { analyzeTrack, auditionCues, compileFor, exportChart, fetchTrack, importChart, newChart, openTrack, trackFor, type Track } from "./io.ts";
export { AuthoringSession, type AuthoringOptions, type DraftImport, type TakeRuntime } from "./session.ts";
