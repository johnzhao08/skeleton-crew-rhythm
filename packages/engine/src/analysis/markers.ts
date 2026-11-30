export type MarkerKind = "onset" | "beat";
export type Band = "low" | "mid" | "high";

/**
 * An editable timing marker. Detected markers keep a stable id so cues that
 * snap to them survive later corrections; moving a marker moves its cues.
 */
export interface Marker {
  id: string;
  kind: MarkerKind;
  /** Song time in seconds. */
  time: number;
  /** Detector confidence in [0, 1]; 1 for manual markers. */
  strength: number;
  /** Dominant frequency band for onsets: kick-like, snare-like, hat-like. */
  band?: Band;
  origin: "detected" | "manual" | "adjusted";
}

let manualCounter = 0;

export function sortMarkers(markers: readonly Marker[]): Marker[] {
  return [...markers].sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function addMarker(
  markers: readonly Marker[],
  kind: MarkerKind,
  time: number,
  id = `${kind === "beat" ? "b" : "o"}-m${Date.now().toString(36)}${(manualCounter++).toString(36)}`,
): Marker[] {
  if (markers.some((m) => m.id === id)) throw new Error(`Duplicate marker id ${id}`);
  return sortMarkers([...markers, { id, kind, time, strength: 1, origin: "manual" }]);
}

export function moveMarker(markers: readonly Marker[], id: string, time: number): Marker[] {
  let found = false;
  const next = markers.map((m) => {
    if (m.id !== id) return m;
    found = true;
    return { ...m, time, origin: m.origin === "manual" ? "manual" : "adjusted" } satisfies Marker;
  });
  if (!found) throw new Error(`No marker ${id}`);
  return sortMarkers(next);
}

export function removeMarker(markers: readonly Marker[], id: string): Marker[] {
  return markers.filter((m) => m.id !== id);
}

/** Nearest marker to t within maxDistance seconds, optionally of one kind. */
export function nearestMarker(
  markers: readonly Marker[],
  t: number,
  maxDistance = Infinity,
  filter?: (m: Marker) => boolean,
): Marker | undefined {
  let best: Marker | undefined;
  let bestD = maxDistance;
  for (const m of markers) {
    if (filter && !filter(m)) continue;
    const d = Math.abs(m.time - t);
    if (d <= bestD) {
      best = m;
      bestD = d;
    }
  }
  return best;
}

export interface MergeResult {
  markers: Marker[];
  /** Previous detected markers that were matched to a fresh marker and kept their id. */
  matched: number;
  /** New ids given to unmatched fresh markers, in time order. */
  added: string[];
  /** Ids of previous detected markers with no fresh match. */
  removed: string[];
}

const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const prefixOf = (kind: MarkerKind): string => (kind === "beat" ? "b" : "o");

/**
 * Merge a fresh analysis into an edited marker list without renumbering it.
 * Manual and adjusted markers win; detected markers keep their id when a fresh
 * marker of the same kind lands within `tolerance` seconds (closest pairs first).
 */
export function mergeMarkers(
  previous: readonly Marker[],
  fresh: readonly Marker[],
  options: { tolerance?: number } = {},
): MergeResult {
  const tolerance = options.tolerance ?? 0.015;
  // 1 ns slack so a distance equal to the tolerance is not lost to float rounding.
  const near = (a: Marker, b: Marker) => a.kind === b.kind && Math.abs(a.time - b.time) <= tolerance + 1e-9;

  const kept = previous.filter((m) => m.origin !== "detected");
  const detected = previous.filter((m) => m.origin === "detected");
  const candidates = fresh.filter((f) => !kept.some((k) => near(k, f)));

  const pairs: Array<{ p: Marker; f: number; d: number }> = [];
  for (const p of detected) {
    candidates.forEach((f, i) => {
      if (near(p, f)) pairs.push({ p, f: i, d: Math.abs(p.time - f.time) });
    });
  }
  pairs.sort((a, b) => a.d - b.d || a.p.time - b.p.time || compareIds(a.p.id, b.p.id) || a.f - b.f);

  const usedPrev = new Set<Marker>();
  const usedFresh = new Set<number>();
  const result: Marker[] = [...kept];
  for (const { p, f } of pairs) {
    if (usedPrev.has(p) || usedFresh.has(f)) continue;
    usedPrev.add(p);
    usedFresh.add(f);
    result.push(detectedMarker(p.id, candidates[f]!));
  }

  // BigInt keeps very long numeric ids exact (Number would turn them into 1e+21).
  const next = new Map<string, bigint>();
  for (const m of previous) {
    const match = /^([a-z]+)-(\d+)$/.exec(m.id);
    if (match) next.set(match[1]!, maxBig(next.get(match[1]!) ?? 0n, BigInt(match[2]!)));
  }
  const taken = new Set([...previous.map((m) => m.id), ...result.map((m) => m.id)]);
  const added: string[] = [];
  const unmatched = candidates
    .map((f, i) => ({ f, i }))
    .filter(({ i }) => !usedFresh.has(i))
    .sort((a, b) => a.f.time - b.f.time || a.i - b.i);
  for (const { f } of unmatched) {
    const prefix = prefixOf(f.kind);
    let n = next.get(prefix) ?? 0n;
    let id: string;
    do id = `${prefix}-${(++n).toString().padStart(4, "0")}`;
    while (taken.has(id));
    next.set(prefix, n);
    taken.add(id);
    added.push(id);
    result.push(detectedMarker(id, f));
  }

  const removed = sortMarkers(detected.filter((p) => !usedPrev.has(p))).map((m) => m.id);
  return { markers: sortMarkers(result), matched: usedPrev.size, added, removed };
}

function detectedMarker(id: string, from: Marker): Marker {
  const m: Marker = { id, kind: from.kind, time: from.time, strength: from.strength, origin: "detected" };
  if (from.band !== undefined) m.band = from.band;
  return m;
}

function maxBig(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}
