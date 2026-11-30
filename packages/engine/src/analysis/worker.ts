// Module Worker entry: `new Worker(new URL("@skeleton-crew/engine/analysis-worker", import.meta.url), { type: "module" })`.
import { createAnalysisHandler, type AnalysisRequest, type WorkerLike } from "./workerProtocol.ts";

// The engine compiles against the DOM lib, where `self` is a Window; inside a worker it is the worker scope.
const scope = self as unknown as WorkerLike;
const handle = createAnalysisHandler((msg) => scope.postMessage(msg));
scope.addEventListener("message", (e) => handle(e.data as AnalysisRequest));
