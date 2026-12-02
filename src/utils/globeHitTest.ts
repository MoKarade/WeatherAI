export type GlobeClickCandidateKind =
  | 'space-3d-anchor'
  | 'orbital-point'
  | 'event-point'
  | 'rogue-wave'
  | 'tide-station'
  | 'ocean-vector'
  | 'ocean-current-line';

export interface GlobeClickCandidate<T = unknown> {
  kind: GlobeClickCandidateKind;
  id: string;
  /** True Euclidean screen-space distance in CSS pixels from click point to rendered item */
  distPx: number;
  /** Maximum clickable radius in CSS pixels for this candidate */
  maxRadiusPx: number;
  payload: T;
}

const KIND_TIEBREAKER_RANK: Record<GlobeClickCandidateKind, number> = {
  'space-3d-anchor': 0,
  'orbital-point': 1,
  'event-point': 2,
  'rogue-wave': 3,
  'tide-station': 4,
  'ocean-vector': 5,
  'ocean-current-line': 6,
};

/**
 * Resolves the exact intended map item from all overlapping 3D WebGL anchors,
 * 2D orbital points, extreme weather/seismic events, and oceanographic layers.
 *
 * Strictly prefers the closest rendered point marker in CSS pixels so clicking
 * a bolide or asteroid NEVER opens a nearby earthquake, fire, or different object.
 * When two point markers sit within 4.5 px of each other, foreground 3D space orbs
 * cleanly win over underlying surface markers.
 */
export function resolveClosestMapClickCandidate<T>(
  candidates: Array<GlobeClickCandidate<T>>
): GlobeClickCandidate<T> | null {
  const valid = candidates.filter(
    (c) => Number.isFinite(c.distPx) && c.distPx >= 0 && c.distPx <= c.maxRadiusPx
  );
  if (valid.length === 0) return null;

  const pointCandidates = valid.filter((c) => c.kind !== 'ocean-current-line');
  const pool = pointCandidates.length > 0 ? pointCandidates : valid;

  pool.sort((a, b) => {
    const delta = a.distPx - b.distPx;
    if (Math.abs(delta) <= 4.5) {
      const rankDiff = KIND_TIEBREAKER_RANK[a.kind] - KIND_TIEBREAKER_RANK[b.kind];
      if (rankDiff !== 0) return rankDiff;
    }
    return delta;
  });

  return pool[0] ?? null;
}
