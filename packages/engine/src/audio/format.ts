export type AudioFormat = "wav" | "flac" | "mp3" | "ogg" | "m4a" | "unknown";

/** Identify an audio container from its leading bytes. */
export function sniffAudioFormat(bytes: ArrayBuffer | Uint8Array): AudioFormat {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const tag = (offset: number, text: string) => {
    if (b.length < offset + text.length) return false;
    for (let i = 0; i < text.length; i++) if (b[offset + i] !== text.charCodeAt(i)) return false;
    return true;
  };
  if (tag(0, "RIFF") && tag(8, "WAVE")) return "wav";
  if (tag(0, "fLaC")) return "flac";
  if (tag(0, "ID3")) return "mp3";
  if (b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return "mp3";
  if (tag(0, "OggS")) return "ogg";
  if (tag(4, "ftyp")) return "m4a";
  return "unknown";
}

/** Advice for formats whose decoded start can shift between browsers; null when timing is frame-exact. */
export function formatTimingAdvice(format: AudioFormat): string | null {
  if (format !== "mp3" && format !== "m4a") return null;
  return `${format.toUpperCase()} files carry encoder padding that browsers may handle differently, which can shift chart timing. Use WAV or FLAC for frame-exact timing.`;
}

/** Encode channels as a 16-bit PCM WAV file (44-byte header, interleaved little-endian samples). */
export function encodeWavPcm16(channels: readonly Float32Array[], sampleRate: number): Uint8Array {
  const count = channels.length;
  if (count < 1 || count > 8) throw new Error(`WAV export needs 1 to 8 channels, got ${count}`);
  const frames = channels[0]!.length;
  if (channels.some((c) => c.length !== frames)) throw new Error("WAV export needs channels of equal length");

  const blockAlign = count * 2;
  const dataSize = frames * blockAlign;
  const out = new Uint8Array(44 + dataSize);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const s = Math.max(-1, Math.min(1, channels[c]![i]!));
      // Symmetric scale keeps every sample within half a step of s * 32767.
      view.setInt16(offset, Math.round(s * 32767), true);
      offset += 2;
    }
  }
  return out;
}
