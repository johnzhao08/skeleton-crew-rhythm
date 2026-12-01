// Tempo
export { BeatGrid } from "./tempo/beatGrid.ts";
export { BarMap } from "./tempo/barMap.ts";

// Analysis
export { analyzeRecording, mixToMono, type AnalysisOptions, type AnalysisProgress, type AnalysisResult } from "./analysis/analyze.ts";
export {
  analyzeInWorker,
  createAnalysisHandler,
  type AnalysisRequest,
  type AnalysisResponse,
  type WorkerLike,
} from "./analysis/workerProtocol.ts";
export { trackBeats, type BeatTrackOptions, type BeatTrackResult, type TempoCandidate, type TempoCurve, type TempoSegment } from "./analysis/beats.ts";
export { segmentAt, tempoAt } from "./analysis/tempo.ts";
export { detectOnsets, refineOnset, type OnsetOptions } from "./analysis/onsets.ts";
export { spectralFlux, type SpectralFlux, type SpectralFluxOptions } from "./analysis/spectral.ts";
export {
  addMarker,
  mergeMarkers,
  moveMarker,
  nearestMarker,
  removeMarker,
  sortMarkers,
  type Band,
  type Marker,
  type MarkerKind,
  type MergeResult,
} from "./analysis/markers.ts";
export { matchEvents, type MatchReport } from "./analysis/evaluate.ts";

// Chart
export * from "./chart/types.ts";
export { ChartError, compileChart, compileChartOrThrow, targetsFromCues, type CompiledChart, type CompileOptions } from "./chart/compile.ts";
export { CueKindRegistry, type CueField, type CueFieldType, type CueKindDef } from "./chart/kinds.ts";
export { createChart, describeRecording, matchRecording, parseChart, serializeChart, sha256Hex, type RecordingMatch } from "./chart/serialize.ts";
export { reanchor } from "./chart/edit.ts";
export { normalizeChart, type ChartChange } from "./chart/normalize.ts";
export { sha256HexSync } from "./chart/sha256.ts";

// Cues
export { CuePlayer, CueTimeline, type ActiveCue, type CueEvent, type CueUpdate } from "./cues/timeline.ts";

// Clock and audio
export { ClockMapper, SongClock, type AudioClockLike, type ClockMapperOptions } from "./clock/clock.ts";
export { scheduleClick, type ClickOptions } from "./audio/click.ts";
export { LookaheadCursor, SoundScheduler, type ScheduledSound } from "./audio/scheduler.ts";
export { bufferToMono, decodeAudio, Transport } from "./audio/transport.ts";
export { encodeWavPcm16, formatTimingAdvice, sniffAudioFormat, type AudioFormat } from "./audio/format.ts";

// Input and judgement
export {
  classify,
  DEFAULT_WINDOWS,
  judgeRun,
  JudgementSession,
  type JudgeInput,
  type Judgement,
  type JudgementSessionOptions,
  type JudgementUpdate,
  type JudgeWindows,
  type RawInput,
  type ReleaseJudgement,
  type ReleaseVerdict,
  type Target,
  type Verdict,
} from "./input/judge.ts";
export { compareHitch, judgeAtFrameTime, makeFrames, replayWithFrames, type Frame } from "./input/replay.ts";
export { PlaySession, type KeyLike, type PlayFrame, type PlayRuntime, type RunRecord } from "./runtime/play.ts";
export { Calibrator, clickPlayer, type CalibratorOptions, type ClickPlayer, type TapResult } from "./calibration/calibrator.ts";

// Calibration
export {
  CalibrationStore,
  inputSongTime,
  lockCalibration,
  NEUTRAL_CALIBRATION,
  profileLatencyMismatch,
  visualSongTime,
  type Calibration,
  type CalibrationProfile,
  type KeyValueStorage,
  type TapTestRecord,
} from "./calibration/profile.ts";
export {
  analyzeTaps,
  clickTrack,
  suggestVisualOffsetMs,
  TapTest,
  type TapAnalysis,
  type TapPair,
  type TapWarning,
} from "./calibration/tapTest.ts";
export { OutputWatcher, type DeviceEventSource, type OutputChange } from "./calibration/outputWatcher.ts";

// Runtime
export {
  InterruptionWatcher,
  type ContextStateSource,
  type InterruptionKind,
  type VisibilitySource,
} from "./runtime/interruptions.ts";
export { RhythmRuntime, type FrameState, type RuntimeOptions, type SoundFor } from "./runtime/runtime.ts";
