/** Match detections to references within a tolerance (greedy, one-to-one). */
export interface MatchReport {
  precision: number;
  recall: number;
  f1: number;
  matched: number;
  /** Mean signed error detected − reference of matched pairs, seconds. */
  meanError: number;
  meanAbsError: number;
  missed: number[];
  extra: number[];
}

export function matchEvents(detected: readonly number[], reference: readonly number[], tolerance: number): MatchReport {
  const d = [...detected].sort((a, b) => a - b);
  const r = [...reference].sort((a, b) => a - b);
  const usedD = new Set<number>();
  const errors: number[] = [];
  const missed: number[] = [];
  let j = 0;
  for (const ref of r) {
    while (j < d.length && d[j]! < ref - tolerance) j++;
    let best = -1;
    for (let k = j; k < d.length && d[k]! <= ref + tolerance; k++) {
      if (usedD.has(k)) continue;
      if (best < 0 || Math.abs(d[k]! - ref) < Math.abs(d[best]! - ref)) best = k;
    }
    if (best >= 0) {
      usedD.add(best);
      errors.push(d[best]! - ref);
    } else missed.push(ref);
  }
  const extra = d.filter((_, k) => !usedD.has(k));
  const matched = errors.length;
  const precision = d.length ? matched / d.length : 1;
  const recall = r.length ? matched / r.length : 1;
  return {
    precision,
    recall,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    matched,
    meanError: matched ? errors.reduce((a, b) => a + b, 0) / matched : 0,
    meanAbsError: matched ? errors.reduce((a, b) => a + Math.abs(b), 0) / matched : 0,
    missed,
    extra,
  };
}
