import { describe, expect, test } from "vitest";
import type { Chart, Cue, CueKindDef } from "../src/index.ts";
import { CueKindRegistry, compileChart, compileChartOrThrow, createChart } from "../src/index.ts";

const recording = { name: "demo.wav", sha256: "abc", byteLength: 1, duration: 30 };

function chartWith(...cues: Cue[]): Chart {
  return createChart(recording, { cues });
}

function cue(id: string, kind: string, extra: Partial<Cue> = {}): Cue {
  return { id, kind, at: { type: "time", time: 5 }, ...extra };
}

function fadeRegistry(): CueKindRegistry {
  return new CueKindRegistry().register("fade", {
    fields: [
      { key: "to", type: "number", min: 0, max: 1, required: true },
      { key: "curve", type: "enum", options: ["linear", "ease"] },
    ],
    defaults: { curve: "linear" },
    requiresLength: true,
  });
}

function invalidDataOf(chart: Chart, kinds: CueKindRegistry) {
  return compileChart(chart, { kinds }).issues.filter((i) => i.severity === "error" && i.code === "invalid-data");
}

describe("defaults", () => {
  test("compiled data is defaults merged under cue data", () => {
    const kinds = new CueKindRegistry().register("k", { defaults: { a: 1, b: "x", c: true } });
    const c = compileChartOrThrow(chartWith(cue("c", "k", { data: { b: "y", d: 4 } })), { kinds });
    expect(c.byId.get("c")!.data).toEqual({ a: 1, b: "y", c: true, d: 4 });
  });

  test("a cue with no data gets the defaults", () => {
    const kinds = new CueKindRegistry().register("k", { defaults: { a: 1 } });
    const c = compileChartOrThrow(chartWith(cue("c", "k")), { kinds });
    expect(c.byId.get("c")!.data).toEqual({ a: 1 });
  });

  test("a registered kind without defaults keeps its data as given", () => {
    const kinds = new CueKindRegistry().register("k", {});
    const c = compileChartOrThrow(chartWith(cue("c", "k", { data: { a: 1 } })), { kinds });
    expect(c.byId.get("c")!.data).toEqual({ a: 1 });
  });

  test("the same cue compiled without a registry does not get defaults", () => {
    const chart = chartWith(cue("c", "k", { data: { a: 1 } }));
    const kinds = new CueKindRegistry().register("k", { defaults: { z: 9 } });
    expect(compileChartOrThrow(chart).byId.get("c")!.data).toEqual({ a: 1 });
    expect(compileChartOrThrow(chart, { kinds }).byId.get("c")!.data).toEqual({ a: 1, z: 9 });
  });

  test("compiling does not write defaults back into the chart's cue data", () => {
    const chart = chartWith(cue("c", "k", { data: { a: 1 } }));
    const kinds = new CueKindRegistry().register("k", { defaults: { z: 9 } });
    compileChartOrThrow(chart, { kinds });
    expect(chart.cues[0]!.data).toEqual({ a: 1 });
  });
});

describe("validate hook", () => {
  test("each returned message becomes an invalid-data error with the cueId", () => {
    const kinds = new CueKindRegistry().register("k", { validate: () => ["first problem", "second problem"] });
    const issues = invalidDataOf(chartWith(cue("c", "k")), kinds);
    expect(issues).toHaveLength(2);
    expect(issues.map((i) => i.message).join("\n")).toContain("first problem");
    expect(issues.map((i) => i.message).join("\n")).toContain("second problem");
    expect(issues.every((i) => i.cueId === "c")).toBe(true);
  });

  test("an empty result means no problem", () => {
    const kinds = new CueKindRegistry().register("k", { validate: () => [] });
    const c = compileChart(chartWith(cue("c", "k")), { kinds });
    expect(c.ok).toBe(true);
    expect(c.issues).toEqual([]);
  });

  test("it receives the data with defaults filled in, and the cue", () => {
    let seenData: unknown;
    let seenCue: unknown;
    const kinds = new CueKindRegistry().register("k", {
      defaults: { a: 1 },
      validate: (data, q) => {
        seenData = data;
        seenCue = q;
        return [];
      },
    });
    compileChart(chartWith(cue("c", "k", { data: { b: 2 } })), { kinds });
    expect(seenData).toEqual({ a: 1, b: 2 });
    expect((seenCue as Cue).id).toBe("c");
    expect((seenCue as Cue).kind).toBe("k");
  });

  test("a validate problem excludes the cue and fails the chart", () => {
    const kinds = new CueKindRegistry().register("k", { validate: (_d, q) => (q.id === "bad" ? ["nope"] : []) });
    const c = compileChart(chartWith(cue("good", "k"), cue("bad", "k")), { kinds });
    expect(c.ok).toBe(false);
    expect(c.cues.map((q) => q.id)).toEqual(["good"]);
  });

  test("an exception becomes one invalid-data error and never escapes", () => {
    const kinds = new CueKindRegistry().register("k", {
      validate: () => {
        throw new Error("boom");
      },
    });
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chartWith(cue("c", "k"), cue("other", "k")), { kinds });
    }).not.toThrow();
    const issues = result.issues.filter((i) => i.code === "invalid-data" && i.severity === "error");
    expect(issues.filter((i) => i.cueId === "c")).toHaveLength(1);
    expect(issues.filter((i) => i.cueId === "other")).toHaveLength(1);
    expect(result.ok).toBe(false);
    expect(result.cues).toEqual([]);
  });

  test("a thrown non-Error value is also contained", () => {
    const kinds = new CueKindRegistry().register("k", {
      validate: () => {
        throw "plain string";
      },
    });
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chartWith(cue("c", "k")), { kinds });
    }).not.toThrow();
    expect(result.issues.filter((i) => i.code === "invalid-data")).toHaveLength(1);
  });
});

describe("structural flags", () => {
  test("requiresLength: a cue without a length is invalid-data, with one is fine", () => {
    const kinds = new CueKindRegistry().register("k", { requiresLength: true });
    const bad = compileChart(chartWith(cue("c", "k")), { kinds });
    expect(bad.issues.filter((i) => i.code === "invalid-data" && i.severity === "error" && i.cueId === "c")).toHaveLength(1);
    expect(bad.cues).toEqual([]);
    const good = compileChart(chartWith(cue("c", "k", { length: { seconds: 1 } })), { kinds });
    expect(good.ok).toBe(true);
    expect(good.cues.map((q) => q.id)).toEqual(["c"]);
  });

  test("instant: a cue with a length is invalid-data, without one is fine", () => {
    const kinds = new CueKindRegistry().register("k", { instant: true });
    const bad = compileChart(chartWith(cue("c", "k", { length: { seconds: 1 } })), { kinds });
    expect(bad.issues.filter((i) => i.code === "invalid-data" && i.severity === "error" && i.cueId === "c")).toHaveLength(1);
    expect(bad.cues).toEqual([]);
    const good = compileChart(chartWith(cue("c", "k")), { kinds });
    expect(good.ok).toBe(true);
    expect(good.cues.map((q) => q.id)).toEqual(["c"]);
  });

  test("instant is also violated by a beat or until length", () => {
    const kinds = new CueKindRegistry().register("k", { instant: true });
    const beats = [{ id: "b0", kind: "beat" as const, time: 1, strength: 1, origin: "detected" as const }, { id: "b1", kind: "beat" as const, time: 2, strength: 1, origin: "detected" as const }];
    const byUntil = createChart(recording, { beats, cues: [cue("c", "k", { length: { until: { type: "time", time: 9 } } })] });
    expect(invalidDataOf(byUntil, kinds)).toHaveLength(1);
  });

  test("judged: true requires a judged cue", () => {
    const kinds = new CueKindRegistry().register("k", { judged: true });
    expect(invalidDataOf(chartWith(cue("c", "k", { judged: false })), kinds)).toHaveLength(1);
    const ok = compileChart(chartWith(cue("c", "k", { judged: true })), { kinds });
    expect(ok.ok).toBe(true);
    expect(ok.cues.map((q) => q.id)).toEqual(["c"]);
  });

  test("judged: false forbids a judged cue", () => {
    const kinds = new CueKindRegistry().register("k", { judged: false });
    const bad = compileChart(chartWith(cue("c", "k", { judged: true })), { kinds });
    expect(bad.issues.filter((i) => i.code === "invalid-data" && i.cueId === "c")).toHaveLength(1);
    expect(bad.cues).toEqual([]);
    expect(compileChart(chartWith(cue("c", "k", { judged: false })), { kinds }).ok).toBe(true);
  });

  test("a kind without flags places no constraint on length or judged", () => {
    const kinds = new CueKindRegistry().register("k", {});
    const c = compileChart(
      chartWith(
        cue("a", "k"),
        cue("b", "k", { length: { seconds: 1 } }),
        cue("c", "k", { judged: true }),
        cue("d", "k", { judged: false }),
      ),
      { kinds },
    );
    expect(c.ok).toBe(true);
    expect(c.cues).toHaveLength(4);
  });

  test("flags stack with field errors, one issue per problem", () => {
    const kinds = new CueKindRegistry().register("k", {
      fields: [{ key: "n", type: "number", required: true }],
      requiresLength: true,
      judged: true,
    });
    const issues = invalidDataOf(chartWith(cue("c", "k", { judged: false })), kinds);
    expect(issues).toHaveLength(3);
    expect(issues.every((i) => i.cueId === "c")).toBe(true);
  });
});

describe("existing behaviour is preserved with a registry", () => {
  test("a valid chart gives the same compiled cues with and without a registry when kinds have no defaults", () => {
    const kinds = new CueKindRegistry().register("k", {});
    const chart = chartWith(
      cue("a", "k", { at: { type: "time", time: 3 } }),
      cue("b", "k", { at: { type: "time", time: 1 }, length: { seconds: 2 } }),
    );
    expect(compileChart(chart, { kinds }).cues).toEqual(compileChart(chart).cues);
  });

  test("other chart errors still surface alongside kind checks", () => {
    const kinds = new CueKindRegistry().register("k", {});
    const c = compileChart(chartWith(cue("a", "k"), cue("a", "k")), { kinds });
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.code === "duplicate-id")).toBe(true);
  });
});

describe("odd kind definitions never make compileChart throw", () => {
  const cue: Cue = { id: "c", kind: "odd", at: { type: "time", time: 1 } };
  const cases: [string, () => CueKindDef][] = [
    ["a throwing fields getter", () => ({ get fields(): never { throw new Error("boom"); } }) as unknown as CueKindDef],
    ["fields that is not an array", () => ({ fields: 5 }) as unknown as CueKindDef],
    ["an enum field without options and a value", () => ({ fields: [{ key: "k", type: "enum" }], defaults: { k: "x" } }) as unknown as CueKindDef],
    ["a throwing defaults getter", () => ({ get defaults(): never { throw new Error("boom"); } }) as unknown as CueKindDef],
    ["validate throwing an error whose message getter throws", () => ({ validate: () => { throw { get message(): never { throw new Error("x"); } }; } }) as unknown as CueKindDef],
  ];
  test.each(cases)("%s gives one invalid-data error and excludes the cue", (_name, def) => {
    const kinds = new CueKindRegistry().register("odd", def());
    let result!: ReturnType<typeof compileChart>;
    expect(() => (result = compileChart(chartWith(cue), { kinds }))).not.toThrow();
    expect(result.issues.filter((i) => i.code === "invalid-data" && i.cueId === "c").length).toBeGreaterThanOrEqual(1);
    expect(result.byId.has("c")).toBe(false);
  });
});
