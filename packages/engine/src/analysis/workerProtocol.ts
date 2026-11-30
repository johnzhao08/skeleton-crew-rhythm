import { analyzeRecording, type AnalysisOptions, type AnalysisProgress, type AnalysisResult } from "./analyze.ts";

/** Page to worker: analyse these samples. Functions cannot be cloned, so onProgress stays on the page. */
export type AnalysisRequest = {
  type: "analyze";
  id: number;
  samples: Float32Array;
  sampleRate: number;
  options?: Omit<AnalysisOptions, "onProgress">;
};

/** Worker to page: progress for a request, then exactly one result or error. */
export type AnalysisResponse =
  | { type: "progress"; id: number; stage: AnalysisProgress["stage"]; fraction: number }
  | { type: "result"; id: number; result: AnalysisResult }
  | { type: "error"; id: number; message: string };

/** The parts of a Worker (or a worker's `self`) that the protocol uses. */
export interface WorkerLike {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", fn: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", fn: (e: { data: unknown }) => void): void;
}

/**
 * Worker side. Returns a message handler that runs analyzeRecording for each analyze request,
 * posting progress and then one result, or one error carrying the thrown message. It never throws.
 */
export function createAnalysisHandler(post: (msg: AnalysisResponse) => void): (msg: AnalysisRequest) => void {
  return (msg) => {
    if (typeof msg !== "object" || msg === null || msg.type !== "analyze") return;
    const { id } = msg;
    let result: AnalysisResult;
    try {
      result = analyzeRecording(msg.samples, msg.sampleRate, {
        ...msg.options,
        onProgress: (p) => post({ type: "progress", id, stage: p.stage, fraction: p.fraction }),
      });
    } catch (err) {
      post({ type: "error", id, message: err instanceof Error ? err.message : String(err) });
      return;
    }
    post({ type: "result", id, result });
  };
}

let nextId = 1;

/**
 * Page side. Sends one analyze request to the worker and settles with the response for its own id.
 * The samples are copied unless `transfer` is true, which moves their buffer to the worker instead.
 */
export function analyzeInWorker(
  worker: WorkerLike,
  samples: Float32Array,
  sampleRate: number,
  options: AnalysisOptions & { transfer?: boolean } = {},
): Promise<AnalysisResult> {
  const { onProgress, transfer, ...analysis } = options;
  const id = nextId++;
  return new Promise<AnalysisResult>((resolve, reject) => {
    const listener = (e: { data: unknown }): void => {
      const msg = e.data as Partial<AnalysisResponse> | null;
      if (typeof msg !== "object" || msg === null || msg.id !== id) return;
      if (msg.type === "progress") {
        try {
          onProgress?.({ stage: msg.stage!, fraction: msg.fraction! });
        } catch (error) {
          // A throwing callback ends this request instead of escaping the event listener.
          worker.removeEventListener("message", listener);
          reject(error);
        }
      } else if (msg.type === "result") {
        worker.removeEventListener("message", listener);
        resolve(msg.result!);
      } else if (msg.type === "error") {
        worker.removeEventListener("message", listener);
        reject(new Error(msg.message));
      }
    };
    worker.addEventListener("message", listener);
    const sent = transfer ? samples : samples.slice();
    const request: AnalysisRequest = { type: "analyze", id, samples: sent, sampleRate, options: analysis };
    try {
      if (transfer) worker.postMessage(request, [sent.buffer as ArrayBuffer]);
      else worker.postMessage(request);
    } catch (err) {
      worker.removeEventListener("message", listener);
      reject(err);
    }
  });
}
