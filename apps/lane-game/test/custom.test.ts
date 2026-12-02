import { describe, expect, it } from "vitest";
import {
  CUSTOM_TITLE, MAX_SECONDS, MAX_UPLOAD_BYTES, MIN_SECONDS, THEME_KEY, UPLOAD, checkAudioFile, checkDuration, customSongs, defaultCustomSong,
  loadThemeChoice, saveThemeChoice, songTitle,
} from "../src/custom.ts";
import type { ThemeId } from "../src/themes.ts";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });
const reason = (r: { ok: boolean; reason?: string }) => (r.ok ? "" : r.reason ?? "");

describe("upload limits", () => {
  it("allows up to 50 MB and 10 seconds to 10 minutes", () => {
    expect(MAX_UPLOAD_BYTES).toBe(50 * 1024 * 1024);
    expect(MIN_SECONDS).toBe(10);
    expect(MAX_SECONDS).toBe(600);
  });
});

describe("checkAudioFile", () => {
  it("accepts audio types, and untyped files with an audio extension in any case", () => {
    expect(checkAudioFile(file("x", "audio/mpeg"))).toEqual({ ok: true });
    expect(checkAudioFile(file("SONG.MP3", ""))).toEqual({ ok: true });
    expect(checkAudioFile(file("track.flac", "application/octet-stream"))).toEqual({ ok: true });
    for (const ext of ["mp3", "wav", "ogg", "oga", "flac", "m4a", "aac", "opus", "webm"]) {
      expect(checkAudioFile(file(`a.${ext}`, "")).ok).toBe(true);
    }
  });

  it("accepts exactly 50 MB and refuses one byte more, saying why", () => {
    expect(checkAudioFile(file("a.mp3", "audio/mpeg", MAX_UPLOAD_BYTES)).ok).toBe(true);
    const r = checkAudioFile(file("a.mp3", "audio/mpeg", MAX_UPLOAD_BYTES + 1));
    expect(r.ok).toBe(false);
    expect(reason(r)).toContain("50 MB");
  });

  it("refuses an empty file", () => {
    const r = checkAudioFile(file("a.mp3", "audio/mpeg", 0));
    expect(r.ok).toBe(false);
    expect(reason(r)).toContain("empty");
  });

  it("refuses files that are not audio", () => {
    for (const f of [file("notes.pdf", "application/pdf"), file("clip.mp4", "video/mp4"), file("song.txt", ""), file("x.exe", "application/octet-stream")]) {
      const r = checkAudioFile(f);
      expect(r.ok).toBe(false);
      expect(reason(r)).toContain("audio");
    }
  });
});

describe("checkDuration", () => {
  it("accepts 10 seconds to 10 minutes inclusive", () => {
    for (const s of [10, 66, 600]) expect(checkDuration(s)).toEqual({ ok: true });
  });

  it("refuses too short, too long and non-finite lengths", () => {
    expect(reason(checkDuration(9.99))).toContain("10 seconds");
    expect(reason(checkDuration(600.01))).toContain("10 minutes");
    for (const s of [NaN, Infinity, -Infinity, 0, -5]) expect(checkDuration(s).ok).toBe(false);
  });
});

describe("songTitle", () => {
  it("drops only the last extension", () => {
    expect(songTitle("My Song.mp3")).toBe("My Song");
    expect(songTitle("a.b.wav")).toBe("a.b");
  });

  it("turns underscores into spaces, collapses whitespace and trims", () => {
    expect(songTitle("  cool__beat_ final .ogg")).toBe("cool beat final");
  });

  it("keeps 40 characters and cuts longer titles to 39 plus an ellipsis", () => {
    expect(songTitle(`${"a".repeat(40)}.mp3`)).toBe("a".repeat(40));
    const long = songTitle(`${"b".repeat(41)}.mp3`);
    expect(long).toBe(`${"b".repeat(39)}…`);
    expect(long.length).toBe(40);
  });

  it("falls back to Custom when nothing is left", () => {
    expect(CUSTOM_TITLE).toBe("Custom");
    for (const n of [".mp3", "", "   .wav"]) expect(songTitle(n)).toBe("Custom");
  });
});

describe("custom song choices", () => {
  const bundled = [
    { id: "435", title: "4.35", artist: "sdacfn" },
    { id: "drama", title: "Drama", artist: "Tricks & Traps" },
  ];

  it("offers each bundled song in order, then an upload", () => {
    expect(customSongs(bundled)).toEqual([
      { id: "435", label: "4.35", by: "sdacfn" },
      { id: "drama", label: "Drama", by: "Tricks & Traps" },
      { id: UPLOAD, label: "Upload your own", by: "" },
    ]);
  });

  it("starts on the first bundled song, or the upload when none ship", () => {
    expect(defaultCustomSong(bundled)).toBe("435");
    expect(defaultCustomSong([])).toBe(UPLOAD);
    expect(customSongs([])).toEqual([{ id: UPLOAD, label: "Upload your own", by: "" }]);
  });
});

describe("theme choice", () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };

  it("uses a fixed storage key", () => {
    expect(THEME_KEY).toBe("night-lanes.custom-theme");
  });

  it("loads any of the four stored themes", () => {
    for (const id of ["night", "ember", "aurora", "frost"] as ThemeId[]) {
      expect(loadThemeChoice({ getItem: (k) => (k === THEME_KEY ? id : null) })).toBe(id);
    }
  });

  it("falls back to night for a missing or unknown value, no storage, or a storage error", () => {
    for (const v of [null, "sunset", "", "NIGHT"]) expect(loadThemeChoice({ getItem: () => v })).toBe("night");
    expect(loadThemeChoice(null)).toBe("night");
    expect(loadThemeChoice({ getItem: () => { throw new Error("private mode"); } })).toBe("night");
  });

  it("saves under the key and never throws", () => {
    const s = memory();
    saveThemeChoice(s, "aurora");
    expect(s.m.get(THEME_KEY)).toBe("aurora");
    expect(() => saveThemeChoice(null, "ember")).not.toThrow();
    expect(() => saveThemeChoice({ setItem: () => { throw new Error("quota"); } }, "ember")).not.toThrow();
  });

  it("round-trips a choice", () => {
    const s = memory();
    saveThemeChoice(s, "frost");
    expect(loadThemeChoice(s)).toBe("frost");
  });
});
