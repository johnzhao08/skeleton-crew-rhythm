/**
 * Per-setup player calibration. Charts never change; these offsets only change
 * how the player's inputs and the visuals map onto song time.
 *
 * - inputOffsetMs: how late this setup + player registers taps relative to what
 *   is heard. Positive means taps arrive late, so they are moved earlier.
 * - visualOffsetMs: how far ahead to draw. Positive means visuals reach the
 *   player late (display latency), so the renderer draws a later song time.
 */
export interface Calibration {
  inputOffsetMs: number;
  visualOffsetMs: number;
}

export interface CalibrationProfile extends Calibration {
  setupId: string;
  label?: string;
  updatedAt: string;
  /** Most recent tap test, retained raw for troubleshooting. */
  lastTapTest?: TapTestRecord;
  /** Most recent visual tap test (tapping to flashes). */
  lastVisualTest?: TapTestRecord;
  /** Audio output latency (s) when the profile was calibrated. */
  outputLatency?: number;
}

export interface TapTestRecord {
  at: string;
  bpm: number;
  clicks: number[];
  /** Heard song times of the taps, before calibration. */
  taps: number[];
  /** Raw event timestamps (performance.now ms). */
  tapTimestamps: number[];
  medianMs: number;
  meanMs: number;
  stdMs: number;
  used: number;
  rejected: number;
  /** What the player tapped to: clicks ("audio") or flashes ("visual"). */
  mode?: "audio" | "visual";
}

export const NEUTRAL_CALIBRATION: Readonly<Calibration> = Object.freeze({ inputOffsetMs: 0, visualOffsetMs: 0 });

/** Song time an input counts as, given the heard song time at its timestamp. */
export function inputSongTime(heard: number, cal: Calibration): number {
  return heard - cal.inputOffsetMs / 1000;
}

/** Song time the renderer should draw, given the heard song time now. */
export function visualSongTime(heard: number, cal: Calibration): number {
  return heard + cal.visualOffsetMs / 1000;
}

/** True when the profile's saved output latency differs from the current one by more than threshold (s). */
export function profileLatencyMismatch(profile: CalibrationProfile, currentLatency: number, threshold = 0.02): boolean {
  return typeof profile.outputLatency === "number" && Math.abs(currentLatency - profile.outputLatency) > threshold;
}

/** Snapshot that cannot change during a scored run. */
export function lockCalibration(cal: Calibration): Readonly<Calibration> {
  return Object.freeze({ inputOffsetMs: cal.inputOffsetMs, visualOffsetMs: cal.visualOffsetMs });
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Saves profiles locally, keyed by setup (e.g. "laptop speakers", "USB headset"). */
export class CalibrationStore {
  constructor(
    private readonly storage: KeyValueStorage | null = safeLocalStorage(),
    private readonly prefix = "skeleton-crew.calibration.",
  ) {}

  load(setupId: string): CalibrationProfile {
    const raw = this.read(this.prefix + "profile." + setupId);
    if (raw) {
      try {
        const p = JSON.parse(raw) as CalibrationProfile;
        if (Number.isFinite(p.inputOffsetMs) && Number.isFinite(p.visualOffsetMs)) return { ...p, setupId };
      } catch {
        /* fall through to default */
      }
    }
    return { setupId, ...NEUTRAL_CALIBRATION, updatedAt: new Date(0).toISOString() };
  }

  save(profile: CalibrationProfile): CalibrationProfile {
    const saved = { ...profile, updatedAt: new Date().toISOString() };
    this.write(this.prefix + "profile." + profile.setupId, JSON.stringify(saved));
    const ids = new Set(this.list());
    ids.add(profile.setupId);
    this.write(this.prefix + "setups", JSON.stringify([...ids]));
    return saved;
  }

  list(): string[] {
    try {
      return JSON.parse(this.read(this.prefix + "setups") ?? "[]") as string[];
    } catch {
      return [];
    }
  }

  get activeSetup(): string {
    return this.read(this.prefix + "active") ?? "default";
  }

  set activeSetup(id: string) {
    this.write(this.prefix + "active", id);
  }

  private read(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      this.storage?.setItem(key, value);
    } catch {
      /* storage unavailable; calibration still works for this session */
    }
  }
}

function safeLocalStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
