import { afterEach, describe, expect, it } from "vitest";
import { CUSTOM_THEMES, PALETTE, THEMES, applyTheme, cssVars, isThemeId, paletteVersion, type ThemeColors, type ThemeId } from "../src/themes.ts";

const KEYS = ["ground", "sky", "lane", "laneAlt", "divider", "panel", "pink", "pinkHover", "cyan", "noteCore", "gold", "bone", "mute", "bad", "miss", "ink", "keycap"] as const;
const IDS: ThemeId[] = ["night", "ember", "aurora", "frost"];
const NIGHT: ThemeColors = {
  ground: "#07061a", sky: "#120f33", lane: "#100e2c", laneAlt: "#141238", divider: "#2b2766", panel: "#0c0a24",
  pink: "#ff4fa3", pinkHover: "#ff6db4", cyan: "#4fe3ff", noteCore: "#c8f6ff", gold: "#ffd84f", bone: "#f6f4ff",
  mute: "#9b97cc", bad: "#8a86c4", miss: "#ff5b6e", ink: "#2a0018", keycap: "#1d1a4a",
};

afterEach(() => applyTheme(THEMES.night));

describe("themes", () => {
  it("defines night, ember, aurora and frost, each with its own id and display name", () => {
    expect(Object.keys(THEMES).sort()).toEqual([...IDS].sort());
    for (const id of IDS) expect(THEMES[id].id).toBe(id);
    expect(IDS.map((id) => THEMES[id].name)).toEqual(["Night", "Ember", "Aurora", "Frost"]);
  });

  it("gives every theme exactly the 17 color keys, each a lowercase #rrggbb string", () => {
    for (const id of IDS) {
      expect(Object.keys(THEMES[id].colors).sort()).toEqual([...KEYS].sort());
      for (const key of KEYS) expect(THEMES[id].colors[key]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("keeps Night as today's palette, unchanged", () => {
    expect(THEMES.night.colors).toEqual(NIGHT);
  });

  it("makes every other theme differ from Night in ground, pink, cyan and gold", () => {
    for (const id of IDS.filter((x) => x !== "night"))
      for (const key of ["ground", "pink", "cyan", "gold"] as const) expect(THEMES[id].colors[key], `${id}.${key}`).not.toBe(NIGHT[key]);
  });

  it("uses three distinct colors for pink, cyan and gold within each theme", () => {
    for (const id of IDS) {
      const { pink, cyan, gold } = THEMES[id].colors;
      expect(new Set([pink, cyan, gold]).size).toBe(3);
    }
  });

  it("gives no two themes the same pink accent", () => {
    expect(new Set(IDS.map((id) => THEMES[id].colors.pink)).size).toBe(IDS.length);
  });

  it("offers exactly the four themes for an uploaded song, in order", () => {
    expect([...CUSTOM_THEMES]).toEqual(["night", "ember", "aurora", "frost"]);
  });
});

describe("isThemeId", () => {
  it("accepts the four ids", () => {
    for (const id of IDS) expect(isThemeId(id)).toBe(true);
  });

  it("rejects anything else", () => {
    for (const x of ["", "NIGHT", null, 3, "sunset", undefined, {}]) expect(isThemeId(x)).toBe(false);
  });
});

describe("cssVars", () => {
  it("returns one custom property per color key, named -- plus the kebab-case key", () => {
    const vars = cssVars(THEMES.ember);
    expect(Object.keys(vars)).toHaveLength(17);
    expect(vars["--ground"]).toBe(THEMES.ember.colors.ground);
    expect(vars["--lane-alt"]).toBe(THEMES.ember.colors.laneAlt);
    expect(vars["--pink-hover"]).toBe(THEMES.ember.colors.pinkHover);
    expect(vars["--note-core"]).toBe(THEMES.ember.colors.noteCore);
    expect(Object.keys(vars).sort()).toEqual(
      ["--ground", "--sky", "--lane", "--lane-alt", "--divider", "--panel", "--pink", "--pink-hover", "--cyan", "--note-core", "--gold", "--bone", "--mute", "--bad", "--miss", "--ink", "--keycap"].sort(),
    );
  });
});

describe("PALETTE and applyTheme", () => {
  it("starts equal to Night's colors", () => {
    expect(PALETTE).toEqual(NIGHT);
  });

  it("copies the theme into the same PALETTE object instead of replacing it", () => {
    const before = PALETTE;
    applyTheme(THEMES.aurora);
    expect(PALETTE).toBe(before);
    expect(PALETTE).toEqual(THEMES.aurora.colors);
    expect(PALETTE.pink).toBe(THEMES.aurora.colors.pink);
  });

  it("changes paletteVersion on every call, even when re-applying the same theme", () => {
    const v0 = paletteVersion();
    applyTheme(THEMES.frost);
    const v1 = paletteVersion();
    applyTheme(THEMES.frost);
    const v2 = paletteVersion();
    expect(v1).toBeGreaterThan(v0);
    expect(v2).toBeGreaterThan(v1);
  });

  it("sets every CSS variable on the root when one is given", () => {
    const calls: [string, string][] = [];
    applyTheme(THEMES.ember, { style: { setProperty: (n, v) => void calls.push([n, v]) } });
    expect(Object.fromEntries(calls)).toEqual(cssVars(THEMES.ember));
    expect(calls).toHaveLength(17);
  });

  it("works without a root", () => {
    expect(() => applyTheme(THEMES.ember)).not.toThrow();
    expect(PALETTE.pink).toBe(THEMES.ember.colors.pink);
  });
});
