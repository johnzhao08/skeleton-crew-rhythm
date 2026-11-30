import { afterEach, describe, expect, test, vi } from "vitest";
import {
  describeRecording,
  encodeWavPcm16,
  formatTimingAdvice,
  matchRecording,
  sha256Hex,
  sha256HexSync,
  sniffAudioFormat,
  type AudioFormat,
  type RecordingRef,
} from "../src/index.ts";
import { mulberry32 } from "../src/fixtures/index.ts";

const ascii = (s: string) => new TextEncoder().encode(s);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sha256HexSync", () => {
  test("empty input matches the FIPS 180-4 vector", () => {
    expect(sha256HexSync(new Uint8Array(0))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  test('"abc" matches the FIPS 180-4 vector', () => {
    expect(sha256HexSync(ascii("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("56-byte two-block message matches the FIPS 180-4 vector", () => {
    const msg = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
    expect(sha256HexSync(ascii(msg))).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });

  test("one million 'a' matches the FIPS 180-4 vector", () => {
    const bytes = new Uint8Array(1_000_000).fill(0x61);
    expect(sha256HexSync(bytes)).toBe("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  });

  test("accepts an ArrayBuffer and returns the same digest as a Uint8Array", () => {
    const bytes = ascii("abc");
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    expect(sha256HexSync(buffer)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("hashes only the visible window of a Uint8Array view", () => {
    const backing = ascii("xxabcxx");
    expect(sha256HexSync(backing.subarray(2, 5))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("returns 64 lowercase hex characters", () => {
    expect(sha256HexSync(ascii("hello"))).toMatch(/^[0-9a-f]{64}$/);
  });

  test("equals sha256Hex (WebCrypto) on 100 kB of pseudo-random bytes", async () => {
    const rand = mulberry32(12345);
    const bytes = new Uint8Array(100_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(rand() * 256);
    expect(sha256HexSync(bytes)).toBe(await sha256Hex(bytes));
  });

  test("hashes 10 MB in under 2 s", () => {
    const bytes = new Uint8Array(10 * 1024 * 1024).fill(0x5a);
    const start = performance.now();
    sha256HexSync(bytes);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe("sha256Hex without crypto.subtle", () => {
  test("falls back to the pure implementation when crypto is undefined", async () => {
    vi.stubGlobal("crypto", undefined);
    expect(await sha256Hex(ascii("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("falls back when crypto exists but subtle is undefined", async () => {
    vi.stubGlobal("crypto", {});
    expect(await sha256Hex(ascii("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("uses subtle.digest when it is available", async () => {
    const digest = vi.fn(async () => new Uint8Array(32).fill(0xab).buffer);
    vi.stubGlobal("crypto", { subtle: { digest } });
    const hex = await sha256Hex(ascii("abc"));
    expect(digest).toHaveBeenCalledTimes(1);
    expect(hex).toBe("ab".repeat(32));
  });

  test("describeRecording still hashes the file when crypto is undefined", async () => {
    vi.stubGlobal("crypto", undefined);
    const ref = await describeRecording("a.wav", ascii("abc"), 1);
    expect(ref.sha256).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(ref.byteLength).toBe(3);
  });
});

describe("decoded length check", () => {
  const base: RecordingRef = { name: "song.mp3", sha256: "same", byteLength: 10, duration: 10 };

  test("describeRecording stores sampleRate and frames when decoded info is given", async () => {
    const ref = await describeRecording("song.wav", ascii("abc"), 10, undefined, { sampleRate: 44100, frames: 441000 });
    expect(ref.sampleRate).toBe(44100);
    expect(ref.frames).toBe(441000);
  });

  test("describeRecording leaves sampleRate and frames unset when decoded info is omitted", async () => {
    const ref = await describeRecording("song.wav", ascii("abc"), 10, "audio/song.wav");
    expect(ref.sampleRate).toBeUndefined();
    expect(ref.frames).toBeUndefined();
    expect(ref.src).toBe("audio/song.wav");
    expect(ref.duration).toBe(10);
  });

  test("a 1,105-frame difference at 44.1 kHz fails and names the decoder and 25.1 ms", () => {
    const expected = { ...base, sampleRate: 44100, frames: 441000 };
    const actual = { ...base, duration: 10.025, sampleRate: 44100, frames: 441000 - 1105 };
    const result = matchRecording(expected, actual);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("25.1 ms");
      expect(result.reason).toContain("decoder");
    }
  });

  test("reports the difference in ms regardless of which side has more frames", () => {
    const expected = { ...base, sampleRate: 44100, frames: 441000 - 1105 };
    const actual = { ...base, duration: 10.025, sampleRate: 44100, frames: 441000 };
    const result = matchRecording(expected, actual);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("25.1 ms");
  });

  test("a difference of exactly 1 frame is accepted", () => {
    const expected = { ...base, sampleRate: 48000, frames: 480000 };
    expect(matchRecording(expected, { ...expected, frames: 480001 }).ok).toBe(true);
    expect(matchRecording(expected, { ...expected, frames: 479999 }).ok).toBe(true);
  });

  test("a difference of 2 frames is rejected", () => {
    const expected = { ...base, sampleRate: 48000, frames: 480000 };
    expect(matchRecording(expected, { ...expected, frames: 480002 }).ok).toBe(false);
  });

  test("equal frames are accepted even when durations differ by rounding", () => {
    const expected = { ...base, duration: 10, sampleRate: 44100, frames: 441000 };
    const actual = { ...base, duration: 10.004, sampleRate: 44100, frames: 441000 };
    expect(matchRecording(expected, actual).ok).toBe(true);
  });

  test("different sample rates skip the frame check and use only the duration check", () => {
    const expected = { ...base, sampleRate: 44100, frames: 441000 };
    const actual = { ...base, sampleRate: 48000, frames: 480000 };
    expect(matchRecording(expected, actual).ok).toBe(true);
    const longer = { ...actual, duration: 11 };
    expect(matchRecording(expected, longer).ok).toBe(false);
  });

  test("a missing sampleRate on either side skips the frame check", () => {
    const withRate = { ...base, sampleRate: 44100, frames: 441000 };
    const noRate = { ...base, frames: 441000 - 1105 };
    expect(matchRecording(withRate, noRate).ok).toBe(true);
    expect(matchRecording(noRate, withRate).ok).toBe(true);
  });

  test("missing frames on either side skips the frame check", () => {
    const withFrames = { ...base, sampleRate: 44100, frames: 441000 };
    const noFrames = { ...base, sampleRate: 44100 };
    expect(matchRecording(withFrames, noFrames).ok).toBe(true);
    expect(matchRecording(noFrames, withFrames).ok).toBe(true);
  });

  test("the hash check still runs first and reports a different file", () => {
    const expected = { ...base, sampleRate: 44100, frames: 441000 };
    const actual = { ...expected, sha256: "other", frames: 441000 - 1105 };
    const result = matchRecording(expected, actual);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toContain("decoder");
  });
});

describe("sniffAudioFormat", () => {
  const bytesOf = (...parts: (string | number[])[]): Uint8Array => {
    const out: number[] = [];
    for (const p of parts) out.push(...(typeof p === "string" ? Array.from(ascii(p)) : p));
    return Uint8Array.from(out);
  };
  const pad = (b: Uint8Array, n = 32): Uint8Array => {
    const out = new Uint8Array(Math.max(n, b.length));
    out.set(b);
    return out;
  };

  test("RIFF....WAVE is wav", () => {
    expect(sniffAudioFormat(pad(bytesOf("RIFF", [0, 0, 0, 0], "WAVE")))).toBe("wav");
  });

  test("RIFF with a non-WAVE form type is unknown", () => {
    expect(sniffAudioFormat(pad(bytesOf("RIFF", [0, 0, 0, 0], "AVI ")))).toBe("unknown");
  });

  test("fLaC is flac", () => {
    expect(sniffAudioFormat(pad(bytesOf("fLaC")))).toBe("flac");
  });

  test("ID3 tag is mp3", () => {
    expect(sniffAudioFormat(pad(bytesOf("ID3", [4, 0])))).toBe("mp3");
  });

  test("an MPEG frame sync (0xFF 0xFB) is mp3", () => {
    expect(sniffAudioFormat(pad(Uint8Array.from([0xff, 0xfb, 0x90, 0x00])))).toBe("mp3");
  });

  test("0xFF followed by a byte without the top three bits set is not mp3", () => {
    expect(sniffAudioFormat(pad(Uint8Array.from([0xff, 0x1f, 0x00, 0x00])))).toBe("unknown");
  });

  test("OggS is ogg", () => {
    expect(sniffAudioFormat(pad(bytesOf("OggS")))).toBe("ogg");
  });

  test("ftyp at offset 4 is m4a", () => {
    expect(sniffAudioFormat(pad(bytesOf([0, 0, 0, 0x20], "ftyp", "M4A ")))).toBe("m4a");
  });

  test("ftyp at offset 0 is not m4a", () => {
    expect(sniffAudioFormat(pad(bytesOf("ftyp", "M4A ")))).toBe("unknown");
  });

  test("an ArrayBuffer input is sniffed the same as a Uint8Array", () => {
    const wav = pad(bytesOf("RIFF", [0, 0, 0, 0], "WAVE"));
    const buffer = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer;
    expect(sniffAudioFormat(buffer)).toBe("wav");
  });

  test("a Uint8Array view with a non-zero byteOffset is sniffed from its own start", () => {
    const backing = bytesOf([1, 2, 3], "fLaC", [0, 0, 0, 0, 0, 0, 0, 0]);
    expect(sniffAudioFormat(backing.subarray(3))).toBe("flac");
  });

  test("unrecognised bytes are unknown", () => {
    expect(sniffAudioFormat(new Uint8Array(32))).toBe("unknown");
    expect(sniffAudioFormat(ascii("this is a text file, not audio"))).toBe("unknown");
  });

  test("empty and very short input that matches nothing is unknown", () => {
    expect(sniffAudioFormat(new Uint8Array(0))).toBe("unknown");
    expect(sniffAudioFormat(Uint8Array.from([1, 2, 3, 4, 5]))).toBe("unknown");
  });
});

describe("formatTimingAdvice", () => {
  test.each(["mp3", "m4a"] as AudioFormat[])("%s returns advice about encoder padding and WAV or FLAC", (format) => {
    const advice = formatTimingAdvice(format);
    expect(typeof advice).toBe("string");
    expect(advice).toMatch(/padding/i);
    expect(advice).toMatch(/WAV/);
    expect(advice).toMatch(/FLAC/);
  });

  test.each(["wav", "flac", "ogg", "unknown"] as AudioFormat[])("%s returns null", (format) => {
    expect(formatTimingAdvice(format)).toBeNull();
  });
});

describe("encodeWavPcm16", () => {
  function parseWav(wav: Uint8Array) {
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const tag = (o: number) => String.fromCharCode(wav[o]!, wav[o + 1]!, wav[o + 2]!, wav[o + 3]!);
    const channels = view.getUint16(22, true);
    const dataSize = view.getUint32(40, true);
    const samples: number[] = [];
    for (let i = 0; i < dataSize / 2; i++) samples.push(view.getInt16(44 + i * 2, true));
    return {
      riff: tag(0),
      riffSize: view.getUint32(4, true),
      wave: tag(8),
      fmt: tag(12),
      fmtSize: view.getUint32(16, true),
      format: view.getUint16(20, true),
      channels,
      sampleRate: view.getUint32(24, true),
      byteRate: view.getUint32(28, true),
      blockAlign: view.getUint16(32, true),
      bits: view.getUint16(34, true),
      data: tag(36),
      dataSize,
      samples,
    };
  }

  function stereoSine(frames: number): [Float32Array, Float32Array] {
    const l = new Float32Array(frames);
    const r = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      l[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / 44100);
      r[i] = 0.5 * Math.cos((2 * Math.PI * 220 * i) / 44100);
    }
    return [l, r];
  }

  test("writes a 44-byte canonical header followed by 16-bit PCM data", () => {
    const frames = 1000;
    const wav = encodeWavPcm16(stereoSine(frames), 44100);
    expect(wav).toBeInstanceOf(Uint8Array);
    expect(wav.length).toBe(44 + frames * 2 * 2);
    const p = parseWav(wav);
    expect(p.riff).toBe("RIFF");
    expect(p.wave).toBe("WAVE");
    expect(p.fmt).toBe("fmt ");
    expect(p.data).toBe("data");
    expect(p.fmtSize).toBe(16);
    expect(p.format).toBe(1);
    expect(p.channels).toBe(2);
    expect(p.sampleRate).toBe(44100);
    expect(p.byteRate).toBe(44100 * 2 * 2);
    expect(p.blockAlign).toBe(4);
    expect(p.bits).toBe(16);
    expect(p.dataSize).toBe(frames * 4);
    expect(p.riffSize).toBe(36 + p.dataSize);
  });

  test("header fields follow the channel count and sample rate (mono, 48 kHz)", () => {
    const wav = encodeWavPcm16([new Float32Array(10)], 48000);
    const p = parseWav(wav);
    expect(p.channels).toBe(1);
    expect(p.sampleRate).toBe(48000);
    expect(p.byteRate).toBe(96000);
    expect(p.blockAlign).toBe(2);
    expect(p.dataSize).toBe(20);
    expect(p.riffSize).toBe(56);
  });

  test("interleaved samples round-trip within 1/32767 for a stereo signal", () => {
    const frames = 2000;
    const [l, r] = stereoSine(frames);
    const p = parseWav(encodeWavPcm16([l, r], 44100));
    expect(p.samples.length).toBe(frames * 2);
    const tolerance = 1 / 32767 + 1e-9;
    for (let i = 0; i < frames; i++) {
      expect(Math.abs(p.samples[i * 2]! / 32767 - l[i]!)).toBeLessThanOrEqual(tolerance);
      expect(Math.abs(p.samples[i * 2 + 1]! / 32767 - r[i]!)).toBeLessThanOrEqual(tolerance);
    }
  });

  test("channels are interleaved frame by frame, left first", () => {
    const left = Float32Array.from([0.5, 0.5, 0.5]);
    const right = Float32Array.from([-0.5, -0.5, -0.5]);
    const p = parseWav(encodeWavPcm16([left, right], 44100));
    expect(p.samples.length).toBe(6);
    for (let i = 0; i < 3; i++) {
      expect(p.samples[i * 2]).toBeGreaterThan(16000);
      expect(p.samples[i * 2 + 1]).toBeLessThan(-16000);
    }
  });

  test("samples are written as little-endian signed 16-bit", () => {
    const wav = encodeWavPcm16([Float32Array.from([1])], 44100);
    // +1.0 scales to 32767 = 0x7FFF, so bytes are FF 7F.
    expect(wav[44]).toBe(0xff);
    expect(wav[45]).toBe(0x7f);
  });

  test("full-scale and silent samples map to the 16-bit extremes and zero", () => {
    const p = parseWav(encodeWavPcm16([Float32Array.from([1, 0, -1])], 44100));
    expect(p.samples[0]).toBe(32767);
    expect(p.samples[1]).toBe(0);
    expect([-32768, -32767]).toContain(p.samples[2]);
  });

  test("samples outside [-1, 1] are clamped", () => {
    const p = parseWav(encodeWavPcm16([Float32Array.from([2.5, -2.5, 1.0001, -1.0001])], 44100));
    expect(p.samples[0]).toBe(32767);
    expect([-32768, -32767]).toContain(p.samples[1]);
    expect(p.samples[2]).toBe(32767);
    expect([-32768, -32767]).toContain(p.samples[3]);
  });

  test("accepts the maximum of 8 channels", () => {
    const channels = Array.from({ length: 8 }, () => new Float32Array(4));
    const p = parseWav(encodeWavPcm16(channels, 44100));
    expect(p.channels).toBe(8);
    expect(p.blockAlign).toBe(16);
    expect(p.dataSize).toBe(4 * 16);
  });

  test("throws for zero channels", () => {
    expect(encodeWavPcm16([new Float32Array(4)], 44100).length).toBe(44 + 8);
    expect(() => encodeWavPcm16([], 44100)).toThrow(Error);
    expect(() => encodeWavPcm16([], 44100)).not.toThrow(TypeError);
  });

  test("throws for more than 8 channels", () => {
    const eight = Array.from({ length: 8 }, () => new Float32Array(4));
    expect(encodeWavPcm16(eight, 44100).length).toBe(44 + 8 * 4 * 2);
    const nine = Array.from({ length: 9 }, () => new Float32Array(4));
    expect(() => encodeWavPcm16(nine, 44100)).toThrow(Error);
    expect(() => encodeWavPcm16(nine, 44100)).not.toThrow(TypeError);
  });

  test("throws when channel lengths differ", () => {
    expect(encodeWavPcm16([new Float32Array(4), new Float32Array(4)], 44100).length).toBe(44 + 16);
    expect(() => encodeWavPcm16([new Float32Array(4), new Float32Array(5)], 44100)).toThrow(Error);
    expect(() => encodeWavPcm16([new Float32Array(4), new Float32Array(5)], 44100)).not.toThrow(TypeError);
  });
});
