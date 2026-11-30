import { describe, expect, test } from "vitest";
import {
  BarMap,
  BeatGrid,
  compileChart,
  compileChartOrThrow,
  createChart,
  parseChart,
  serializeChart,
  type Chart,
  type Marker,
  reanchor,
} from "../src/index.ts";

const recording = { name: "demo.wav", sha256: "abc", byteLength: 1, duration: 30 };

// Beats every 0.5 s from 0: b-0 ... b-40 (20 s).
const even = new BeatGrid(Array.from({ length: 41 }, (_, i) => i * 0.5));
const evenBeats: Marker[] = even.times.map((time, i) => ({ id: `b-${i}`, kind: "beat", time, strength: 1, origin: "detected" }));
const onsets: Marker[] = [{ id: "o-snare", kind: "onset", time: 7.25, strength: 0.9, band: "mid", origin: "detected" }];

// 4/4 from b-2 (1.0 s), 3/4 from b-18 (9.0 s).
const spec = [
  { markerId: "b-2", beatsPerBar: 4 },
  { markerId: "b-18", beatsPerBar: 3 },
];

function meterChart(meter: unknown, extra: Partial<Chart> = {}): Chart {
  return createChart(recording, { beats: evenBeats, onsets, meter: meter as Chart["meter"], ...extra });
}

function errorsOf(chart: Chart) {
  return compileChart(chart).issues.filter((i) => i.severity === "error");
}

describe("BarMap", () => {
  // Built lazily so a missing BarMap fails each test, not the whole file.
  const specMarks = [
    { beat: 2, beatsPerBar: 4 },
    { beat: 18, beatsPerBar: 3 },
  ];
  let cached: BarMap | undefined;
  const lazy = () => (cached ??= new BarMap(even, specMarks));

  test("the spec's examples", () => {
    const bars = lazy();
    expect(bars.position(1.0)).toMatchObject({ bar: 1, beat: 1, beatsPerBar: 4 });
    const p = bars.position(1.25);
    expect(p.bar).toBe(1);
    expect(p.beat).toBeCloseTo(1.5, 9);
    expect(bars.timeAt(2)).toBeCloseTo(3.0, 9);
    expect(bars.position(9.0)).toMatchObject({ bar: 5, beat: 1, beatsPerBar: 3 });
    expect(bars.timeAt(6, 2)).toBeCloseTo(11.0, 9);
    expect(bars.position(0.0)).toMatchObject({ bar: 0, beat: 3, beatsPerBar: 4 });
    expect(bars.barStart(2.4)).toBeCloseTo(1.0, 9);
  });

  test("timeAt defaults to beat 1 and accepts fractional beats", () => {
    const bars = lazy();
    expect(bars.timeAt(1)).toBeCloseTo(1.0, 9);
    expect(bars.timeAt(1, 1)).toBeCloseTo(1.0, 9);
    expect(bars.timeAt(2, 2.5)).toBeCloseTo(3.75, 9);
  });

  test("bars advance every beatsPerBar beats and the last meter keeps going", () => {
    const bars = lazy();
    // Bars 1..4 are 4/4 (beats 2..17), bar 5 starts at beat 18 in 3/4.
    expect(bars.position(2.9).bar).toBe(1);
    expect(bars.position(3.0).bar).toBe(2);
    expect(bars.position(8.9).bar).toBe(4);
    expect(bars.position(8.9).beat).toBeCloseTo(4.8, 9);
    // Beat 38 is 20 beats after the 3/4 mark: bar 5 + 6 = 11, beat 3.
    expect(bars.position(19.0)).toMatchObject({ bar: 11, beat: 3, beatsPerBar: 3 });
    expect(bars.timeAt(11, 3)).toBeCloseTo(19.0, 9);
  });

  test("barStart is the start of the containing bar", () => {
    const bars = lazy();
    expect(bars.barStart(1.0)).toBeCloseTo(1.0, 9);
    expect(bars.barStart(2.99)).toBeCloseTo(1.0, 9);
    expect(bars.barStart(3.0)).toBeCloseTo(3.0, 9);
    expect(bars.barStart(10.4)).toBeCloseTo(9.0, 9); // 3/4 bar starting at 9.0
    expect(bars.barStart(9.0)).toBeCloseTo(9.0, 9);
  });

  test("timeAt inverts position across the whole map", () => {
    const bars = lazy();
    for (const t of [0.0, 0.3, 1.0, 1.7, 2.9, 3.0, 8.99, 9.0, 10.2, 12.77, 18.0, 19.9]) {
      const p = bars.position(t);
      expect(bars.timeAt(p.bar, p.beat)).toBeCloseTo(t, 9);
    }
  });

  test("bars follow tempo changes", () => {
    // 120 BPM for 4 s (beat 8 at 4 s), then 60 BPM.
    const grid = BeatGrid.fromTempo([{ startTime: 0, bpm: 120 }, { startTime: 4, bpm: 60 }], 10);
    const m = new BarMap(grid, [{ beat: 0, beatsPerBar: 4 }]);
    expect(m.timeAt(2)).toBeCloseTo(2, 9); // beat 4
    expect(m.timeAt(3)).toBeCloseTo(4, 9); // beat 8
    expect(m.timeAt(3, 3)).toBeCloseTo(6, 9); // beat 10, one second per beat now
    expect(m.timeAt(4)).toBeCloseTo(8, 9); // beat 12
    expect(m.position(4.5)).toMatchObject({ bar: 3, beatsPerBar: 4 });
    expect(m.position(4.5).beat).toBeCloseTo(1.5, 9);
    expect(m.position(5.0).beat).toBeCloseTo(2, 9);
    expect(m.barStart(5.0)).toBeCloseTo(4, 9);
    expect(m.barStart(3.9)).toBeCloseTo(2, 9);
    // A bar that straddles the tempo change: bar 1 covers beats 6..9, so it starts at 3 s and bar 2 starts at beat 10 (6 s).
    const straddle = new BarMap(grid, [{ beat: 6, beatsPerBar: 4 }]);
    expect(straddle.timeAt(1)).toBeCloseTo(3, 9);
    expect(straddle.timeAt(2)).toBeCloseTo(6, 9);
    expect(straddle.position(4.5).bar).toBe(1);
    expect(straddle.position(4.5).beat).toBeCloseTo(3.5, 9);
  });

  test("a meter change ends an incomplete previous bar, which still counts as one bar", () => {
    // 4/4 from beat 0, 3/4 from beat 6: bar 1 = beats 0..3, bar 2 = beats 4..5 (short), bar 3 starts at beat 6.
    const m = new BarMap(even, [
      { beat: 0, beatsPerBar: 4 },
      { beat: 6, beatsPerBar: 3 },
    ]);
    expect(m.position(2.0)).toMatchObject({ bar: 2, beat: 1 });
    expect(m.position(2.5)).toMatchObject({ bar: 2, beat: 2 });
    expect(m.position(2.9).bar).toBe(2);
    expect(m.position(3.0)).toMatchObject({ bar: 3, beat: 1, beatsPerBar: 3 });
    expect(m.position(4.0)).toMatchObject({ bar: 3, beat: 3 });
    expect(m.position(4.5)).toMatchObject({ bar: 4, beat: 1, beatsPerBar: 3 });
    expect(m.timeAt(2)).toBeCloseTo(2.0, 9);
    expect(m.timeAt(3)).toBeCloseTo(3.0, 9);
    expect(m.timeAt(4)).toBeCloseTo(4.5, 9);
    expect(m.barStart(2.9)).toBeCloseTo(2.0, 9);
    expect(m.barStart(3.0)).toBeCloseTo(3.0, 9);
  });

  test("a meter change after a complete bar adds no extra bar", () => {
    const m = new BarMap(even, [
      { beat: 0, beatsPerBar: 4 },
      { beat: 8, beatsPerBar: 2 },
    ]);
    expect(m.position(3.5)).toMatchObject({ bar: 2, beat: 4 });
    expect(m.position(4.0)).toMatchObject({ bar: 3, beat: 1, beatsPerBar: 2 });
    expect(m.position(5.0)).toMatchObject({ bar: 4, beat: 1 });
  });

  test("a mark that changes nothing but the count still starts a new bar", () => {
    // Same meter marked again mid-bar: the interrupted bar is short.
    const m = new BarMap(even, [
      { beat: 0, beatsPerBar: 4 },
      { beat: 2, beatsPerBar: 4 },
    ]);
    expect(m.position(1.0)).toMatchObject({ bar: 2, beat: 1 });
    expect(m.position(2.0)).toMatchObject({ bar: 2, beat: 3 });
  });

  test("times before the first mark count backwards with the first meter", () => {
    const m = new BarMap(even, [{ beat: 2, beatsPerBar: 3 }]);
    expect(m.position(1.0)).toMatchObject({ bar: 1, beat: 1, beatsPerBar: 3 });
    // Bar 0 holds beats -1, 0, 1.
    expect(m.position(0.0)).toMatchObject({ bar: 0, beat: 2, beatsPerBar: 3 });
    expect(m.position(0.5)).toMatchObject({ bar: 0, beat: 3 });
    expect(m.position(0.75).beat).toBeCloseTo(3.5, 9);
    expect(m.position(0.99).bar).toBe(0);
    expect(m.barStart(0.0)).toBeCloseTo(-0.5, 9);
    expect(m.timeAt(0)).toBeCloseTo(-0.5, 9);
    expect(m.timeAt(0, 3)).toBeCloseTo(0.5, 9);
    // The grid extrapolates before its first beat, so earlier bars exist too.
    expect(m.position(-0.5)).toMatchObject({ bar: 0, beat: 1 });
    const earlier = m.position(-0.51);
    expect(earlier.bar).toBe(-1);
    expect(earlier.beat).toBeCloseTo(3.98, 9);
    expect(m.timeAt(-1)).toBeCloseTo(-2.0, 9);
    expect(m.barStart(-1.0)).toBeCloseTo(-2.0, 9);
  });
});

describe("meter validation", () => {
  test("a valid meter compiles to a BarMap", () => {
    const c = compileChartOrThrow(meterChart(spec));
    expect(c.bars).toBeInstanceOf(BarMap);
    expect(c.bars!.position(9.0)).toMatchObject({ bar: 5, beat: 1, beatsPerBar: 3 });
    expect(c.bars!.timeAt(6, 2)).toBeCloseTo(11.0, 9);
  });

  test("bars is null without a meter, with an empty meter, and without a beat grid", () => {
    expect(compileChartOrThrow(meterChart(undefined)).bars).toBeNull();
    expect(compileChartOrThrow(meterChart([])).bars).toBeNull();
    const noGrid = compileChart(meterChart(spec, { beats: [] }));
    expect(noGrid.bars).toBeNull();
  });

  test("entries are applied in beat order, not array order", () => {
    const c = compileChartOrThrow(meterChart([...spec].reverse()));
    expect(c.bars!.position(1.0)).toMatchObject({ bar: 1, beat: 1, beatsPerBar: 4 });
    expect(c.bars!.position(9.0)).toMatchObject({ bar: 5, beat: 1, beatsPerBar: 3 });
    expect(c.bars!.timeAt(6, 2)).toBeCloseTo(11.0, 9);
  });

  test("a marker id that does not exist is invalid-meter and the entry is ignored", () => {
    const c = compileChart(meterChart([{ markerId: "nope", beatsPerBar: 4 }]));
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-meter")).toBe(true);
    expect(c.bars).toBeNull();
  });

  test("an onset marker is not a beat marker", () => {
    const c = compileChart(meterChart([{ markerId: "o-snare", beatsPerBar: 4 }]));
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-meter")).toBe(true);
    expect(c.bars).toBeNull();
  });

  test.each([
    ["zero", 0],
    ["negative", -4],
    ["above 32", 33],
    ["fractional", 2.5],
    ["a string", "4"],
    ["missing", undefined],
    ["null", null],
  ])("beatsPerBar %s is invalid-meter", (_name, beatsPerBar) => {
    const c = compileChart(meterChart([{ markerId: "b-2", beatsPerBar }]));
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-meter")).toBe(true);
    expect(c.bars).toBeNull();
  });

  test.each([1, 7, 32])("beatsPerBar %i is accepted", (beatsPerBar) => {
    const c = compileChart(meterChart([{ markerId: "b-2", beatsPerBar }]));
    expect(c.issues.filter((i) => i.code === "invalid-meter")).toEqual([]);
    expect(c.bars!.position(1.0)).toMatchObject({ bar: 1, beat: 1, beatsPerBar });
  });

  test("two entries on the same marker are an invalid-meter error", () => {
    const c = compileChart(
      meterChart([
        { markerId: "b-2", beatsPerBar: 4 },
        { markerId: "b-2", beatsPerBar: 3 },
      ]),
    );
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "invalid-meter")).toBe(true);
  });

  test("an invalid entry is dropped and the valid ones still apply", () => {
    const c = compileChart(meterChart([{ markerId: "nope", beatsPerBar: 4 }, ...spec, { markerId: "b-30", beatsPerBar: 99 }]));
    expect(c.ok).toBe(false);
    expect(c.issues.filter((i) => i.code === "invalid-meter")).toHaveLength(2);
    expect(c.bars!.position(1.0)).toMatchObject({ bar: 1, beat: 1, beatsPerBar: 4 });
    expect(c.bars!.position(9.0)).toMatchObject({ bar: 5, beat: 1, beatsPerBar: 3 });
    // The ignored 99-beat entry at b-30 (15 s) changes nothing: still 3/4.
    expect(c.bars!.position(15.0).beatsPerBar).toBe(3);
  });

  test("malformed meter entries never throw", () => {
    for (const bad of [null, 7, "b-2", {}, { markerId: 5, beatsPerBar: 4 }]) {
      let result!: ReturnType<typeof compileChart>;
      expect(() => {
        result = compileChart(meterChart([bad]));
      }).not.toThrow();
      expect(result.ok).toBe(false);
      expect(result.bars).toBeNull();
    }
  });
});

describe("bar anchors", () => {
  function cueChart(cues: unknown[], meter: unknown = spec): Chart {
    return meterChart(meter, { cues: cues as Chart["cues"] });
  }

  test("a bar anchor resolves to the start of that bar", () => {
    const c = compileChartOrThrow(cueChart([{ id: "x", kind: "x", at: { type: "bar", bar: 2 } }]));
    expect(c.byId.get("x")!.start).toBeCloseTo(3.0, 9);
  });

  test("beat is 1-based, fractional, and defaults to 1", () => {
    const c = compileChartOrThrow(
      cueChart([
        { id: "d", kind: "x", at: { type: "bar", bar: 6 } },
        { id: "one", kind: "x", at: { type: "bar", bar: 6, beat: 1 } },
        { id: "two", kind: "x", at: { type: "bar", bar: 6, beat: 2 } },
        { id: "half", kind: "x", at: { type: "bar", bar: 2, beat: 2.5 } },
      ]),
    );
    expect(c.byId.get("d")!.start).toBeCloseTo(10.5, 9);
    expect(c.byId.get("one")!.start).toBeCloseTo(10.5, 9);
    expect(c.byId.get("two")!.start).toBeCloseTo(11.0, 9);
    expect(c.byId.get("half")!.start).toBeCloseTo(3.75, 9);
  });

  test("offsets and lengths work with bar anchors", () => {
    const c = compileChartOrThrow(
      cueChart([
        { id: "beatsBack", kind: "x", at: { type: "bar", bar: 2 }, offsetBeats: -1 },
        { id: "secs", kind: "x", at: { type: "bar", bar: 2 }, offsetSeconds: 0.25 },
        { id: "len", kind: "x", at: { type: "bar", bar: 2 }, length: { beats: 4 } },
        { id: "lenSecs", kind: "x", at: { type: "bar", bar: 2 }, length: { seconds: 1 } },
        { id: "until", kind: "x", at: { type: "bar", bar: 2 }, length: { until: { type: "bar", bar: 3 } } },
        { id: "untilBeat", kind: "x", at: { type: "bar", bar: 2, beat: 3 }, length: { until: { type: "bar", bar: 3, beat: 2 } } },
        { id: "chained", kind: "x", at: { type: "cue", cueId: "len" }, offsetSeconds: 0.5 },
      ]),
    );
    expect(c.byId.get("beatsBack")!.start).toBeCloseTo(2.5, 9);
    expect(c.byId.get("secs")!.start).toBeCloseTo(3.25, 9);
    expect(c.byId.get("len")!.end).toBeCloseTo(5.0, 9);
    expect(c.byId.get("lenSecs")!.end).toBeCloseTo(4.0, 9);
    expect(c.byId.get("until")!.start).toBeCloseTo(3.0, 9);
    expect(c.byId.get("until")!.end).toBeCloseTo(5.0, 9); // bar 3 starts at beat 10
    expect(c.byId.get("untilBeat")!.start).toBeCloseTo(4.0, 9);
    expect(c.byId.get("untilBeat")!.end).toBeCloseTo(5.5, 9);
    expect(c.byId.get("chained")!.start).toBeCloseTo(3.5, 9);
  });

  test("a bar anchor can be the target of other cue anchors", () => {
    const c = compileChartOrThrow(
      cueChart([
        { id: "drop", kind: "slam", at: { type: "bar", bar: 5 } },
        { id: "warn", kind: "warning", at: { type: "cue", cueId: "drop" }, offsetBeats: -2, length: { until: { type: "cue", cueId: "drop" } } },
      ]),
    );
    expect(c.byId.get("drop")!.start).toBeCloseTo(9.0, 9);
    expect(c.byId.get("warn")!.start).toBeCloseTo(8.0, 9);
    expect(c.byId.get("warn")!.end).toBeCloseTo(9.0, 9);
  });

  test("a bar anchor is no-meter when the chart has no meter, and the cue is excluded", () => {
    const chart = cueChart(
      [
        { id: "good", kind: "x", at: { type: "time", time: 2 } },
        { id: "x", kind: "x", at: { type: "bar", bar: 2 } },
      ],
      [],
    );
    const c = compileChart(chart);
    expect(c.ok).toBe(false);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "no-meter")).toBe(true);
    expect(c.cues.map((q) => q.id)).toEqual(["good"]);
    expect(c.byId.has("x")).toBe(false);
  });

  test("a bar anchor is no-meter when every meter entry is invalid", () => {
    const c = compileChart(cueChart([{ id: "x", kind: "x", at: { type: "bar", bar: 2 } }], [{ markerId: "nope", beatsPerBar: 4 }]));
    const codes = c.issues.filter((i) => i.severity === "error").map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["invalid-meter", "no-meter"]));
    expect(c.byId.has("x")).toBe(false);
  });

  test("a bar anchor in a length.until without a meter is no-meter", () => {
    const chart = cueChart([{ id: "x", kind: "x", at: { type: "time", time: 2 }, length: { until: { type: "bar", bar: 3 } } }], []);
    const c = compileChart(chart);
    expect(c.issues.some((i) => i.severity === "error" && i.code === "no-meter")).toBe(true);
    expect(c.byId.has("x")).toBe(false);
  });

  test.each([
    ["a fractional bar", { type: "bar", bar: 1.5 }],
    ["a string bar", { type: "bar", bar: "2" }],
    ["a missing bar", { type: "bar" }],
    ["a null bar", { type: "bar", bar: null }],
    ["a beat below 1", { type: "bar", bar: 2, beat: 0.5 }],
    ["a zero beat", { type: "bar", bar: 2, beat: 0 }],
    ["a negative beat", { type: "bar", bar: 2, beat: -1 }],
    ["a string beat", { type: "bar", bar: 2, beat: "2" }],
    ["a null beat", { type: "bar", bar: 2, beat: null }],
  ])("%s is invalid-cue", (_name, at) => {
    const chart = cueChart([
      { id: "good", kind: "x", at: { type: "time", time: 2 } },
      { id: "x", kind: "x", at },
    ]);
    let result!: ReturnType<typeof compileChart>;
    expect(() => {
      result = compileChart(chart);
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-cue")).toBe(true);
    expect(result.cues.map((q) => q.id)).toEqual(["good"]);
  });

  test("a non-finite beat is invalid-cue", () => {
    for (const beat of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const chart = cueChart([{ id: "x", kind: "x", at: { type: "bar", bar: 2, beat } }]);
      const result = compileChart(chart);
      expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-cue")).toBe(true);
      expect(result.byId.has("x")).toBe(false);
    }
  });

  test("a bar anchor in length.until is validated like an at anchor", () => {
    const chart = cueChart([{ id: "x", kind: "x", at: { type: "time", time: 2 }, length: { until: { type: "bar", bar: 2.5 } } }]);
    const result = compileChart(chart);
    expect(result.issues.some((i) => i.severity === "error" && i.code === "invalid-cue")).toBe(true);
    expect(result.byId.has("x")).toBe(false);
  });
});

describe("CompiledCue.bar", () => {
  test("holds the bar position of the cue start when the chart has a BarMap", () => {
    const c = compileChartOrThrow(
      meterChart(spec, {
        cues: [
          { id: "t", kind: "x", at: { type: "time", time: 1.25 } },
          { id: "b", kind: "x", at: { type: "bar", bar: 5, beat: 2 } },
          { id: "o", kind: "x", at: { type: "onset", markerId: "o-snare" } },
          { id: "early", kind: "x", at: { type: "time", time: 0 } },
        ],
      }),
    );
    expect(c.byId.get("t")!.bar).toMatchObject({ bar: 1 });
    expect(c.byId.get("t")!.bar!.beat).toBeCloseTo(1.5, 9);
    expect(c.byId.get("b")!.bar!.bar).toBe(5);
    expect(c.byId.get("b")!.bar!.beat).toBeCloseTo(2, 9);
    // 7.25 s is beat 14.5: bar 4 (beats 14..17), beat 1.5.
    expect(c.byId.get("o")!.bar!.bar).toBe(4);
    expect(c.byId.get("o")!.bar!.beat).toBeCloseTo(1.5, 9);
    expect(c.byId.get("early")!.bar).toMatchObject({ bar: 0, beat: 3 });
  });

  test("is computed from the start after offsets", () => {
    const c = compileChartOrThrow(meterChart(spec, { cues: [{ id: "x", kind: "x", at: { type: "bar", bar: 2 }, offsetBeats: -1 }] }));
    expect(c.byId.get("x")!.start).toBeCloseTo(2.5, 9);
    expect(c.byId.get("x")!.bar!.bar).toBe(1);
    expect(c.byId.get("x")!.bar!.beat).toBeCloseTo(4, 9);
  });

  test("is absent when the chart has no BarMap", () => {
    const c = compileChartOrThrow(meterChart(undefined, { cues: [{ id: "x", kind: "x", at: { type: "time", time: 2 } }] }));
    expect(c.bars).toBeNull();
    expect(c.byId.get("x")!.bar).toBeUndefined();
    expect("bar" in c.byId.get("x")!).toBe(false);
  });
});

describe("meter serialization", () => {
  test("serializeChart writes meter after beats and onsets", () => {
    const keys = Object.keys(JSON.parse(serializeChart(meterChart(spec))));
    expect(keys).toContain("meter");
    expect(keys.indexOf("meter")).toBeGreaterThan(keys.indexOf("beats"));
    expect(keys.indexOf("meter")).toBeGreaterThan(keys.indexOf("onsets"));
  });

  test("serializeChart omits meter when the chart has none", () => {
    expect(Object.keys(JSON.parse(serializeChart(meterChart(undefined))))).not.toContain("meter");
  });

  test("meter survives a round trip through JSON", () => {
    const chart = meterChart(spec, {
      cues: [
        { id: "drop", kind: "slam", at: { type: "bar", bar: 5 } },
        { id: "late", kind: "x", at: { type: "bar", bar: 6, beat: 2.5 } },
      ],
    });
    const back = parseChart(serializeChart(chart));
    expect(back.meter).toEqual(spec);
    const a = compileChartOrThrow(chart);
    const b = compileChartOrThrow(back);
    expect(b.bars!.position(9.0)).toMatchObject({ bar: 5, beat: 1, beatsPerBar: 3 });
    expect(b.cues.map((q) => [q.id, q.start, q.bar])).toEqual(a.cues.map((q) => [q.id, q.start, q.bar]));
  });

  test("parseChart rejects a meter that is not an array", () => {
    const base = JSON.parse(serializeChart(meterChart(spec)));
    for (const bad of [{}, "b-2", 4, null]) {
      expect(() => parseChart(JSON.stringify({ ...base, meter: bad }))).toThrow();
    }
  });

  test("parseChart accepts a chart with no meter", () => {
    const back = parseChart(serializeChart(meterChart(undefined)));
    expect(back.meter).toBeUndefined();
  });
});

describe("reanchor with bar anchors", () => {
  test("keeps the bar anchor and solves the offset so the cue lands on the new time", () => {
    const chart = meterChart(spec);
    chart.cues = [{ id: "x", kind: "x", at: { type: "bar", bar: 2 } }];
    const compiled = compileChartOrThrow(chart);
    expect(compiled.byId.get("x")!.start).toBeCloseTo(3.0, 9);
    const moved = reanchor(chart.cues[0]!, 3.25, compiled);
    expect(moved.at).toEqual({ type: "bar", bar: 2 });
    const after = compileChartOrThrow({ ...chart, cues: [moved] });
    expect(after.byId.get("x")!.start).toBeCloseTo(3.25, 9);
  });

  test("throws when the chart has no meter", () => {
    const chart = meterChart(undefined);
    const cue = { id: "x", kind: "x", at: { type: "bar" as const, bar: 2 } };
    const compiled = compileChart({ ...chart, cues: [] });
    expect(() => reanchor(cue, 3, compiled)).toThrow(/meter|bar/i);
  });
});

describe("meter edge cases", () => {
  test("a later duplicate is ignored even when the earlier entry on that marker was invalid", () => {
    const c = compileChart(meterChart([{ markerId: "b-2", beatsPerBar: 0 }, { markerId: "b-2", beatsPerBar: 3 }]));
    expect(c.issues.filter((i) => i.code === "invalid-meter")).toHaveLength(2);
    expect(c.bars).toBeNull();
  });

  test("inside a short bar beatsPerBar is the meter in force for that bar", () => {
    const c = compileChartOrThrow(meterChart([{ markerId: "b-2", beatsPerBar: 4 }, { markerId: "b-4", beatsPerBar: 3 }]));
    expect(c.bars!.position(1.5).bar).toBe(1);
    expect(c.bars!.position(1.5).beatsPerBar).toBe(4);
    expect(c.bars!.position(2.0)).toMatchObject({ bar: 2, beat: 1, beatsPerBar: 3 });
  });
});
