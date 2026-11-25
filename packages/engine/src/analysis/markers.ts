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
