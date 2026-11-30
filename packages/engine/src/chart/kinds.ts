import type { Cue } from "./types.ts";

export type CueFieldType = "number" | "string" | "boolean" | "enum";

export interface CueField {
  key: string;
  label?: string;
  type: CueFieldType;
  /** Allowed values for an enum field. */
  options?: readonly string[];
  /** Inclusive bounds for a number field. */
  min?: number;
  max?: number;
  required?: boolean;
}

/** An app-defined cue kind. The engine only checks shape; the app decides what the kind means. */
export interface CueKindDef {
  label?: string;
  fields?: readonly CueField[];
  defaults?: Readonly<Record<string, unknown>>;
  /** Extra checks; return human-readable problems (empty = fine). */
  validate?: (data: Readonly<Record<string, unknown>>, cue: Readonly<Cue>) => readonly string[];
  /** Cue must have a length. */
  requiresLength?: boolean;
  /** Cue must NOT have a length. */
  instant?: boolean;
  /** Cue must have judged === this value when set; an omitted cue flag counts as false. */
  judged?: boolean;
}

export class CueKindRegistry {
  private readonly defs = new Map<string, CueKindDef>();

  /** Throws on an empty or already registered kind. */
  register(kind: string, def: CueKindDef): this {
    if (typeof kind !== "string" || kind === "") throw new Error("Cue kind name must be a non-empty string");
    if (this.defs.has(kind)) throw new Error(`Cue kind ${kind} is already registered`);
    this.defs.set(kind, def);
    return this;
  }

  get(kind: string): CueKindDef | undefined {
    return this.defs.get(kind);
  }

  has(kind: string): boolean {
    return this.defs.has(kind);
  }

  /** Kind names in registration order. */
  kinds(): string[] {
    return [...this.defs.keys()];
  }
}

function fieldProblem(field: CueField, value: unknown): string | null {
  // An explicit undefined counts as missing.
  if (value === undefined) return field.required ? `is missing required field ${field.key}` : null;
  switch (field.type) {
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return `has field ${field.key} that is not a finite number`;
      if (field.min !== undefined && value < field.min) return `has field ${field.key} = ${value}, below the minimum ${field.min}`;
      if (field.max !== undefined && value > field.max) return `has field ${field.key} = ${value}, above the maximum ${field.max}`;
      return null;
    case "string":
      return typeof value === "string" ? null : `has field ${field.key} that is not a string`;
    case "boolean":
      return typeof value === "boolean" ? null : `has field ${field.key} that is not a boolean`;
    case "enum":
      return typeof value === "string" && (field.options ?? []).includes(value)
        ? null
        : `has field ${field.key} that is not one of ${(field.options ?? []).join(", ")}`;
  }
}

/** Data with defaults filled in, and every problem the kind definition finds with the cue. */
export function checkCueKind(def: CueKindDef, cue: Cue): { data: Record<string, unknown>; problems: string[] } {
  const data: Record<string, unknown> = { ...def.defaults, ...cue.data };
  const problems: string[] = [];
  for (const field of def.fields ?? []) {
    const p = fieldProblem(field, data[field.key]);
    if (p) problems.push(p);
  }
  if (def.requiresLength && !cue.length) problems.push("needs a length");
  if (def.instant && cue.length) problems.push("must be instant but has a length");
  if (def.judged !== undefined && (cue.judged ?? false) !== def.judged) problems.push(def.judged ? "must be judged" : "must not be judged");
  if (def.validate) {
    try {
      for (const m of def.validate(data, cue)) problems.push(`failed validation: ${m}`);
    } catch (e) {
      problems.push(`failed validation: ${e instanceof Error ? e.message : "validate threw a non-Error value"}`);
    }
  }
  return { data, problems };
}
