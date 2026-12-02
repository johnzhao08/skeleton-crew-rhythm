import type { Chart } from "@skeleton-crew/engine";
import { describe, expect, it } from "vitest";
import { FIGHT } from "../src/game.ts";
import bundled from "../src/encounter.chart.json" with { type: "json" };
import { AUTHOR_SONGS, BOSSES, PLAYER_ORANGE, bossById, defaultAuthorSong, type BossDef, type Theme } from "../src/bosses.ts";

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Hue in degrees, 0 to 360. */
const hue = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

const luminance = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const isGreenest = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return g > r && g > b;
};

const boss = (id: string): BossDef => {
  const found = bossById(id);
  if (!found) throw new Error(`no boss ${id}`);
  return found;
};

describe("BOSSES", () => {
  it("lists the Drum Star first and the maestro second, and nothing else", () => {
    expect(BOSSES.map((b) => [b.id, b.name])).toEqual([
      ["star", "The Drum Star"],
      ["maestro", "The Phantom Maestro"],
    ]);
  });

  it("finds a boss by id, and returns undefined for an unknown id", () => {
    expect(bossById("star")).toBe(BOSSES[0]);
    expect(bossById("maestro")).toBe(BOSSES[1]);
    expect(bossById("nope")).toBeUndefined();
  });

  it.each(["star", "maestro"])("%s: chart loads with at least 40 slams and names the song file", (id) => {
    const b = boss(id);
    const song = FIGHT.load(b.chart);
    expect(song.ok).toBe(true);
    expect(song.notes.length).toBeGreaterThanOrEqual(40);
    expect(b.chart.recording.name).toBe(b.song.file.split("/").pop());
  });
});

describe("themes", () => {
  it("keeps the player orange at #ff8a1f", () => {
    expect(PLAYER_ORANGE).toBe("#ff8a1f");
  });

  it.each(["star", "maestro"])("%s: every colour is a #rrggbb hex, and none is the player orange or a player key", (id) => {
    const theme: Theme = boss(id).theme;
    for (const [key, value] of Object.entries(theme)) {
      expect(value, key).toMatch(/^#[0-9a-f]{6}$/i);
      expect(value.toLowerCase(), key).not.toBe(PLAYER_ORANGE);
    }
    expect(Object.keys(theme).filter((k) => /player|orange/i.test(k))).toEqual([]);
  });

  it("gives the Drum Star its purple", () => {
    const t = boss("star").theme;
    expect(t.danger.toLowerCase()).toBe("#8f45ff");
    expect(t.dangerHi.toLowerCase()).toBe("#c3a0ff");
    expect(t.ink.toLowerCase()).toBe("#0c0814");
  });

  it("gives the maestro a green danger and highlight, on a dark green-leaning ink", () => {
    const t = boss("maestro").theme;
    for (const colour of [t.danger, t.dangerHi]) {
      expect(hue(colour)).toBeGreaterThanOrEqual(90);
      expect(hue(colour)).toBeLessThanOrEqual(160);
      expect(isGreenest(colour)).toBe(true);
    }
    const ink = rgb(t.ink);
    expect(luminance(t.ink) < 0.02 || ink.every((v) => v < 0x20)).toBe(true);
    expect(Math.max(...ink)).toBe(ink[1]);
  });
});

describe("songs", () => {
  it("credits The 9th Circle for the Drum Star under CC0, with the bundled chart", () => {
    const b = boss("star");
    expect(b.song.file).toBe("music/the-9th-circle.flac");
    expect(b.song.title).toBe("The 9th Circle");
    expect(b.song.artist).toBe("Joth");
    expect(b.song.licence).toEqual({ name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" });
    expect(b.chart).toEqual(bundled);
  });

  it("credits Ghostpocalypse - 7 Master for the maestro under CC BY 4.0, in incompetech's wording", () => {
    const b = boss("maestro");
    expect(b.song.file).toBe("music/ghostpocalypse-master.flac");
    expect(b.song.title).toBe("Ghostpocalypse - 7 Master");
    expect(b.song.artist).toBe("Kevin MacLeod");
    expect(b.song.licence).toEqual({ name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" });
    expect(b.song.source.startsWith("https://incompetech.com")).toBe(true);
    for (const part of ["Ghostpocalypse - 7 Master", "Kevin MacLeod", "incompetech.com", "Creative Commons: By Attribution 4.0"]) {
      expect(b.song.credit).toContain(part);
    }
  });
});

describe("maestro encounter", () => {
  const chart: Chart = boss("maestro").chart;
  const song = FIGHT.load(chart);
  const slams = chart.cues.filter((c) => c.kind === "slam");

  it("sends every slam from one of four sides for 8 damage", () => {
    expect(slams.length).toBeGreaterThan(0);
    for (const s of slams) {
      expect(["up", "down", "left", "right"], s.id).toContain(s.lane);
      expect((s.data as { damage?: number } | undefined)?.damage, s.id).toBe(8);
    }
  });

  it("keeps every slam between 1 s and 110 s", () => {
    expect(song.notes.length).toBeGreaterThan(0);
    for (const n of song.notes) {
      expect(n.start, n.id).toBeGreaterThanOrEqual(1);
      expect(n.start, n.id).toBeLessThanOrEqual(110);
    }
  });

  it("goes quiet from 57 s to 71 s, with slams on both sides of the break", () => {
    expect(song.notes.filter((n) => n.start >= 57 && n.start <= 71).map((n) => n.start)).toEqual([]);
    expect(song.notes.some((n) => n.start < 57)).toBe(true);
    expect(song.notes.some((n) => n.start > 71)).toBe(true);
  });

  it("has a beat map at about 160 BPM", () => {
    const times = chart.beats.filter((m) => m.kind === "beat").map((m) => m.time).sort((a, b) => a - b);
    expect(times.length).toBeGreaterThan(2);
    const gaps = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)]!;
    expect(median).toBeGreaterThanOrEqual(0.35);
    expect(median).toBeLessThanOrEqual(0.4);
  });
});

describe("AUTHOR_SONGS", () => {
  it("offers the Drum Star's song, then the maestro's song, then a custom upload", () => {
    expect(AUTHOR_SONGS).toEqual([
      { id: "star", song: boss("star").song },
      { id: "maestro", song: boss("maestro").song },
      { id: "custom" },
    ]);
  });

  it("gives each bundled entry exactly that boss's SongInfo", () => {
    for (const b of BOSSES) {
      const entry = AUTHOR_SONGS.find((s) => s.id === b.id);
      expect(entry && "song" in entry ? entry.song : undefined, b.id).toBe(b.song);
    }
  });

  it("gives the custom entry no bundled song", () => {
    expect(AUTHOR_SONGS[2]).toEqual({ id: "custom" });
    expect(AUTHOR_SONGS[2]).not.toHaveProperty("song");
  });
});

describe("defaultAuthorSong", () => {
  it("returns each boss's own song id", () => {
    expect(defaultAuthorSong("star")).toBe("star");
    expect(defaultAuthorSong("maestro")).toBe("maestro");
  });

  it("returns an id that is in AUTHOR_SONGS", () => {
    for (const b of BOSSES) expect(AUTHOR_SONGS.map((s) => s.id)).toContain(defaultAuthorSong(b.id));
  });
});
