import type { Chart } from "@skeleton-crew/engine";
import lichChart from "./encounter.chart.json" with { type: "json" };
import maestroChart from "./maestro.chart.json" with { type: "json" };

export type BossId = "lich" | "maestro";

/** A boss's colours. The player's orange is shared by every boss and is not part of a theme. */
export interface Theme {
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  danger: string;
  dangerHi: string;
  bone: string;
  mute: string;
}

export interface SongInfo {
  /** Path under public/. */
  file: string;
  title: string;
  artist: string;
  licence: { name: string; url: string };
  source: string;
  /** Attribution to show, in the licensor's wording. */
  credit: string;
  /** How the shipped file differs from the original. */
  changes?: string;
}

export interface BossDef {
  id: BossId;
  name: string;
  theme: Theme;
  song: SongInfo;
  chart: Chart;
}

export const PLAYER_ORANGE = "#ff8a1f";

export const BOSSES: readonly BossDef[] = [
  {
    id: "lich",
    name: "The Drum Star",
    theme: { ink: "#0c0814", ink2: "#150e22", ink3: "#1f1531", line: "#3a2a58", danger: "#8f45ff", dangerHi: "#c3a0ff", bone: "#f3ecff", mute: "#b1a3cc" },
    song: {
      file: "music/the-9th-circle.flac",
      title: "The 9th Circle",
      artist: "Joth",
      licence: { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
      source: "https://opengameart.org/content/the-9th-circle",
      credit: '"The 9th Circle" by Joth, CC0 1.0',
    },
    chart: lichChart as Chart,
  },
  {
    id: "maestro",
    name: "The Phantom Maestro",
    theme: { ink: "#07110b", ink2: "#0c1a12", ink3: "#12261a", line: "#24442f", danger: "#3ee07a", dangerHi: "#b2ffc9", bone: "#eefff3", mute: "#9dbfa9" },
    song: {
      file: "music/ghostpocalypse-master.flac",
      title: "Ghostpocalypse - 7 Master",
      artist: "Kevin MacLeod",
      licence: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
      source: "https://incompetech.com/music/royalty-free/music.html",
      credit:
        '"Ghostpocalypse - 7 Master" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 License https://creativecommons.org/licenses/by/4.0/',
      changes: "Mixed to mono and faded out at 109.5 s",
    },
    chart: maestroChart as Chart,
  },
];

export const bossById = (id: string): BossDef | undefined => BOSSES.find((b) => b.id === id);

/** The songs offered on the author screen: each boss's bundled song, then an upload. */
export type AuthorSong = { id: BossId; song: SongInfo } | { id: "custom" };
export const AUTHOR_SONGS: readonly AuthorSong[] = [...BOSSES.map((b) => ({ id: b.id, song: b.song })), { id: "custom" }];

/** The song the author screen starts on: the boss's own. */
export const defaultAuthorSong = (boss: BossId): AuthorSong["id"] => boss;
