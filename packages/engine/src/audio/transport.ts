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
  }

  set volume(v: number) {
    this.gain.gain.value = v;
  }

  /** Song time the listener hears now. */
  position(): number {
    return this.clock.heard();
  }

  async play(from = this.clock.isPlaying ? this.clock.scheduledPosition() : this.clock.songAtContext(0)): Promise<void> {
    if (this.ctx.state !== "running") await this.ctx.resume();
    this.stopSource();
    if (this.buffer && from >= this.buffer.duration) {
      const end = this.buffer.duration;
      this.clock.stop(end);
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
      src.start(when + Math.max(0, -from), Math.max(0, from));
    }
    this.emit("play", from);
  }

  /** Freeze at `at`, or at the position the listener hears now. */
  pause(at?: number): void {
    const pos = at ?? (this.clock.isPlaying ? this.clock.heard() : this.clock.songAtContext(0));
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

  /** The audio thread finished a source. Only the current source ends the transport. */
  private onSourceEnded(src: AudioBufferSourceNode): void {
    if (this.source !== src) return;
    this.source = null;
    src.disconnect();
    const end = this.duration;
    this.clock.stop(end);
    this.emit("ended", end);
  }

  private stopSource(): void {
    const src = this.source;
    if (!src) return;
    // Clear first so an "ended" fired from inside stop() is not taken as the current source.
    this.source = null;
    try {
      src.stop();
    } catch {
      /* not started */
    }
    src.disconnect();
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
