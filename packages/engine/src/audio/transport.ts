import { SongClock } from "../clock/clock.ts";

type TransportEvent = "play" | "pause" | "seek" | "ended";

/**
 * Plays one AudioBuffer and keeps the SongClock anchored to it. Positions may
 * be negative (lead-in): the buffer then starts at offset 0 later.
 */
export class Transport {
  readonly clock: SongClock;
  private source: AudioBufferSourceNode | null = null;
  private readonly gain: GainNode;
  private listeners = new Map<TransportEvent, Set<(t: number) => void>>();
  /** Context-time delay before audio starts, to schedule ahead of the render thread. */
  startDelay = 0.06;
  /** Gain ramp length (s) when a source starts or stops, so the cut does not click. */
  fadeTime = 0.005;
  /** Gain level the fade-in ramps to. */
  private level = 1;
  /** Context time the current fade-in finishes. */
  private fadeInEnd = 0;
  /** Song position the next play() without an argument starts from when stopped. */
  private resumeAt = 0;

  constructor(
    readonly ctx: AudioContext,
    private buffer: AudioBuffer | null = null,
    clock?: SongClock,
  ) {
    this.clock = clock ?? new SongClock(ctx);
    this.gain = ctx.createGain();
    this.gain.connect(ctx.destination);
  }

  get output(): GainNode {
    return this.gain;
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  get isPlaying(): boolean {
    return this.clock.isPlaying;
  }

  setBuffer(buffer: AudioBuffer | null): void {
    this.pause();
    this.buffer = buffer;
    this.clock.stop(0);
    this.resumeAt = 0;
  }

  set volume(v: number) {
    this.level = v;
    if (!this.source) return;
    const param = this.gain.gain;
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    const fadeInStart = this.fadeInEnd - this.fadeTime;
    if (now < fadeInStart) {
      // The source has not started yet: keep its fade-in, aimed at the new level.
      param.setValueAtTime(0, fadeInStart);
      param.linearRampToValueAtTime(v, this.fadeInEnd);
    } else {
      param.setValueAtTime(v, now);
    }
  }

  /** Song time the listener hears now. */
  position(): number {
    const heard = this.clock.heard();
    // The listener can never be past the end of the buffer, even before "ended" arrives.
    return this.buffer ? Math.min(heard, this.buffer.duration) : heard;
  }

  async play(from = this.clock.isPlaying ? this.clock.scheduledPosition() : this.resumeAt): Promise<void> {
    if (this.ctx.state !== "running") await this.ctx.resume();
    this.stopSource();
    if (this.buffer && from >= this.buffer.duration) {
      const end = this.buffer.duration;
      this.clock.stop(end);
      this.resumeAt = end;
      this.emit("ended", end);
      return;
    }
    this.clock.mapper.reset();
    const when = this.ctx.currentTime + this.startDelay;
    this.clock.start(from, when);
    if (this.buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.connect(this.gain);
      src.addEventListener("ended", () => this.onSourceEnded(src));
      this.source = src;
      const startAt = when + Math.max(0, -from);
      const param = this.gain.gain;
      param.setValueAtTime(0, startAt);
      param.linearRampToValueAtTime(this.level, startAt + this.fadeTime);
      this.fadeInEnd = startAt + this.fadeTime;
      src.start(startAt, Math.max(0, from));
    }
    this.emit("play", from);
  }

  /**
   * Freeze at `at`, or at the position the listener hears now. Without `at`,
   * the next play() resumes from the position already sent to the speakers,
   * so the audio still on its way out is not played twice.
   */
  pause(at?: number): void {
    const playing = this.clock.isPlaying;
    const pos = at ?? this.position();
    this.resumeAt = at ?? (playing ? this.clock.scheduledPosition() : this.resumeAt);
    this.stopSource();
    this.clock.stop(pos);
    this.emit("pause", pos);
  }

  async seek(t: number): Promise<void> {
    const wasPlaying = this.clock.isPlaying;
    if (wasPlaying) {
      this.stopSource();
      this.clock.stop(t);
      this.emit("seek", t);
      await this.play(t);
    } else {
      this.clock.stop(t);
      this.resumeAt = t;
      this.emit("seek", t);
    }
  }

  on(event: TransportEvent, fn: (t: number) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  private emit(event: TransportEvent, t: number): void {
    for (const fn of this.listeners.get(event) ?? []) fn(t);
  }

  /**
   * The audio thread finished a source. Only the current source ends the
   * transport. The last sample is still on its way to the listener, so the
   * position runs on with the audio clock up to the duration. The event can
   * arrive late on the main thread, so anchor to the context time at which the
   * end was rendered, not to when the event was handled.
   */
  private onSourceEnded(src: AudioBufferSourceNode): void {
    src.disconnect();
    if (this.source !== src) return;
    this.source = null;
    const end = this.duration;
    const renderedAt = Math.min(this.ctx.currentTime, this.clock.contextAtSong(end));
    this.clock.runOut(end, renderedAt, end);
    this.resumeAt = end;
    this.emit("ended", end);
  }

  /** Fade the current source out and stop it once the fade is done. */
  private stopSource(): void {
    const src = this.source;
    if (!src) return;
    // Clear first so an "ended" fired from inside stop() is not taken as the current source.
    this.source = null;
    const now = this.ctx.currentTime;
    const param = this.gain.gain;
    const current = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
    param.linearRampToValueAtTime(0, now + this.fadeTime);
    try {
      src.stop(now + this.fadeTime);
    } catch {
      // Not started, so no "ended" will come to disconnect it.
      src.disconnect();
    }
  }
}

/** Decode file bytes into an AudioBuffer (copying, since decode detaches the buffer). */
export async function decodeAudio(ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return ctx.decodeAudioData(bytes.slice(0));
}

export function bufferToMono(buffer: AudioBuffer): Float32Array {
  const chans = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  if (chans.length === 1) return chans[0]!;
  const out = new Float32Array(buffer.length);
  for (const c of chans) for (let i = 0; i < out.length; i++) out[i]! += c[i]! / chans.length;
  return out;
}
