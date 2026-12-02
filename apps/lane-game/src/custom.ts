// Rules for a player's own song: which files to accept, how long a song may be, how its title
// reads, and where the chosen color theme is kept. Pure, so the screens stay thin.
import { isThemeId, type ThemeId } from "./themes.ts";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const MIN_SECONDS = 10;
export const MAX_SECONDS = 600;
export const THEME_KEY = "night-lanes.custom-theme";
/** The custom card's name, and the title of an upload whose file name leaves nothing to show. */
export const CUSTOM_TITLE = "Custom";
/** The song choice that means the player's own file. */
export const UPLOAD = "upload";

export interface CustomSong { id: string; label: string; by: string }

/** The songs a custom chart can be recorded on: each bundled song in menu order, then an upload. */
export function customSongs(bundled: readonly { id: string; title: string; artist: string }[]): CustomSong[] {
  return [...bundled.map((b) => ({ id: b.id, label: b.title, by: b.artist })), { id: UPLOAD, label: "Upload your own", by: "" }];
}

/** A bundled song works without any upload, so the custom screen starts on the first one. */
export function defaultCustomSong(bundled: readonly { id: string }[]): string {
  return bundled[0]?.id ?? UPLOAD;
}

export type Check = { ok: true } | { ok: false; reason: string };
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "oga", "flac", "m4a", "aac", "opus", "webm"]);

/** Browsers often leave `type` empty or generic, so a known audio extension also counts. */
export function checkAudioFile(file: { name: string; type: string; size: number }): Check {
  const ext = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? "";
  if (!file.type.startsWith("audio/") && !AUDIO_EXTENSIONS.has(ext)) return { ok: false, reason: "That file is not audio. Choose an MP3, WAV, OGG, FLAC or M4A file." };
  if (file.size <= 0) return { ok: false, reason: "That file is empty." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, reason: "That file is over 50 MB." };
  return { ok: true };
}

export function checkDuration(seconds: number): Check {
  if (!Number.isFinite(seconds) || seconds <= 0) return { ok: false, reason: "Could not read the song's length." };
  if (seconds < MIN_SECONDS) return { ok: false, reason: "Songs must be at least 10 seconds long." };
  if (seconds > MAX_SECONDS) return { ok: false, reason: "Songs can be at most 10 minutes long." };
  return { ok: true };
}

/** A display title from a file name: no extension, underscores as spaces, at most 40 characters. */
export function songTitle(fileName: string): string {
  const title = fileName.replace(/\.[^.]*$/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!title) return CUSTOM_TITLE;
  const chars = [...title];
  return chars.length > 40 ? `${chars.slice(0, 39).join("")}…` : title;
}

export function loadThemeChoice(storage: { getItem(key: string): string | null } | null): ThemeId {
  try {
    const value = storage?.getItem(THEME_KEY);
    return isThemeId(value) ? value : "night";
  } catch {
    return "night";
  }
}

export function saveThemeChoice(storage: { setItem(key: string, value: string): void } | null, id: ThemeId): void {
  try {
    storage?.setItem(THEME_KEY, id);
  } catch {
    // Private mode or a full quota: the choice lasts for this visit only.
  }
}
