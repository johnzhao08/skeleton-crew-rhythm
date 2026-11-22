/**
 * A procedurally generated percussion track with known ground truth. It is
 * original and rights-clean, has a drum fill before a tempo change, and is
 * used for analysis tests and as a fallback track in the apps.
 */

export type Instrument = "kick" | "snare" | "hat" | "stab";

export interface DemoHit {
  time: number;
  instrument: Instrument;
}

export interface DemoTrack {
  samples: Float32Array;
  sampleRate: number;
  duration: number;
  /** Ground-truth beat times. */
  beats: number[];
  hits: DemoHit[];
  sections: { startTime: number; bpm: number; label: string }[];
}

export interface DemoTrackOptions {
  sampleRate?: number;
  /** Silence before the first beat, seconds. The default puts a snare at 12.384 s, as in the brief. */
  leadIn?: number;
  /** BPM of the first and second section. */
  bpmA?: number;
  bpmB?: number;
  barsA?: number;
  barsB?: number;
  seed?: number;
}

export function generateDemoTrack(options: DemoTrackOptions = {}): DemoTrack {
  const sr = options.sampleRate ?? 44100;
  const leadIn = options.leadIn ?? 0.44025;
  const bpmA = options.bpmA ?? 100;
  const bpmB = options.bpmB ?? 128;
  const barsA = options.barsA ?? 4;
  const barsB = options.barsB ?? 8;
  const rand = mulberry32(options.seed ?? 7);

  const beats: number[] = [];
  const hits: DemoHit[] = [];
  let t = leadIn;
  const sectionB = leadIn + barsA * 4 * (60 / bpmA);
  for (let bar = 0; bar < barsA + barsB; bar++) {
    const inB = bar >= barsA;
    const spb = 60 / (inB ? bpmB : bpmA);
    const fillBar = bar === barsA - 1 || bar === barsA + barsB - 1;
    for (let beat = 0; beat < 4; beat++) {
      const bt = t + beat * spb;
      beats.push(bt);
      const fill = fillBar && beat >= 2;
      if (beat === 0 || (beat === 2 && !fill)) hits.push({ time: bt, instrument: "kick" });
      if (fill) {
        // Drum fill: four 16th-note snares per beat telegraph the change.
        for (let s = 0; s < 4; s++) hits.push({ time: bt + (s * spb) / 4, instrument: "snare" });
      } else if (beat === 1 || beat === 3) {
        hits.push({ time: bt, instrument: "snare" });
      }
      if (!fill) {
        hits.push({ time: bt, instrument: "hat" });
        hits.push({ time: bt + spb / 2, instrument: "hat" });
      }
      if (inB && beat === 0 && bar % 2 === 1) hits.push({ time: bt + spb * 1.5, instrument: "stab" });
    }
    t += 4 * spb;
  }
  beats.push(t);
  hits.push({ time: t, instrument: "kick" }, { time: t, instrument: "stab" });
  const duration = t + 1.5;
  const samples = new Float32Array(Math.ceil(duration * sr));

  for (const h of hits) render(samples, sr, h, rand);
  // Soft clip and normalise.
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.tanh(samples[i]! * 1.2);
    peak = Math.max(peak, Math.abs(samples[i]!));
  }
  const g = 0.9 / (peak || 1);
  for (let i = 0; i < samples.length; i++) samples[i]! *= g;

  hits.sort((a, b) => a.time - b.time);
  return {
    samples,
    sampleRate: sr,
    duration: samples.length / sr,
    beats,
    hits,
    sections: [
      { startTime: leadIn, bpm: bpmA, label: "A" },
      { startTime: sectionB, bpm: bpmB, label: "B" },
    ],
  };
}

function render(out: Float32Array, sr: number, hit: DemoHit, rand: () => number): void {
  const start = Math.round(hit.time * sr);
  const add = (i: number, v: number) => {
    const k = start + i;
    if (k >= 0 && k < out.length) out[k]! += v;
  };
  switch (hit.instrument) {
    case "kick": {
      const len = Math.round(0.35 * sr);
      let phase = 0;
      for (let i = 0; i < len; i++) {
        const tt = i / sr;
        const f = 50 + 90 * Math.exp(-tt * 30);
        phase += (2 * Math.PI * f) / sr;
        add(i, 0.9 * Math.sin(phase) * Math.exp(-tt * 9));
      }
      break;
    }
    case "snare": {
      const len = Math.round(0.2 * sr);
      // Band-passed noise (~350 Hz to ~2 kHz) plus a tonal body.
      let lp1 = 0;
      let lp2 = 0;
      for (let i = 0; i < len; i++) {
        const tt = i / sr;
        const n = rand() * 2 - 1;
        lp1 += 0.3 * (n - lp1);
        lp2 += 0.05 * (lp1 - lp2);
        add(i, 1.1 * (lp1 - lp2) * Math.exp(-tt * 20) + 0.3 * Math.sin(2 * Math.PI * 230 * tt) * Math.exp(-tt * 30));
      }
      break;
    }
    case "hat": {
      const len = Math.round(0.05 * sr);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const tt = i / sr;
        const n = rand() * 2 - 1;
        add(i, 0.18 * (n - prev) * Math.exp(-tt * 90));
        prev = n;
      }
      break;
    }
    case "stab": {
      const len = Math.round(0.25 * sr);
      for (let i = 0; i < len; i++) {
        const tt = i / sr;
        let v = 0;
        for (const f of [220, 277.18, 329.63]) v += ((tt * f) % 1) * 2 - 1;
        const env = Math.min(1, tt * 2000) * Math.exp(-tt * 10);
        add(i, 0.12 * v * env);
      }
      break;
    }
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Encode mono float samples as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}
