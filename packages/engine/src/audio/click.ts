export interface ClickOptions {
  frequency?: number;
  gain?: number;
  /** Seconds. */
  duration?: number;
  destination?: AudioNode;
}

/** A short pitched blip at an exact context time. Returns the source so it can be cancelled. */
export function scheduleClick(ctx: BaseAudioContext, when: number, options: ClickOptions = {}): AudioScheduledSourceNode {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  const dur = options.duration ?? 0.05;
  const peak = options.gain ?? 0.5;
  osc.frequency.value = options.frequency ?? 1000;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(g).connect(options.destination ?? ctx.destination);
  osc.start(when);
  osc.stop(when + dur + 0.01);
  return osc;
}
