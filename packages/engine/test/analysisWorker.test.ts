import { describe, expect, test } from "vitest";
import { generateDemoTrack, mulberry32 } from "../src/fixtures/index.ts";
import {
  analyzeInWorker,
  analyzeRecording,
  createAnalysisHandler,
  type AnalysisProgress,
  type AnalysisRequest,
  type AnalysisResponse,
  type WorkerLike,
} from "../src/index.ts";

const demo = generateDemoTrack();
const reference = analyzeRecording(demo.samples, demo.sampleRate);

type Listener = (e: { data: unknown }) => void;

interface PostedRequest {
  msg: AnalysisRequest;
  transfer: Transferable[] | undefined;
}

interface FakeWorker extends WorkerLike {
  posted: PostedRequest[];
  listeners: Set<Listener>;
  /** Push a message to the page side, asynchronously, as a real Worker would. */
  emit(data: unknown): void;
}

function delay(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * A Worker stand-in that wires the real handler in-process. Messages are structured-cloned and
 * delivered on a later macrotask in both directions, so anything that cannot cross a real
 * postMessage boundary (functions) or that relies on synchronous delivery fails here too.
 */
function createFakeWorker(): FakeWorker {
  const listeners = new Set<Listener>();
  const posted: PostedRequest[] = [];
  const emit = (data: unknown): void => {
    const copy = structuredClone(data);
    setTimeout(() => {
      for (const fn of [...listeners]) fn({ data: copy });
    }, 0);
  };
  let handler: ((msg: AnalysisRequest) => void) | undefined;
  return {
    posted,
    listeners,
    emit,
    postMessage(msg: unknown, transfer?: Transferable[]): void {
      posted.push({ msg: msg as AnalysisRequest, transfer });
      const copy = structuredClone(msg, transfer ? { transfer } : undefined) as AnalysisRequest;
      handler ??= createAnalysisHandler((response: AnalysisResponse) => emit(response));
      const run = handler;
      setTimeout(() => run(copy), 0);
    },
    addEventListener(_type: "message", fn: Listener): void {
      listeners.add(fn);
    },
    removeEventListener(_type: "message", fn: Listener): void {
      listeners.delete(fn);
    },
  };
}

/** A Worker stand-in that does no analysis; the test decides what it answers. */
function createScriptedWorker(onRequest: (msg: AnalysisRequest, emit: (data: unknown) => void) => void): FakeWorker {
  const worker = createFakeWorker();
  worker.postMessage = (msg: unknown, transfer?: Transferable[]): void => {
    worker.posted.push({ msg: msg as AnalysisRequest, transfer });
    setTimeout(() => onRequest(msg as AnalysisRequest, worker.emit), 0);
  };
  return worker;
}

/** Run the handler and collect everything it posts until a result or error arrives. */
async function runHandler(request: unknown): Promise<AnalysisResponse[]> {
  const out: AnalysisResponse[] = [];
  const handler = createAnalysisHandler((msg) => out.push(msg));
  handler(request as AnalysisRequest);
  for (let i = 0; i < 200 && !out.some((m) => m.type === "result" || m.type === "error"); i++) await delay();
  await delay();
  return out;
}

function collectProgress(samples: Float32Array, sampleRate: number): AnalysisProgress[] {
  const calls: AnalysisProgress[] = [];
  analyzeRecording(samples, sampleRate, { onProgress: (p) => calls.push({ stage: p.stage, fraction: p.fraction }) });
  return calls;
}

describe("progress reporting", () => {
  const calls = collectProgress(demo.samples, demo.sampleRate);

  test("reports at least five progress calls on the demo track", () => {
    expect(calls.length).toBeGreaterThanOrEqual(5);
  });

  test("every fraction lies in [0, 1] and fractions never decrease", () => {
    for (const call of calls) {
      expect(call.fraction).toBeGreaterThanOrEqual(0);
      expect(call.fraction).toBeLessThanOrEqual(1);
    }
    for (let i = 1; i < calls.length; i++) expect(calls[i]!.fraction).toBeGreaterThanOrEqual(calls[i - 1]!.fraction);
  });

  test("the last call is done at fraction 1, and done appears only once", () => {
    expect(calls.at(-1)).toEqual({ stage: "done", fraction: 1 });
    expect(calls.filter((c) => c.stage === "done")).toHaveLength(1);
  });

  test("stages appear in the order spectral, onsets, beats, done", () => {
    const order = ["spectral", "onsets", "beats", "done"];
    const ranks = calls.map((c) => order.indexOf(c.stage));
    expect(ranks.every((r) => r >= 0)).toBe(true);
    for (let i = 1; i < ranks.length; i++) expect(ranks[i]!).toBeGreaterThanOrEqual(ranks[i - 1]!);
    expect(new Set(calls.map((c) => c.stage))).toEqual(new Set(order));
  });

  test("an exception thrown by onProgress propagates to the caller", () => {
    expect(() =>
      analyzeRecording(demo.samples, demo.sampleRate, {
        onProgress: () => {
          throw new Error("progress bug");
        },
      }),
    ).toThrow("progress bug");
  });

  test("passing onProgress does not change the result", () => {
    const withProgress = analyzeRecording(demo.samples, demo.sampleRate, { onProgress: () => {} });
    expect(withProgress.beats).toEqual(reference.beats);
    expect(withProgress.onsets).toEqual(reference.onsets);
    expect(withProgress.tempo).toEqual(reference.tempo);
    expect(withProgress.duration).toBe(reference.duration);
    expect(withProgress.envelopeRate).toBe(reference.envelopeRate);
    expect(Array.from(withProgress.envelope)).toEqual(Array.from(reference.envelope));
  });
});

describe("createAnalysisHandler", () => {
  test("posts progress messages for the request id, then exactly one result", async () => {
    const out = await runHandler({ type: "analyze", id: 7, samples: demo.samples, sampleRate: demo.sampleRate });
    const progress = out.filter((m) => m.type === "progress");
    const results = out.filter((m) => m.type === "result");
    expect(progress.length).toBeGreaterThanOrEqual(5);
    expect(results).toHaveLength(1);
    expect(out.filter((m) => m.type === "error")).toHaveLength(0);
    expect(out.every((m) => m.id === 7)).toBe(true);
    expect(out.at(-1)?.type).toBe("result");
    expect(progress.at(-1)).toMatchObject({ stage: "done", fraction: 1 });
  });

  test("the result equals analyzeRecording on the same samples", async () => {
    const out = await runHandler({ type: "analyze", id: 1, samples: demo.samples, sampleRate: demo.sampleRate });
    const result = out.find((m) => m.type === "result");
    if (result?.type !== "result") throw new Error("no result message");
    expect(result.result.beats).toEqual(reference.beats);
    expect(result.result.onsets).toEqual(reference.onsets);
    expect(result.result.tempo).toEqual(reference.tempo);
  });

  test("forwards analysis options from the request", async () => {
    const options = { beatSnap: 0 };
    const expected = analyzeRecording(demo.samples, demo.sampleRate, options);
    const out = await runHandler({ type: "analyze", id: 2, samples: demo.samples, sampleRate: demo.sampleRate, options });
    const result = out.find((m) => m.type === "result");
    if (result?.type !== "result") throw new Error("no result message");
    expect(result.result.beats).toEqual(expected.beats);
  });

  test("a failing analysis posts exactly one error with the thrown message and no result", async () => {
    const options = {
      get spectral(): never {
        throw new Error("boom from options");
      },
    };
    const out = await runHandler({ type: "analyze", id: 3, samples: demo.samples, sampleRate: demo.sampleRate, options });
    const errors = out.filter((m) => m.type === "error");
    expect(errors).toEqual([{ type: "error", id: 3, message: "boom from options" }]);
    expect(out.some((m) => m.type === "result")).toBe(false);
  });

  test("the handler itself never throws when analysis fails", () => {
    const handler = createAnalysisHandler(() => {});
    const options = {
      get spectral(): never {
        throw new Error("boom");
      },
    };
    expect(() => handler({ type: "analyze", id: 4, samples: demo.samples, sampleRate: demo.sampleRate, options })).not.toThrow();
  });

  test("unknown message types are ignored", async () => {
    const out = await runHandler({ type: "something-else", id: 5 });
    expect(out).toEqual([]);
  });
});

describe("analyzeInWorker", () => {
  test("rejects and removes its listener when onProgress throws", async () => {
    const worker = createFakeWorker();
    const boom = new Error("progress callback failed");
    const p = analyzeInWorker(worker, demo.samples, demo.sampleRate, {
      onProgress: () => {
        throw boom;
      },
    });
    await expect(p).rejects.toBe(boom);
    expect(worker.listeners.size).toBe(0);
  });

  test("resolves with the same beats and onsets as analyzeRecording, over async delivery", async () => {
    const worker = createFakeWorker();
    const result = await analyzeInWorker(worker, demo.samples, demo.sampleRate);
    expect(result.beats).toEqual(reference.beats);
    expect(result.onsets).toEqual(reference.onsets);
  });

  test("posts one analyze request with an id, the sample rate and the samples", async () => {
    const worker = createFakeWorker();
    await analyzeInWorker(worker, demo.samples, demo.sampleRate);
    expect(worker.posted).toHaveLength(1);
    const { msg } = worker.posted[0]!;
    expect(msg.type).toBe("analyze");
    expect(typeof msg.id).toBe("number");
    expect(msg.sampleRate).toBe(demo.sampleRate);
    expect(msg.samples).toBeInstanceOf(Float32Array);
    expect(msg.samples.length).toBe(demo.samples.length);
  });

  test("uses a fresh id for each call", async () => {
    const worker = createFakeWorker();
    const short = demo.samples.slice(0, demo.sampleRate * 10);
    await analyzeInWorker(worker, short, demo.sampleRate);
    await analyzeInWorker(worker, short, demo.sampleRate);
    expect(worker.posted).toHaveLength(2);
    expect(worker.posted[0]!.msg.id).not.toBe(worker.posted[1]!.msg.id);
  });

  test("forwards progress to onProgress and never posts the callback", async () => {
    const worker = createFakeWorker();
    const calls: AnalysisProgress[] = [];
    // The fake structured-clones the request, which throws if a function was posted.
    await analyzeInWorker(worker, demo.samples, demo.sampleRate, { onProgress: (p) => calls.push({ stage: p.stage, fraction: p.fraction }) });
    expect(calls.length).toBeGreaterThanOrEqual(5);
    expect(calls.at(-1)).toEqual({ stage: "done", fraction: 1 });
    for (let i = 1; i < calls.length; i++) expect(calls[i]!.fraction).toBeGreaterThanOrEqual(calls[i - 1]!.fraction);
    const options = worker.posted[0]!.msg.options as Record<string, unknown> | undefined;
    expect(options === undefined || !("onProgress" in options)).toBe(true);
    expect(options === undefined || !("transfer" in options)).toBe(true);
  });

  test("passes analysis options through to the worker", async () => {
    const worker = createFakeWorker();
    const short = demo.samples.slice(0, demo.sampleRate * 20);
    const expected = analyzeRecording(short, demo.sampleRate, { beatSnap: 0 });
    const result = await analyzeInWorker(worker, short, demo.sampleRate, { beatSnap: 0 });
    expect(result.beats).toEqual(expected.beats);
  });

  test("copies the samples by default so the caller's buffer stays usable", async () => {
    const worker = createFakeWorker();
    const samples = demo.samples.slice(0, demo.sampleRate * 10);
    const length = samples.length;
    await analyzeInWorker(worker, samples, demo.sampleRate);
    const { msg, transfer } = worker.posted[0]!;
    expect(msg.samples.buffer).not.toBe(samples.buffer);
    expect(transfer ?? []).not.toContain(samples.buffer);
    expect(samples.length).toBe(length);
    expect(samples.byteLength).toBe(length * 4);
  });

  test("with transfer: true the samples' buffer is in the transfer list", async () => {
    const worker = createFakeWorker();
    const samples = demo.samples.slice(0, demo.sampleRate * 10);
    const buffer = samples.buffer;
    const result = await analyzeInWorker(worker, samples, demo.sampleRate, { transfer: true });
    expect(worker.posted[0]!.transfer).toContain(buffer);
    expect(result.beats.length).toBeGreaterThan(0);
  });

  test("rejects with an Error carrying the worker's message on an error response", async () => {
    const worker = createScriptedWorker((msg, emit) => emit({ type: "error", id: msg.id, message: "decode failed" }));
    const failure = analyzeInWorker(worker, new Float32Array(1000), 44100);
    await expect(failure).rejects.toBeInstanceOf(Error);
    await expect(failure).rejects.toThrow("decode failed");
  });

  test("ignores progress, results and errors addressed to other ids", async () => {
    const calls: AnalysisProgress[] = [];
    const worker = createScriptedWorker((msg, emit) => {
      const other = msg.id + 1000;
      emit({ type: "progress", id: other, stage: "beats", fraction: 0.5 });
      emit({ type: "error", id: other, message: "not yours" });
      emit({ type: "result", id: other, result: { ...reference, duration: -1 } });
      emit({ type: "progress", id: msg.id, stage: "spectral", fraction: 0.25 });
      emit({ type: "result", id: msg.id, result: reference });
    });
    const result = await analyzeInWorker(worker, new Float32Array(1000), 44100, { onProgress: (p) => calls.push({ stage: p.stage, fraction: p.fraction }) });
    expect(result.duration).toBe(reference.duration);
    expect(calls).toEqual([{ stage: "spectral", fraction: 0.25 }]);
  });

  test("removes its listener once it resolves", async () => {
    const worker = createFakeWorker();
    const pending = analyzeInWorker(worker, demo.samples.slice(0, demo.sampleRate * 10), demo.sampleRate);
    expect(worker.listeners.size).toBeGreaterThan(0);
    await pending;
    expect(worker.listeners.size).toBe(0);
  });

  test("removes its listener once it rejects", async () => {
    const worker = createScriptedWorker((msg, emit) => emit({ type: "error", id: msg.id, message: "nope" }));
    await expect(analyzeInWorker(worker, new Float32Array(1000), 44100)).rejects.toThrow("nope");
    expect(worker.listeners.size).toBe(0);
  });

  test("concurrent calls on one worker resolve independently with their own results", async () => {
    const worker = createFakeWorker();
    const half = demo.samples.slice(0, Math.floor(demo.samples.length / 2));
    const halfReference = analyzeRecording(half, demo.sampleRate);
    expect(halfReference.duration).not.toBe(reference.duration);
    const progressFull: AnalysisProgress[] = [];
    const progressHalf: AnalysisProgress[] = [];
    const [full, partial] = await Promise.all([
      analyzeInWorker(worker, demo.samples, demo.sampleRate, { onProgress: (p) => progressFull.push({ stage: p.stage, fraction: p.fraction }) }),
      analyzeInWorker(worker, half, demo.sampleRate, { onProgress: (p) => progressHalf.push({ stage: p.stage, fraction: p.fraction }) }),
    ]);
    expect(worker.posted).toHaveLength(2);
    expect(worker.posted[0]!.msg.id).not.toBe(worker.posted[1]!.msg.id);
    expect(full.beats).toEqual(reference.beats);
    expect(full.onsets).toEqual(reference.onsets);
    expect(partial.beats).toEqual(halfReference.beats);
    expect(partial.onsets).toEqual(halfReference.onsets);
    expect(progressFull.at(-1)).toEqual({ stage: "done", fraction: 1 });
    expect(progressHalf.at(-1)).toEqual({ stage: "done", fraction: 1 });
    expect(worker.listeners.size).toBe(0);
  });
});

describe("analysis speed", () => {
  const sampleRate = 44100;
  const bpm = 128;
  const seconds = 240;

  /** Four minutes of 128 BPM four-on-the-floor: kick on every beat, noise snare on beats 2 and 4. */
  function fourMinuteTrack(): Float32Array {
    const out = new Float32Array(sampleRate * seconds);
    const rand = mulberry32(42);
    const beat = 60 / bpm;
    const kickLen = Math.floor(sampleRate * 0.25);
    const snareLen = Math.floor(sampleRate * 0.18);
    const noise = new Float32Array(snareLen);
    for (let i = 0; i < snareLen; i++) noise[i] = rand() * 2 - 1;
    for (let n = 0; n * beat < seconds - 0.5; n++) {
      const start = Math.round(n * beat * sampleRate);
      let phase = 0;
      for (let i = 0; i < kickLen && start + i < out.length; i++) {
        const t = i / sampleRate;
        phase += (2 * Math.PI * (50 + 110 * Math.exp(-t * 40))) / sampleRate;
        out[start + i] = (out[start + i] ?? 0) + 0.8 * Math.exp(-t * 14) * Math.sin(phase);
      }
      if (n % 2 === 1) {
        for (let i = 0; i < snareLen && start + i < out.length; i++) {
          out[start + i] = (out[start + i] ?? 0) + 0.5 * Math.exp((-i / sampleRate) * 28) * noise[i]!;
        }
      }
    }
    return out;
  }

  test("a 4-minute 44.1 kHz 128 BPM track analyzes in under 2.5 s and still finds the tempo", () => {
    const samples = fourMinuteTrack();
    const started = performance.now();
    const result = analyzeRecording(samples, sampleRate);
    const elapsed = (performance.now() - started) / 1000;
    console.info("4-minute analysis seconds", elapsed.toFixed(3), { beats: result.beats.length, onsets: result.onsets.length });
    expect(elapsed).toBeLessThan(2.5);
    const expectedBeats = (seconds * bpm) / 60;
    expect(result.beats.length).toBeGreaterThan(expectedBeats * 0.95);
    expect(result.beats.length).toBeLessThan(expectedBeats * 1.05);
  }, 30000);
});
