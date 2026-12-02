// The songs shipped with Night Lanes, in menu order, each with its chart and color theme.
import type { Chart } from "@skeleton-crew/engine";
import dramaChart from "./drama.chart.json" with { type: "json" };
import songChart from "./song.chart.json" with { type: "json" };
import type { ThemeId } from "./themes.ts";

export interface BundledTrack {
  id: string;
  title: string;
  artist: string;
  /** File name under public/music. */
  file: string;
  theme: ThemeId;
  creditHref: string;
  chart: Chart;
}

export const BUNDLED: readonly BundledTrack[] = [
  { id: "435", title: "4.35", artist: "sdacfn", file: "4.35.flac", theme: "night", creditHref: "https://opengameart.org/content/435", chart: songChart as Chart },
  {
    id: "drama", title: "Drama", artist: "Tricks & Traps", file: "drama.flac", theme: "ember",
    creditHref: "https://opengameart.org/content/free-rhythm-game-music-pack-2", chart: dramaChart as Chart,
  },
];
