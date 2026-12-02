/**
 * Pure antimeridian-safe Linear Interpolation (LERP) engine for MapLibre vector
 * geometries: ocean current vector fields and expanding seismic/tsunami shockwaves.
 */
import type { GeoJsonFeatureCollection, GeoJsonLineFeature } from './oceanographyMath';
import type {
  ShockwaveEpicenterFeature,
  ShockwaveFillFeature,
  ShockwaveFrameResult,
  ShockwaveRingLineFeature,
} from './shockwaveAnimation';

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

export function lerpScalar(a: number, b: number, t: number): number {
  const f = clamp01(t);
  return a + (b - a) * f;
}

/**
 * Shortest-arc antimeridian-safe linear interpolation for WGS84 [lon, lat] coordinates.
 */
export function lerpLonLat(
  from: [number, number],
  to: [number, number],
  t: number
): [number, number] {
  const f = clamp01(t);
  let dLon = to[0] - from[0];
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;
  let lon = from[0] + dLon * f;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  const lat = Math.max(-85, Math.min(85, from[1] + (to[1] - from[1]) * f));
  return [Number(lon.toFixed(4)), Number(lat.toFixed(4))];
}

/**
 * Linearly interpolates two polylines or rings vertex-by-vertex.
 * If vertex counts differ, cleanly samples the source array by normalized index.
 */
export function lerpCoordinateList(
  fromCoords: Array<[number, number]>,
  toCoords: Array<[number, number]>,
  t: number
): Array<[number, number]> {
  const f = clamp01(t);
  if (f <= 0.0001 || toCoords.length === 0) return fromCoords;
  if (f >= 0.9999 || fromCoords.length === 0) return toCoords;

  const out: Array<[number, number]> = new Array(toCoords.length);
  const sameLen = fromCoords.length === toCoords.length;
  const fromMax = Math.max(1, fromCoords.length - 1);
  const toMax = Math.max(1, toCoords.length - 1);

  for (let i = 0; i < toCoords.length; i++) {
    const srcIdx = sameLen ? i : Math.round((i / toMax) * fromMax);
    const a = fromCoords[Math.min(fromCoords.length - 1, srcIdx)];
    const b = toCoords[i];
    out[i] = lerpLonLat(a, b, f);
  }
  return out;
}

/**
 * Linearly interpolates ocean current vector arrows (shafts + chevron arrowheads)
 * between two consecutive time/phase snapshots so vector motion glides smoothly
 * instead of jumping discretely between update intervals.
 */
export function lerpOceanCurrentVectors(
  prev: GeoJsonFeatureCollection<GeoJsonLineFeature> | null,
  next: GeoJsonFeatureCollection<GeoJsonLineFeature>,
  t: number
): GeoJsonFeatureCollection<GeoJsonLineFeature> {
  const f = clamp01(t);
  if (!prev || prev.features.length === 0 || f >= 0.999) return next;
  if (f <= 0.001) return prev;

  const prevMap = new Map<string, GeoJsonLineFeature>();
  for (const feat of prev.features) {
    const key = `${String(feat.properties.id ?? '')}::${String(feat.properties.part ?? 'shaft')}`;
    prevMap.set(key, feat);
  }

  const features: GeoJsonLineFeature[] = next.features.map((nf) => {
    const key = `${String(nf.properties.id ?? '')}::${String(nf.properties.part ?? 'shaft')}`;
    const pf = prevMap.get(key);
    if (!pf) return nf;

    const coords = lerpCoordinateList(pf.geometry.coordinates, nf.geometry.coordinates, f);
    // Guard against antimeridian wrap artifacts if an arrow teleports across ±180°
    for (let i = 1; i < coords.length; i++) {
      if (Math.abs(coords[i][0] - coords[i - 1][0]) > 120) {
        return nf;
      }
    }

    const prevW = typeof pf.properties.width === 'number' ? pf.properties.width : undefined;
    const nextW = typeof nf.properties.width === 'number' ? nf.properties.width : undefined;
    const prevSpd = typeof pf.properties.speedMs === 'number' ? pf.properties.speedMs : undefined;
    const nextSpd = typeof nf.properties.speedMs === 'number' ? nf.properties.speedMs : undefined;

    return {
      ...nf,
      properties: {
        ...nf.properties,
        ...(prevW !== undefined && nextW !== undefined
          ? { width: Number(lerpScalar(prevW, nextW, f).toFixed(2)) }
          : {}),
        ...(prevSpd !== undefined && nextSpd !== undefined
          ? { speedMs: Number(lerpScalar(prevSpd, nextSpd, f).toFixed(2)) }
          : {}),
      },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    };
  });

  return { type: 'FeatureCollection', features };
}

/**
 * Linearly interpolates expanding seismic & tsunami shockwave rings, fill polygons,
 * and epicenter pulses between two computed keyframe snapshots (`prevFrame` -> `nextFrame`).
 * Automatically detects ambient cycle wraps (when `next.radiusKm < prev.radiusKm`) and
 * snaps cleanly on wrap-around so rings never implode backward.
 */
export function lerpShockwaveFrames(
  prevFrame: ShockwaveFrameResult | null,
  nextFrame: ShockwaveFrameResult,
  t: number
): ShockwaveFrameResult {
  const f = clamp01(t);
  if (!prevFrame || f >= 0.999) return nextFrame;
  if (f <= 0.001) return prevFrame;

  const prevRingMap = new Map<string, ShockwaveRingLineFeature>();
  for (const r of prevFrame.rings.features) {
    // Distinguish multiple trailing tsunami/seismic rings by burstId + waveType + order bucket
    const baseKey = `${r.properties.burstId}::${r.properties.waveType}`;
    let slot = 0;
    while (prevRingMap.has(`${baseKey}::${slot}`)) slot += 1;
    prevRingMap.set(`${baseKey}::${slot}`, r);
  }

  const seenNextRingSlots = new Map<string, number>();
  const rings: ShockwaveRingLineFeature[] = nextFrame.rings.features.map((nr) => {
    const baseKey = `${nr.properties.burstId}::${nr.properties.waveType}`;
    const slot = seenNextRingSlots.get(baseKey) ?? 0;
    seenNextRingSlots.set(baseKey, slot + 1);
    const pr = prevRingMap.get(`${baseKey}::${slot}`);

    // Do not interpolate backward if ambient shockwave burst wrapped around to radius ~0
    if (!pr || nr.properties.radiusKm < pr.properties.radiusKm - 15) {
      return nr;
    }
    if (pr.geometry.type !== nr.geometry.type) {
      return nr;
    }

    let geometry: ShockwaveRingLineFeature['geometry'];
    if (pr.geometry.type === 'LineString' && nr.geometry.type === 'LineString') {
      geometry = {
        type: 'LineString',
        coordinates: lerpCoordinateList(
          pr.geometry.coordinates as Array<[number, number]>,
          nr.geometry.coordinates as Array<[number, number]>,
          f
        ),
      };
    } else {
      const pSegs = pr.geometry.coordinates as Array<Array<[number, number]>>;
      const nSegs = nr.geometry.coordinates as Array<Array<[number, number]>>;
      if (pSegs.length !== nSegs.length) {
        return nr;
      }
      geometry = {
        type: 'MultiLineString',
        coordinates: nSegs.map((seg, idx) => lerpCoordinateList(pSegs[idx], seg, f)),
      };
    }

    return {
      ...nr,
      properties: {
        ...nr.properties,
        opacity: Number(lerpScalar(pr.properties.opacity, nr.properties.opacity, f).toFixed(3)),
        width: Number(lerpScalar(pr.properties.width, nr.properties.width, f).toFixed(2)),
        radiusKm: Math.round(lerpScalar(pr.properties.radiusKm, nr.properties.radiusKm, f)),
      },
      geometry,
    };
  });

  const prevFillMap = new Map<string, ShockwaveFillFeature>();
  for (const fl of prevFrame.fills.features) {
    prevFillMap.set(fl.properties.burstId, fl);
  }
  const fills: ShockwaveFillFeature[] = nextFrame.fills.features.map((nf) => {
    const pf = prevFillMap.get(nf.properties.burstId);
    if (!pf || pf.geometry.coordinates.length !== 1 || nf.geometry.coordinates.length !== 1) {
      return nf;
    }
    // Check if burst wrapped (opacity jumped up sharply from faded tail)
    if (nf.properties.opacity > pf.properties.opacity + 0.06) {
      return nf;
    }
    return {
      ...nf,
      properties: {
        ...nf.properties,
        opacity: Number(lerpScalar(pf.properties.opacity, nf.properties.opacity, f).toFixed(3)),
      },
      geometry: {
        type: 'Polygon',
        coordinates: [lerpCoordinateList(pf.geometry.coordinates[0], nf.geometry.coordinates[0], f)],
      },
    };
  });

  const prevEpiMap = new Map<string, ShockwaveEpicenterFeature>();
  for (const ep of prevFrame.epicenters.features) {
    prevEpiMap.set(ep.properties.burstId, ep);
  }
  const epicenters: ShockwaveEpicenterFeature[] = nextFrame.epicenters.features.map((ne) => {
    const pe = prevEpiMap.get(ne.properties.burstId);
    if (!pe) return ne;
    return {
      ...ne,
      properties: {
        ...ne.properties,
        pulseRadius: Number(lerpScalar(pe.properties.pulseRadius, ne.properties.pulseRadius, f).toFixed(2)),
        pulseOpacity: Number(lerpScalar(pe.properties.pulseOpacity, ne.properties.pulseOpacity, f).toFixed(3)),
      },
      geometry: {
        type: 'Point',
        coordinates: lerpLonLat(pe.geometry.coordinates, ne.geometry.coordinates, f),
      },
    };
  });

  return {
    rings: { type: 'FeatureCollection', features: rings },
    fills: { type: 'FeatureCollection', features: fills },
    epicenters: { type: 'FeatureCollection', features: epicenters },
    telemetry: nextFrame.telemetry,
  };
}
