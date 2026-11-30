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

describe("CueKindRegistry", () => {
  test("starts empty", () => {
    const r = new CueKindRegistry();
    expect(r.kinds()).toEqual([]);
    expect(r.has("slam")).toBe(false);
    expect(r.get("slam")).toBeUndefined();
  });

  test("register returns the registry so calls chain", () => {
    const r = new CueKindRegistry();
    expect(r.register("slam", {})).toBe(r);
  });

  test("get returns the definition that was registered, has reports it", () => {
    const def: CueKindDef = { label: "Slam", judged: true };
    const r = new CueKindRegistry().register("slam", def);
    expect(r.has("slam")).toBe(true);
    expect(r.has("fade")).toBe(false);
    expect(r.get("slam")).toMatchObject({ label: "Slam", judged: true });
    expect(r.get("fade")).toBeUndefined();
  });

  test("kinds lists names in registration order", () => {
    const r = new CueKindRegistry().register("slam", {}).register("fade", {}).register("flash", {}).register("caption", {});
    expect(r.kinds()).toEqual(["slam", "fade", "flash", "caption"]);
  });

  test("registering the same kind twice throws and keeps the first definition", () => {
    const r = new CueKindRegistry().register("slam", { label: "first" });
    expect(() => r.register("slam", { label: "second" })).toThrow(Error);
    expect(r.get("slam")?.label).toBe("first");
    expect(r.kinds()).toEqual(["slam"]);
  });

  test("an empty kind name throws", () => {
    const r = new CueKindRegistry();
    expect(() => r.register("", {})).toThrow(Error);
    expect(r.kinds()).toEqual([]);
  });
});

describe("compileChart without a registry", () => {
  test("cues compile with their data untouched and no kind issues", () => {
    const chart = chartWith(cue("a", "mystery", { data: { x: 1 } }), cue("b", "other"));
    const c = compileChart(chart);
    expect(c.ok).toBe(true);
    expect(c.issues).toEqual([]);
    expect(c.byId.get("a")!.data).toEqual({ x: 1 });
    expect(c.byId.get("b")!.data).toEqual({});
  });

  test("options without kinds behave like no options", () => {
    const chart = chartWith(cue("a", "mystery", { data: { x: 1 } }));
    const plain = compileChart(chart);
    const withOptions = compileChart(chart, {});
    expect(withOptions.issues).toEqual(plain.issues);
    expect(withOptions.cues).toEqual(plain.cues);
  });
});

describe("unknown kinds", () => {
  test("warn with unknown-kind and still compile", () => {
    const c = compileChart(chartWith(cue("a", "mystery", { data: { x: 1 } })), { kinds: fadeRegistry() });
    const w = c.issues.filter((i) => i.code === "unknown-kind");
    expect(w).toHaveLength(1);
    expect(w[0]!.severity).toBe("warning");
    expect(w[0]!.cueId).toBe("a");
    expect(c.ok).toBe(true);
    expect(c.byId.has("a")).toBe(true);
    expect(c.cues.map((q) => q.id)).toEqual(["a"]);
  });

  test("unknown kind data is left unchanged", () => {
    const c = compileChart(chartWith(cue("a", "mystery", { data: { x: 1 } }), cue("b", "mystery")), { kinds: fadeRegistry() });
    expect(c.byId.get("a")!.data).toEqual({ x: 1 });
    expect(c.byId.get("b")!.data).toEqual({});
  });

  test("each unknown cue gets its own warning", () => {
    const c = compileChart(chartWith(cue("a", "m1"), cue("b", "m2")), { kinds: fadeRegistry() });
    const ids = c.issues.filter((i) => i.code === "unknown-kind").map((i) => i.cueId).sort();
    expect(ids).toEqual(["a", "b"]);
  });

  test("registered kinds produce no unknown-kind issue", () => {
    const c = compileChart(chartWith(cue("a", "fade", { data: { to: 0.5 }, length: { seconds: 1 } })), { kinds: fadeRegistry() });
    expect(c.issues.some((i) => i.code === "unknown-kind")).toBe(false);
  });

  test("strictKinds makes it an error, fails the chart and drops the cue", () => {
    const chart = chartWith(cue("a", "mystery"), cue("ok", "fade", { data: { to: 1 }, length: { seconds: 1 } }));
    const c = compileChart(chart, { kinds: fadeRegistry(), strictKinds: true });
    const e = c.issues.filter((i) => i.code === "unknown-kind");
    expect(e).toHaveLength(1);
    expect(e[0]!.severity).toBe("error");
    expect(e[0]!.cueId).toBe("a");
    expect(c.ok).toBe(false);
    expect(c.byId.has("a")).toBe(false);
    expect(c.cues.map((q) => q.id)).toEqual(["ok"]);
  });

  test("strictKinds false keeps the warning behaviour", () => {
    const c = compileChart(chartWith(cue("a", "mystery")), { kinds: fadeRegistry(), strictKinds: false });
    expect(c.ok).toBe(true);
    expect(c.issues.find((i) => i.code === "unknown-kind")!.severity).toBe("warning");
    expect(c.byId.has("a")).toBe(true);
  });
});

describe("the fade example", () => {
  test("data { to: 0.5 } with a length compiles with defaults filled in", () => {
    const c = compileChartOrThrow(chartWith(cue("f", "fade", { data: { to: 0.5 }, length: { seconds: 2 } })), { kinds: fadeRegistry() });
    expect(c.ok).toBe(true);
    expect(c.byId.get("f")!.data).toEqual({ curve: "linear", to: 0.5 });
  });

  test("data { to: 2 } is invalid-data naming `to`", () => {
    const issues = invalidDataOf(chartWith(cue("f", "fade", { data: { to: 2 }, length: { seconds: 2 } })), fadeRegistry());
    expect(issues).toHaveLength(1);
    expect(issues[0]!.cueId).toBe("f");
    expect(issues[0]!.message).toContain("to");
  });

  test("data {} is invalid-data because `to` is required", () => {
    const issues = invalidDataOf(chartWith(cue("f", "fade", { data: {}, length: { seconds: 2 } })), fadeRegistry());
    expect(issues).toHaveLength(1);
    expect(issues[0]!.cueId).toBe("f");
    expect(issues[0]!.message).toContain("to");
  });

  test("data { to: 0.5, curve: 'bounce' } is invalid-data naming `curve`", () => {
    const issues = invalidDataOf(chartWith(cue("f", "fade", { data: { to: 0.5, curve: "bounce" }, length: { seconds: 2 } })), fadeRegistry());
    expect(issues).toHaveLength(1);
    expect(issues[0]!.cueId).toBe("f");
    expect(issues[0]!.message).toContain("curve");
  });

  test("a fade with no length is invalid-data", () => {
    const issues = invalidDataOf(chartWith(cue("f", "fade", { data: { to: 0.5 } })), fadeRegistry());
    expect(issues).toHaveLength(1);
    expect(issues[0]!.cueId).toBe("f");
  });

  test("each invalid variant fails the chart and is excluded from compiled cues", () => {
    const variants: Cue[] = [
      cue("range", "fade", { data: { to: 2 }, length: { seconds: 2 } }),
      cue("required", "fade", { data: {}, length: { seconds: 2 } }),
      cue("enum", "fade", { data: { to: 0.5, curve: "bounce" }, length: { seconds: 2 } }),
      cue("nolength", "fade", { data: { to: 0.5 } }),
    ];
    for (const v of variants) {
      const c = compileChart(chartWith(v), { kinds: fadeRegistry() });
      expect(c.ok, v.id).toBe(false);
      expect(c.cues, v.id).toEqual([]);
      expect(c.byId.has(v.id), v.id).toBe(false);
    }
  });

  test("compileChartOrThrow takes the same options and throws on invalid-data", () => {
    const chart = chartWith(cue("f", "fade", { data: { to: 2 }, length: { seconds: 2 } }));
    const kinds = fadeRegistry();
    expect(() => compileChartOrThrow(chart, { kinds })).toThrow(/invalid/);
    expect(() => compileChartOrThrow(chart)).not.toThrow();
  });

  test("compileChartOrThrow throws on an unknown kind only when strictKinds is set", () => {
    const chart = chartWith(cue("a", "mystery"));
    const kinds = fadeRegistry();
    expect(() => compileChartOrThrow(chart, { kinds })).not.toThrow();
    expect(() => compileChartOrThrow(chart, { kinds, strictKinds: true })).toThrow(/invalid/);
  });
});

describe("field checks", () => {
  function one(field: Parameters<CueKindRegistry["register"]>[1]["fields"], data: Record<string, unknown> | undefined, defaults?: Record<string, unknown>) {
    const kinds = new CueKindRegistry().register("k", { fields: field, defaults });
    return invalidDataOf(chartWith(cue("c", "k", { data })), kinds);
  }

  test("a missing optional field is fine", () => {
    expect(one([{ key: "n", type: "number" }], {})).toEqual([]);
    expect(one([{ key: "n", type: "number" }], undefined)).toEqual([]);
  });

  test("a required field that is missing is an error naming the key", () => {
    const issues = one([{ key: "speed", type: "number", required: true }], {});
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("speed");
    expect(issues[0]!.cueId).toBe("c");
  });

  test("a required field with no cue data at all is an error", () => {
    expect(one([{ key: "speed", type: "number", required: true }], undefined)).toHaveLength(1);
  });

  test("a required field supplied by defaults is satisfied", () => {
    expect(one([{ key: "speed", type: "number", required: true }], {}, { speed: 3 })).toEqual([]);
  });

  test("cue data overrides defaults before checking", () => {
    const kinds = new CueKindRegistry().register("k", { fields: [{ key: "n", type: "number", max: 5 }], defaults: { n: 99 } });
    expect(invalidDataOf(chartWith(cue("c", "k", { data: { n: 1 } })), kinds)).toEqual([]);
    expect(invalidDataOf(chartWith(cue("c", "k")), kinds)).toHaveLength(1);
  });

  test("number type accepts finite numbers and rejects strings, NaN and Infinity", () => {
    const f = [{ key: "n", type: "number" as const }];
    expect(one(f, { n: 1.5 })).toEqual([]);
    expect(one(f, { n: -3 })).toEqual([]);
    expect(one(f, { n: "1" })).toHaveLength(1);
    expect(one(f, { n: Number.NaN })).toHaveLength(1);
    expect(one(f, { n: Number.POSITIVE_INFINITY })).toHaveLength(1);
    expect(one(f, { n: true })).toHaveLength(1);
    expect(one(f, { n: "1" })[0]!.message).toContain("n");
  });

  test("string type accepts strings and rejects other values", () => {
    const f = [{ key: "text", type: "string" as const }];
    expect(one(f, { text: "hi" })).toEqual([]);
    expect(one(f, { text: "" })).toEqual([]);
    expect(one(f, { text: 5 })).toHaveLength(1);
    expect(one(f, { text: null })).toHaveLength(1);
    expect(one(f, { text: 5 })[0]!.message).toContain("text");
  });

  test("boolean type accepts booleans and rejects other values", () => {
    const f = [{ key: "on", type: "boolean" as const }];
    expect(one(f, { on: true })).toEqual([]);
    expect(one(f, { on: false })).toEqual([]);
    expect(one(f, { on: "true" })).toHaveLength(1);
    expect(one(f, { on: 1 })).toHaveLength(1);
    expect(one(f, { on: 1 })[0]!.message).toContain("on");
  });

  test("enum type accepts only listed options", () => {
    const f = [{ key: "mode", type: "enum" as const, options: ["a", "b"] as const }];
    expect(one(f, { mode: "a" })).toEqual([]);
    expect(one(f, { mode: "b" })).toEqual([]);
    expect(one(f, { mode: "c" })).toHaveLength(1);
    expect(one(f, { mode: 1 })).toHaveLength(1);
    expect(one(f, { mode: "c" })[0]!.message).toContain("mode");
  });

  test("min and max are inclusive bounds", () => {
    const f = [{ key: "n", type: "number" as const, min: 0, max: 1 }];
    expect(one(f, { n: 0 })).toEqual([]);
    expect(one(f, { n: 1 })).toEqual([]);
    expect(one(f, { n: -0.001 })).toHaveLength(1);
    expect(one(f, { n: 1.001 })).toHaveLength(1);
  });

  test("min alone and max alone each bound one side", () => {
    expect(one([{ key: "n", type: "number", min: 10 }], { n: 9 })).toHaveLength(1);
    expect(one([{ key: "n", type: "number", min: 10 }], { n: 1e9 })).toEqual([]);
    expect(one([{ key: "n", type: "number", max: 10 }], { n: 11 })).toHaveLength(1);
    expect(one([{ key: "n", type: "number", max: 10 }], { n: -1e9 })).toEqual([]);
  });

  test("keys that are not listed as fields are allowed", () => {
    expect(one([{ key: "n", type: "number" }], { n: 1, extra: "anything", nested: { a: 1 } })).toEqual([]);
  });

  test("a kind with no fields accepts any data", () => {
    const kinds = new CueKindRegistry().register("k", {});
    const c = compileChart(chartWith(cue("c", "k", { data: { whatever: [1, 2] } })), { kinds });
    expect(c.ok).toBe(true);
    expect(c.issues).toEqual([]);
  });

  test("every problem is its own invalid-data issue naming its field", () => {
    const issues = one(
      [
        { key: "a", type: "number", required: true },
        { key: "b", type: "string" },
        { key: "c", type: "boolean" },
      ],
      { b: 1, c: "no" },
    );
    expect(issues).toHaveLength(3);
    for (const key of ["a", "b", "c"]) {
      expect(issues.some((i) => i.message.includes(key)), key).toBe(true);
    }
    expect(issues.every((i) => i.cueId === "c")).toBe(true);
  });

  test("a bad cue is excluded while good cues around it still compile", () => {
    const kinds = new CueKindRegistry().register("k", { fields: [{ key: "n", type: "number", required: true }] });
    const c = compileChart(
      chartWith(
        cue("good1", "k", { data: { n: 1 }, at: { type: "time", time: 1 } }),
        cue("bad", "k", { data: { n: "x" }, at: { type: "time", time: 2 } }),
        cue("good2", "k", { data: { n: 2 }, at: { type: "time", time: 3 } }),
      ),
      { kinds },
    );
    expect(c.ok).toBe(false);
    expect(c.cues.map((q) => q.id)).toEqual(["good1", "good2"]);
  });
});

