// A song's jacket: a flat highway running into the moon, painted in the song's theme.
// Built only from theme hex constants and a code-chosen uid, never from user text.
import type { Theme } from "./themes.ts";

export function jacketSvg(theme: Theme, uid: string): string {
  const { ground, sky, lane, divider, pink, cyan, gold, bone } = theme.colors;
  const id = (name: string) => `jk-${name}-${uid}`;
  // The sky's lit band sits between sky and divider (for Night #1c1947, within a step of the original #1c1748).
  const mix = (a: string, b: string, t: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
  const band = mix(sky, divider, 0.4);
  const stars = [[12, 10, 1, 0.6], [24, 22, 0.8, 0.4], [80, 14, 1, 0.55], [88, 30, 0.8, 0.35], [8, 34, 0.8, 0.3], [70, 6, 0.8, 0.45]]
    .map(([x, y, s, o]) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" opacity="${o}"/>`).join("");
  const dividers = [[42.86, 17.14], [45.71, 30.29], [48.57, 43.43], [51.43, 56.57], [54.29, 69.71], [57.14, 82.86]]
    .map(([a, b]) => `<line x1="${a}" y1="42" x2="${b}" y2="100"/>`).join("");
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>`
    + `<linearGradient id="${id("sky")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ground}"/><stop offset="0.42" stop-color="${band}"/><stop offset="0.75" stop-color="${ground}"/></linearGradient>`
    + `<linearGradient id="${id("glow")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pink}" stop-opacity="0"/><stop offset="1" stop-color="${pink}" stop-opacity="0.45"/></linearGradient>`
    + `<linearGradient id="${id("beam")}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${cyan}" stop-opacity="0.55"/><stop offset="1" stop-color="${cyan}" stop-opacity="0.12"/></linearGradient>`
    + `</defs><rect width="100" height="100" fill="url(#${id("sky")})"/>`
    + `<g fill="${bone}">${stars}</g>`
    + `<circle cx="50" cy="33" r="21" fill="${bone}" opacity="0.1"/><circle cx="50" cy="33" r="16" fill="${bone}" opacity="0.24"/>`
    + `<polygon points="40,42 60,42 96,100 4,100" fill="${lane}"/>`
    + `<polygon points="48.57,42 51.43,42 56.57,100 43.43,100" fill="${gold}" opacity="0.08"/>`
    + `<g stroke="${divider}" stroke-width="0.5">${dividers}</g>`
    + `<polygon points="40,42 60,42 60,50 40,50" fill="${ground}" opacity="0.7"/>`
    + `<polygon points="44.7,48 47.4,48 43.3,84 36.1,84" fill="url(#${id("beam")})"/>`
    + `<rect x="35.6" y="82.6" width="8.2" height="2.6" rx="1" fill="${cyan}"/>`
    + `<rect x="37" y="54.8" width="4.8" height="2.2" rx="0.8" fill="${cyan}"/><rect x="37.8" y="55.4" width="3.2" height="1" rx="0.5" fill="${bone}"/>`
    + `<rect x="46.8" y="64.8" width="6.4" height="2.6" rx="1" fill="${gold}"/><rect x="47.8" y="65.6" width="4.4" height="1" rx="0.5" fill="${bone}"/>`
    + `<rect x="64" y="74.6" width="7.4" height="2.8" rx="1" fill="${cyan}"/><rect x="65.2" y="75.5" width="5" height="1" rx="0.5" fill="${bone}"/>`
    + `<g stroke="${pink}" stroke-width="1.6"><line x1="40" y1="42" x2="4" y2="100"/><line x1="60" y1="42" x2="96" y2="100"/></g>`
    + `<rect x="13.9" y="76" width="72.2" height="8" fill="url(#${id("glow")})"/>`
    + `<rect x="13.9" y="83.2" width="72.2" height="1.6" fill="${pink}"/></svg>`;
}
