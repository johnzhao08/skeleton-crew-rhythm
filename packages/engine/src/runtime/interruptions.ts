export interface VisibilitySource {
  readonly visibilityState: "visible" | "hidden";
  addEventListener(type: "visibilitychange", fn: () => void): void;
  removeEventListener(type: "visibilitychange", fn: () => void): void;
}

export interface ContextStateSource {
  readonly state: string;
  addEventListener(type: "statechange", fn: () => void): void;
  removeEventListener(type: "statechange", fn: () => void): void;
}

export type InterruptionKind = "hidden" | "visible" | "suspended" | "running";

/**
 * Turns page visibility and audio context state changes into interruption
 * events. Each source starts from its current state and never reports the
 * same kind twice in a row.
 */
export class InterruptionWatcher {
  private readonly doc: VisibilitySource | null;
  private readonly ctx: ContextStateSource | null;
  private readonly subscribers = new Set<(e: { kind: InterruptionKind }) => void>();
  private visibility: "hidden" | "visible";
  private ctxKind: "suspended" | "running";
  private disposed = false;

  constructor(sources: { document?: VisibilitySource | null; ctx?: ContextStateSource | null }) {
    this.doc = sources.document ?? null;
    this.ctx = sources.ctx ?? null;
    this.visibility = this.doc ? visibilityKind(this.doc) : "visible";
    this.ctxKind = this.ctx ? contextKind(this.ctx) : "running";
    this.doc?.addEventListener("visibilitychange", this.onVisibility);
    this.ctx?.addEventListener("statechange", this.onState);
  }

  on(fn: (e: { kind: InterruptionKind }) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  /** True while the page is hidden or the context is not running. */
  get interrupted(): boolean {
    return this.visibility === "hidden" || this.ctxKind === "suspended";
  }

  dispose(): void {
    this.disposed = true;
    this.doc?.removeEventListener("visibilitychange", this.onVisibility);
    this.ctx?.removeEventListener("statechange", this.onState);
    this.subscribers.clear();
  }

  private readonly onVisibility = (): void => {
    if (this.disposed || !this.doc) return;
    const kind = visibilityKind(this.doc);
    if (kind === this.visibility) return;
    this.visibility = kind;
    this.emit(kind);
  };

  private readonly onState = (): void => {
    if (this.disposed || !this.ctx) return;
    const kind = contextKind(this.ctx);
    if (kind === this.ctxKind) return;
    this.ctxKind = kind;
    this.emit(kind);
  };

  private emit(kind: InterruptionKind): void {
    for (const fn of [...this.subscribers]) fn({ kind });
  }
}

function visibilityKind(doc: VisibilitySource): "hidden" | "visible" {
  return doc.visibilityState === "hidden" ? "hidden" : "visible";
}

function contextKind(ctx: ContextStateSource): "suspended" | "running" {
  return ctx.state === "running" ? "running" : "suspended";
}
