/** The part of `navigator.mediaDevices` the watcher needs. */
export interface DeviceEventSource {
  addEventListener(type: "devicechange", fn: () => void): void;
  removeEventListener(type: "devicechange", fn: () => void): void;
}

export interface OutputChange {
  reason: "latency" | "devicechange";
  /** Baseline latency (s). */
  from: number;
  /** Current latency (s). */
  to: number;
}

/**
 * Notices when the audio output probably changed (new headphones, Bluetooth,
 * a different sound card), so the app can suggest recalibrating. A latency
 * departure beyond the threshold notifies once until it is acknowledged or the
 * latency returns near the baseline; every "devicechange" event notifies.
 */
export class OutputWatcher {
  private baseline: number;
  private departed = false;
  private readonly listeners = new Set<(c: OutputChange) => void>();
  private readonly mediaDevices: DeviceEventSource | null;
  private readonly threshold: number;
  private readonly onDeviceChange = () => this.notify("devicechange");

  constructor(
    private readonly ctx: { readonly outputLatency?: number; readonly baseLatency?: number },
    options: { mediaDevices?: DeviceEventSource | null; threshold?: number } = {},
  ) {
    this.threshold = options.threshold ?? 0.02;
    this.mediaDevices = options.mediaDevices ?? null;
    this.baseline = this.latency();
    this.mediaDevices?.addEventListener("devicechange", this.onDeviceChange);
  }

  /** Current output latency (s): outputLatency, else baseLatency, else 0. */
  latency(): number {
    return this.ctx.outputLatency || this.ctx.baseLatency || 0;
  }

  /** Take the current latency as the new baseline. */
  acknowledge(): void {
    this.baseline = this.latency();
    this.departed = false;
  }

  /** Compare the latency with the baseline; call regularly (e.g. each frame). */
  check(): void {
    const away = Math.abs(this.latency() - this.baseline) > this.threshold;
    if (away && !this.departed) this.notify("latency");
    this.departed = away;
  }

  onChange(fn: (c: OutputChange) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  dispose(): void {
    this.mediaDevices?.removeEventListener("devicechange", this.onDeviceChange);
    this.listeners.clear();
  }

  private notify(reason: OutputChange["reason"]): void {
    const change: OutputChange = { reason, from: this.baseline, to: this.latency() };
    for (const fn of [...this.listeners]) fn(change);
  }
}
