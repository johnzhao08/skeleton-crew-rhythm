import { describe, expect, it } from "vitest";
import { jacketSvg } from "../src/jacket.ts";
import { THEMES } from "../src/themes.ts";

const ids = (svg: string) => [...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);

describe("jacketSvg", () => {
  const svg = jacketSvg(THEMES.night, "a1");

  it("is an SVG string with a 100 by 100 viewBox", () => {
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('viewBox="0 0 100 100"');
  });

  it("defines the sky gradient with the uid as suffix", () => {
    expect(svg).toContain('id="jk-sky-a1"');
  });

  it("has every id suffixed with the uid", () => {
    for (const id of ids(svg)) expect(id.endsWith("-a1")).toBe(true);
  });

  it("points every url(#...) reference at an id defined in the same string", () => {
    const refs = [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(0);
    const defined = new Set(ids(svg));
    for (const ref of refs) expect(defined.has(ref), ref).toBe(true);
  });

  it("paints with the theme's ground, pink, cyan and gold", () => {
    for (const id of ["night", "ember", "aurora", "frost"] as const) {
      const out = jacketSvg(THEMES[id], "x");
      const { ground, pink, cyan, gold } = THEMES[id].colors;
      for (const hex of [ground, pink, cyan, gold]) expect(out, `${id} ${hex}`).toContain(hex);
    }
  });

  it("shares no id between jackets with different uids", () => {
    const a = new Set(ids(jacketSvg(THEMES.night, "one")));
    const b = ids(jacketSvg(THEMES.night, "two"));
    expect(a.size).toBeGreaterThan(0);
    expect(b.some((id) => a.has(id))).toBe(false);
  });

  it("looks different for Night and Ember", () => {
    expect(jacketSvg(THEMES.night, "u")).not.toBe(jacketSvg(THEMES.ember, "u"));
  });
});
