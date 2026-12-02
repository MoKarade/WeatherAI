import type { RegionalForecastGridResponse } from '../types/weather';
import type { ViewportBounds } from './mapPreload';

export type PrecipVectorSeverity = 'light' | 'moderate' | 'heavy' | 'storm';

export interface PrecipMotionVector {
  id: string;
  originLat: number;
  originLon: number;
  midLat: number;
  midLon: number;
  destLat: number;
  destLon: number;
  /** True physical advection speed in km/h */
  speedKmh: number;
  /** Projected displacement over the next 30 minutes in km */
  displacementKm30m: number;
  /** Bearing toward which the precipitation cell moves (0° = North, 90° = East) */
  bearingDeg: number;
  /** Human-readable French movement direction (e.g. "NE", "OSO") */
  compassTo: string;
  /** Current precipitation intensity in mm/h */
  intensityMmH: number;
  /** Severity tier */
  severity: PrecipVectorSeverity;
  /** French severity label */
  severityLabel: string;
  /** Display color hex matched to radar intensity ramp */
  color: string;
  /** True when refined using optical-flow correlation between t and t+1h */
  opticalFlowRefined: boolean;
}

export interface PrecipMotionGeoJsonBundle {
  lines: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        id: string;
        speedKmh: number;
        displacementKm30m: number;
        bearingDeg: number;
        compassTo: string;
        intensityMmH: number;
        severity: PrecipVectorSeverity;
        severityLabel: string;
        color: string;
        originLat: number;
        originLon: number;
        destLat: number;
        destLon: number;
        opticalFlowRefined: boolean;
      };
      geometry: {
        type: 'LineString';
        coordinates: Array<[number, number]>;
      };
    }>;
  };
  heads: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        id: string;
        speedKmh: number;
        displacementKm30m: number;
        bearingDeg: number;
        compassTo: string;
        intensityMmH: number;
        severity: PrecipVectorSeverity;
        severityLabel: string;
        color: string;
        originLat: number;
        originLon: number;
        destLat: number;
        destLon: number;
        opticalFlowRefined: boolean;
      };
      geometry: {
        type: 'Point';
        coordinates: [number, number];
      };
    }>;
  };
  vectors: PrecipMotionVector[];
}

const COMPASS_FR = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];

export function bearingToCompassFr(bearingDeg: number): string {
  const norm = ((bearingDeg % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return COMPASS_FR[idx];
}

export function classifyPrecipIntensity(mmH: number): {
  severity: PrecipVectorSeverity;
  label: string;
  color: string;
} {
  if (mmH >= 8) {
    return { severity: 'storm', label: 'Orage intense', color: '#e879f9' };
  }
  if (mmH >= 3) {
    return { severity: 'heavy', label: 'Pluie forte', color: '#f59e0b' };
  }
  if (mmH >= 0.8) {
    return { severity: 'moderate', label: 'Pluie modérée', color: '#22d3ee' };
  }
  return { severity: 'light', label: 'Pluie faible', color: '#60a5fa' };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * Computes mid-tropospheric steering velocity (uKmh east, vKmh north) from 10m wind.
 * Precipitation cells move faster than surface 10m wind (~1.32x steering factor)
 * and veer ~12° clockwise in the Northern Hemisphere (Ekman spiral) / -12° in SH.
 */
export function computeSteeringVelocityKmh(
  windSpeedKmh: number,
  windFromDeg: number,
  latitude: number
): { uKmh: number; vKmh: number } {
  const speed = Number.isFinite(windSpeedKmh) ? Math.max(0, windSpeedKmh) : 0;
  const fromDeg = Number.isFinite(windFromDeg) ? windFromDeg : 270;
  const veeringDeg = latitude >= 0 ? 12 : -12;
  const toDeg = (((fromDeg + 180 + veeringDeg) % 360) + 360) % 360;
  const rad = (toDeg * Math.PI) / 180;
  // Minimum steering speed of 8 km/h when surface wind is calm so fronts still show trajectory
  const steeringSpeed = clamp(speed * 1.32, 6, 130);
  return {
    uKmh: Math.sin(rad) * steeringSpeed,
    vKmh: Math.cos(rad) * steeringSpeed,
  };
}

/**
 * Estimates local precipitation cell translation (uKmh, vKmh) by comparing the 3x3 neighborhood
 * precipitation intensity at step t+1h against step t (lightweight meteorological optical flow).
 */
function estimateOpticalFlowKmh(
  points: RegionalForecastGridResponse['points'],
  stepIdx: number,
  nextStepIdx: number,
  r: number,
  c: number,
  rows: number,
  cols: number
): { uKmh: number; vKmh: number } | null {
  const centerPt = points[r * cols + c];
  if (!centerPt) return null;
  const p0 = centerPt.precipitations?.[stepIdx] ?? 0;
  if (p0 < 0.15) return null;

  const lat0 = centerPt.latitude;
  const lon0 = centerPt.longitude;
  const cosLat = Math.max(0.22, Math.cos((lat0 * Math.PI) / 180));

  let weightSum = 0;
  let sumDxKm = 0;
  let sumDyKm = 0;
  let nextTotal = 0;

  for (let dr = -1; dr <= 1; dr++) {
    const rr = r + dr;
    if (rr < 0 || rr >= rows) continue;
    for (let dc = -1; dc <= 1; dc++) {
      const cc = c + dc;
      if (cc < 0 || cc >= cols) continue;
      const nb = points[rr * cols + cc];
      if (!nb) continue;
      const pNext = nb.precipitations?.[nextStepIdx] ?? 0;
      nextTotal += pNext;
      if (pNext <= 0.08) continue;
      const dyKm = (nb.latitude - lat0) * 111.32;
      let dLon = nb.longitude - lon0;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      const dxKm = dLon * 111.32 * cosLat;
      // Weight favors cells whose intensity matches or intensifies at t+1h
      const w = pNext * (dr === 0 && dc === 0 ? 0.45 : 1.0);
      weightSum += w;
      sumDxKm += dxKm * w;
      sumDyKm += dyKm * w;
    }
  }

  if (weightSum <= 0.12 || nextTotal <= 0.15) return null;
  const uKmh = sumDxKm / weightSum;
  const vKmh = sumDyKm / weightSum;
  const speed = Math.hypot(uKmh, vKmh);
  if (speed < 2 || speed > 150) return null;
  return { uKmh, vKmh };
}

/**
 * Projects a geographic coordinate forward by (uKmh, vKmh) over `minutes` minutes.
 */
export function projectCoordinateForward(
  lat: number,
  lon: number,
  uKmh: number,
  vKmh: number,
  minutes: number
): { lat: number; lon: number } {
  const hours = minutes / 60;
  const dLat = (vKmh * hours) / 111.32;
  const nextLat = clamp(lat + dLat, -84, 84);
  const cosLat = Math.max(0.2, Math.cos((((lat + nextLat) * 0.5) * Math.PI) / 180));
  const dLon = (uKmh * hours) / (111.32 * cosLat);
  return {
    lat: Number(nextLat.toFixed(4)),
    lon: Number(normalizeLon(lon + dLon).toFixed(4)),
  };
}

/**
 * Builds clean, de-cluttered 30-minute precipitation movement vectors (trajectories + arrival heads)
 * from the active regional or global forecast grid.
 */
export function buildPrecipitationMotionVectorsGeoJson(
  grid: RegionalForecastGridResponse | null | undefined,
  stepIndex: number,
  zoom: number,
  bounds?: ViewportBounds | null
): PrecipMotionGeoJsonBundle {
  const empty: PrecipMotionGeoJsonBundle = {
    lines: { type: 'FeatureCollection', features: [] },
    heads: { type: 'FeatureCollection', features: [] },
    vectors: [],
  };
  if (!grid || !grid.points?.length || !grid.times?.length) {
    return empty;
  }

  const rows = grid.rows ?? grid.gridSize;
  const cols = grid.cols ?? grid.gridSize;
  if (rows <= 0 || cols <= 0 || grid.points.length < rows * cols) {
    return empty;
  }

  const safeIdx = clamp(Math.floor(stepIndex), 0, grid.times.length - 1);
  const nextIdx = safeIdx + 1 < grid.times.length ? safeIdx + 1 : -1;

  // Adaptive spatial spacing & max vector count based on zoom for crystal-clear readability
  const minSpacingDeg =
    zoom >= 8.5 ? 0.55 : zoom >= 6.5 ? 1.25 : zoom >= 4.5 ? 2.6 : zoom >= 3.0 ? 5.2 : 9.0;
  const maxVectors = zoom >= 6.5 ? 48 : zoom >= 4.0 ? 40 : 32;
  const minPrecipThreshold = zoom >= 5.5 ? 0.12 : 0.22;

  // Visual exaggeration floor so trajectories remain legible at planetary zoom while keeping true physical metrics in properties
  const minVisualSpanDeg =
    zoom >= 8.5 ? 0.16 : zoom >= 6.5 ? 0.38 : zoom >= 4.5 ? 0.85 : zoom >= 3.0 ? 1.7 : 3.2;
  const maxVisualSpanDeg =
    zoom >= 8.5 ? 1.1 : zoom >= 6.5 ? 2.2 : zoom >= 4.5 ? 4.2 : zoom >= 3.0 ? 6.5 : 10.5;

  interface CandidateCell {
    r: number;
    c: number;
    lat: number;
    lon: number;
    precip: number;
    windSpeed: number;
    windDir: number;
  }

  const candidates: CandidateCell[] = [];
  const latPad = bounds ? Math.max(2, (bounds.north - bounds.south) * 0.15) : 0;
  const lonPad = bounds ? Math.max(3, (bounds.east - bounds.west) * 0.15) : 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const pt = grid.points[r * cols + c];
      if (!pt) continue;
      const p = pt.precipitations?.[safeIdx] ?? 0;
      if (!Number.isFinite(p) || p < minPrecipThreshold) continue;
      const lat = pt.latitude;
      const lon = pt.longitude;
      if (bounds && (lat < bounds.south - latPad || lat > bounds.north + latPad)) continue;
      if (
        bounds &&
        bounds.east - bounds.west < 300 &&
        (lon < bounds.west - lonPad || lon > bounds.east + lonPad)
      ) {
        continue;
      }
      candidates.push({
        r,
        c,
        lat,
        lon,
        precip: p,
        windSpeed: pt.windSpeeds?.[safeIdx] ?? 18,
        windDir: pt.windDirections?.[safeIdx] ?? 260,
      });
    }
  }

  if (candidates.length === 0) return empty;

  // Prioritize strongest storm/rain cores first so thinning always preserves key fronts
  candidates.sort((a, b) => b.precip - a.precip);

  const accepted: Array<{ lat: number; lon: number }> = [];
  const vectors: PrecipMotionVector[] = [];

  for (const cand of candidates) {
    if (vectors.length >= maxVectors) break;

    let tooClose = false;
    for (let i = 0; i < accepted.length; i++) {
      const a = accepted[i];
      const dLat = cand.lat - a.lat;
      const dLon = (cand.lon - a.lon) * Math.max(0.3, Math.cos((cand.lat * Math.PI) / 180));
      if (Math.hypot(dLat, dLon) < minSpacingDeg) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    accepted.push({ lat: cand.lat, lon: cand.lon });

    const steering = computeSteeringVelocityKmh(cand.windSpeed, cand.windDir, cand.lat);
    const optical =
      nextIdx >= 0
        ? estimateOpticalFlowKmh(grid.points, safeIdx, nextIdx, cand.r, cand.c, rows, cols)
        : null;

    const uKmh = optical ? optical.uKmh * 0.55 + steering.uKmh * 0.45 : steering.uKmh;
    const vKmh = optical ? optical.vKmh * 0.55 + steering.vKmh * 0.45 : steering.vKmh;
    const speedKmh = Math.round(clamp(Math.hypot(uKmh, vKmh), 6, 140));
    const displacementKm30m = Number((speedKmh * 0.5).toFixed(1));
    const bearingDeg = Math.round((((Math.atan2(uKmh, vKmh) * 180) / Math.PI) + 360) % 360);
    const compassTo = bearingToCompassFr(bearingDeg);

    // Physical +30 min destination
    const physDest = projectCoordinateForward(cand.lat, cand.lon, uKmh, vKmh, 30);

    // Visual span scaling so the vector arrow is clearly readable at both globe & regional radar zooms
    const physSpanDeg = Math.hypot(
      physDest.lat - cand.lat,
      (physDest.lon - cand.lon) * Math.max(0.25, Math.cos((cand.lat * Math.PI) / 180))
    );
    const desiredSpanDeg = clamp(
      Math.max(physSpanDeg, minVisualSpanDeg * (0.85 + Math.min(1.4, speedKmh / 45) * 0.45)),
      minVisualSpanDeg,
      maxVisualSpanDeg
    );
    const scaleFactor = physSpanDeg > 1e-4 ? desiredSpanDeg / physSpanDeg : 1;

    const uVis = uKmh * scaleFactor;
    const vVis = vKmh * scaleFactor;

    // Slight cyclonic/anticyclonic subtle curvature at +15 min for fluid meteorological look
    const curveAngle = (cand.lat >= 0 ? 5 : -5) * (Math.PI / 180);
    const uMid = uVis * Math.cos(curveAngle) - vVis * Math.sin(curveAngle);
    const vMid = uVis * Math.sin(curveAngle) + vVis * Math.cos(curveAngle);

    const midVis = projectCoordinateForward(cand.lat, cand.lon, uMid, vMid, 15);
    const destVis = projectCoordinateForward(cand.lat, cand.lon, uVis, vVis, 30);

    // Skip antimeridian-crossing arrows to avoid horizontal wrap streaks
    if (Math.abs(destVis.lon - cand.lon) > 45 || Math.abs(midVis.lon - cand.lon) > 30) {
      continue;
    }

    const cls = classifyPrecipIntensity(cand.precip);
    const id = `pv-${cand.r}-${cand.c}`;

    const vec: PrecipMotionVector = {
      id,
      originLat: Number(cand.lat.toFixed(3)),
      originLon: Number(cand.lon.toFixed(3)),
      midLat: midVis.lat,
      midLon: midVis.lon,
      destLat: physDest.lat,
      destLon: physDest.lon,
      speedKmh,
      displacementKm30m,
      bearingDeg,
      compassTo,
      intensityMmH: Number(cand.precip.toFixed(1)),
      severity: cls.severity,
      severityLabel: cls.label,
      color: cls.color,
      opticalFlowRefined: Boolean(optical),
    };
    vectors.push(vec);

    const props = {
      id: vec.id,
      speedKmh: vec.speedKmh,
      displacementKm30m: vec.displacementKm30m,
      bearingDeg: vec.bearingDeg,
      compassTo: vec.compassTo,
      intensityMmH: vec.intensityMmH,
      severity: vec.severity,
      severityLabel: vec.severityLabel,
      color: vec.color,
      originLat: vec.originLat,
      originLon: vec.originLon,
      destLat: vec.destLat,
      destLon: vec.destLon,
      opticalFlowRefined: vec.opticalFlowRefined,
    };

    empty.lines.features.push({
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'LineString',
        coordinates: [
          [cand.lon, cand.lat],
          [midVis.lon, midVis.lat],
          [destVis.lon, destVis.lat],
        ],
      },
    });

    empty.heads.features.push({
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'Point',
        coordinates: [destVis.lon, destVis.lat],
      },
    });
  }

  empty.vectors = vectors;
  return empty;
}
