import type { NearEarthAsteroid, SpaceWeatherData } from '../types/weather';
import type { GlobeContextCardData } from './globeContextData';

export type SpaceCategoryKey =
  | 'asteroids'
  | 'solarWind'
  | 'magnetosphere'
  | 'iss'
  | 'auroraNorth'
  | 'auroraSouth'
  | 'bolides'
  | 'meteors'
  | 'solar';

export type SpaceCategoryFilters = Record<SpaceCategoryKey, boolean>;

export const DEFAULT_SPACE_CATEGORY_FILTERS: SpaceCategoryFilters = {
  asteroids: true,
  solarWind: true,
  magnetosphere: true,
  iss: true,
  auroraNorth: true,
  auroraSouth: true,
  bolides: true,
  meteors: true,
  solar: true,
};

export interface SpaceCategoryMeta {
  id: SpaceCategoryKey;
  label: string;
  shortLabel: string;
  accentHex: string;
}

export const SPACE_CATEGORY_META: SpaceCategoryMeta[] = [
  { id: 'asteroids', label: 'Astéroïdes & trajectoires 3D', shortLabel: 'Astéroïdes', accentHex: '#fbbf24' },
  { id: 'solarWind', label: 'Particules du vent solaire 3D', shortLabel: 'Vent solaire', accentHex: '#f59e0b' },
  { id: 'magnetosphere', label: 'Magnétosphère, choc & SAA', shortLabel: 'Magnétosphère', accentHex: '#38bdf8' },
  { id: 'iss', label: 'Station Spatiale (ISS)', shortLabel: 'ISS', accentHex: '#60a5fa' },
  { id: 'auroraNorth', label: 'Aurores boréales (Nord)', shortLabel: 'Aurores N', accentHex: '#34d399' },
  { id: 'auroraSouth', label: 'Aurores australes (Sud)', shortLabel: 'Aurores S', accentHex: '#2dd4bf' },
  { id: 'bolides', label: 'Bolides atmosphériques (CNEOS)', shortLabel: 'Bolides', accentHex: '#f97316' },
  { id: 'meteors', label: 'Pluies de météores', shortLabel: 'Météores', accentHex: '#a78bfa' },
  { id: 'solar', label: 'Zénith solaire & radio HF', shortLabel: 'Soleil HF', accentHex: '#fb923c' },
];

export interface SpaceEventFilterItem {
  id: string;
  category: SpaceCategoryKey;
  label: string;
  subtitle: string;
  accentHex: string;
  lat: number;
  lon: number;
  zoom: number;
}

export function hasAnySpaceCategoryActive(filters: SpaceCategoryFilters): boolean {
  return Object.values(filters).some(Boolean);
}

/**
 * Maps any GeoJSON feature property kind/hemisphere/eventId from orbitalSpace.ts / spaceKinematics.ts
 * to its independent user-toggleable SpaceCategoryKey.
 */
export function resolveSpaceFeatureCategory(
  kind: string | undefined,
  hemisphere?: string | undefined,
  eventId?: string | undefined
): SpaceCategoryKey {
  if (!kind && !eventId) return 'solar';
  if (kind?.includes('asteroid') || kind === 'neo') return 'asteroids';
  if (kind?.includes('iss') || eventId === 'iss-live') return 'iss';
  if (kind?.includes('aurora') || eventId === 'aurora-north' || eventId === 'aurora-south') {
    if (hemisphere === 'south' || eventId === 'aurora-south' || kind?.includes('south')) {
      return 'auroraSouth';
    }
    return 'auroraNorth';
  }
  if (kind?.includes('meteor') || eventId?.startsWith('meteor-')) return 'meteors';
  if (kind?.includes('fireball') || kind?.includes('bolide')) return 'bolides';
  if (kind?.includes('solar-wind') || eventId === 'solar-wind-3d') return 'solarWind';
  if (kind?.includes('saa') || kind?.includes('magnet') || eventId === 'saa-zone') return 'magnetosphere';
  return 'solar';
}

export function filterFeatureCollectionBySpaceCategories<
  T extends { properties?: { kind?: string; eventId?: string; id?: string; hemisphere?: string } | null }
>(
  fc: { type: 'FeatureCollection'; features: T[] },
  filters: SpaceCategoryFilters,
  disabledEventIds?: ReadonlySet<string>
): { type: 'FeatureCollection'; features: T[] } {
  return {
    type: 'FeatureCollection',
    features: fc.features.filter((f) => {
      const props = f.properties;
      const kind = typeof props?.kind === 'string' ? props.kind : undefined;
      const hemi = typeof props?.hemisphere === 'string' ? props.hemisphere : undefined;
      const rawEventId = typeof props?.eventId === 'string' ? props.eventId : undefined;
      const cat = resolveSpaceFeatureCategory(kind, hemi, rawEventId);
      if (!filters[cat]) return false;

      if (disabledEventIds && disabledEventIds.size > 0) {
        const eventId =
          rawEventId ??
          (hemi && kind?.includes('aurora')
            ? `aurora-${hemi}`
            : typeof props?.id === 'string'
              ? props.id
              : null);
        if (eventId && disabledEventIds.has(eventId)) return false;
      }
      return true;
    }),
  };
}

/**
 * Interleaved 3D line-segment vertex layout for the WebGL2 `volumetric-space-3d` custom layer:
 * Each vertex has 8 floats:
 * [0..2] x, y, z on elevated MapLibre unit sphere (radius 1.0 = Earth surface)
 * [3]    arcT (0..1 normalized progress along field line / trajectory for animated energy pulse)
 * [4..6] r, g, b linear color (0..1)
 * [7]    kindFlag:
 *        0 = magnetic dipole / magnetotail
 *        1 = asteroid 3D hyperbolic Keplerian arc
 *        2 = ISS 3D orbit
 *        3 = vertical altitude drop-stem / velocity arrow
 *        4 = bow shock shield
 *        5 = aurora curtain
 *        6 = 3D sun-aligned solar wind plasma stream guides
 *        7 = bolide / meteor 3D atmospheric entry trajectory
 */
export const SPACE_3D_FLOATS_PER_VERTEX = 8;

/**
 * Interleaved 3D glowing point layout (GL_POINTS) anchored in planet-fixed 3D space:
 * Used for both animated 3D Solar Wind plasma ions AND true-3D asteroid / ISS / bolide markers!
 * [0..2] x, y, z on MapLibre unit sphere frame
 * [3]    phase (0..1 stream progression or marker pulse)
 * [4..6] r, g, b linear color (0..1)
 * [7]    pointSizePx (base pixel size)
 */
export const SOLAR_PARTICLE_FLOATS_PER_VERTEX = 8;

export interface Space3dAnchor {
  id: string;
  eventId: string;
  kind: 'asteroid' | 'iss' | 'bolide';
  vec3: [number, number, number];
  label: string;
  metricLine: string;
  statusLine: string;
  accentHex: string;
  lat: number;
  lon: number;
  hazardous?: boolean;
  /** Priority for screen-space decluttering (higher = kept first) */
  priority: number;
}

export interface Bolide3dTrajectory {
  /** 3D atmospheric entry points from 135 km thermosphere down to peak detonation altitude */
  entryPts3: Array<[number, number, number]>;
  /** 3D terminal fragmentation wake below airburst */
  tailPts3: Array<[number, number, number]>;
  /** Exact 3D peak detonation / airburst coordinates */
  detPos3: [number, number, number];
  /** Ground point directly beneath detonation */
  groundPos3: [number, number, number];
  /** 3D tangent shockwave ring around airburst altitude */
  shockRing3: Array<[number, number, number]>;
  /** Ground-track corridor [lon, lat] underneath the atmospheric entry path */
  groundTrack: Array<[number, number]>;
  detAltKm: number;
  entryAltKm: number;
  azimuthDeg: number;
  /** Entry elevation angle above local horizon (degrees) */
  entryAngleDeg: number;
  /** True when trajectory was reconstructed directly from NASA CNEOS 3D (vx, vy, vz) velocity vector */
  hasRealVelocityVector: boolean;
}

export interface HoveredBolide3dGeometry {
  bolideId: string;
  vertices: Float32Array;
  vertexCount: number;
  /** Ordered 3D entry curve from thermosphere (0) -> peak detonation (1) for live animated fireball head */
  entryPts3: Array<[number, number, number]>;
  detPos3: [number, number, number];
  traj: Bolide3dTrajectory;
}

export interface Space3dLineGeometry {
  vertices: Float32Array;
  vertexCount: number;
  segmentCount: number;
  /** True 3D planet-anchored solar wind plasma stream curves sampled for animated GPU particles */
  solarStreams: Array<{
    pts: Array<[number, number, number]>;
    speedFactor: number;
    phaseOffset: number;
    isCusp: boolean;
  }>;
  /** True 3D glowing nucleus/craft markers (asteroids at exact current 3D position, ISS, bolides) */
  objectMarkers: Float32Array;
  objectMarkerCount: number;
  /** Live 3D anchors projected directly to screen space for zero-lag asteroid/bolide/ISS detail callouts */
  anchors: Space3dAnchor[];
}

export interface KeplerianFlybyPoint {
  lat: number;
  lon: number;
  radiusKm: number;
  altitudeKm: number;
  visualR: number;
  vec3: [number, number, number];
  trueAnomalyRad: number;
  timeOffsetSec: number;
}

export interface KeplerianFlybyState {
  neoId: string;
  eccentricity: number;
  deflectionDeg: number;
  perigeeRadiusKm: number;
  perigeeAltitudeKm: number;
  perigeeVisualR: number;
  perigeeVec3: [number, number, number];
  perigeeLat: number;
  perigeeLon: number;
  /** Real instantaneous state at `referenceTimeMs` */
  currentTimeOffsetSec: number;
  currentRadiusKm: number;
  currentAltitudeKm: number;
  currentDistanceLd: number;
  currentSpeedKms: number;
  currentLat: number;
  currentLon: number;
  currentVisualR: number;
  currentVec3: [number, number, number];
  currentVelUnit3: [number, number, number];
  currentStatusLabel: string;
  points: KeplerianFlybyPoint[];
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371.0;
const LUNAR_DISTANCE_KM = 384_400.0;
const EARTH_MU_KM3_S2 = 398_600.4418;
const EARTH_ROT_DEG_PER_SEC = 360 / 86164.0905;
const ISS_ORBITAL_PERIOD_SEC = 92.68 * 60;

function normalizeLonDeg(lon: number): number {
  let x = (((lon + 180) % 360) + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

function hashDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalize3(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(
  a: [number, number, number],
  b: [number, number, number]
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Converts geodetic (latDeg, lonDeg) + radial factor (1.0 = Earth surface) into MapLibre's
 * native unit-sphere coordinate frame (matching COMMON_VERTEX_SHADER in globeVolumetricLayers.ts).
 */
export function latLonRadiusToGlobeVec3(
  latDeg: number,
  lonDeg: number,
  radiusFactor: number
): [number, number, number] {
  const lat = Math.max(-89.5, Math.min(89.5, latDeg)) * DEG2RAD;
  const lon = lonDeg * DEG2RAD;
  const cosLat = Math.cos(lat);
  return [
    Math.sin(lon) * cosLat * radiusFactor,
    Math.sin(lat) * radiusFactor,
    Math.cos(lon) * cosLat * radiusFactor,
  ];
}

export function globeVec3ToLatLon(v: [number, number, number]): { lat: number; lon: number } {
  const n = normalize3(v);
  const lat = Math.asin(Math.max(-1, Math.min(1, n[1]))) * RAD2DEG;
  const lon = Math.atan2(n[0], n[2]) * RAD2DEG;
  return { lat, lon: normalizeLonDeg(lon) };
}

/**
 * Strictly monotonic, physically calibrated radial mapping from real altitude above Earth (km)
 * to 3D Globe unit-sphere radius (1.0 = Earth surface):
 *  - Bolide detonation (35 km)  -> 1.012 R_E
 *  - Mesosphere entry (120 km)  -> 1.032 R_E
 *  - ISS LEO (420 km)           -> 1.072 R_E (~exact scale 1 + 420/6371 = 1.066)
 *  - Geostationary (35,786 km)  -> 1.33 R_E
 *  - 0.5 LD (192,200 km)        -> 1.62 R_E
 *  - 1.0 LD (384,400 km)        -> 1.75 R_E
 *  - 5.0 LD (1,922,000 km)      -> 2.05 R_E
 *  - 15.0 LD (5,766,000 km)     -> 2.26 R_E
 */
export function altitudeKmToGlobeR(altitudeKm: number): number {
  const h = Math.max(0, altitudeKm);
  if (h <= 1_200) {
    return 1.004 + (h / 1_200) * 0.116;
  }
  const deepR = 1.12 + Math.log10(1 + (h - 1_200) / 14_500) * 0.44;
  return Math.min(2.42, deepR);
}

/**
 * Solves hyperbolic Kepler's equation  e * sinh(H) - H = M_h  via Newton-Raphson.
 */
function solveHyperbolicKepler(e: number, mh: number): number {
  if (Math.abs(mh) < 1e-10) return 0;
  const sign = mh >= 0 ? 1 : -1;
  const absM = Math.abs(mh);
  // Accurate asymptotic initial guess
  let h = absM < 1 ? absM / Math.max(0.2, e - 1) : Math.asinh(absM / e);
  for (let iter = 0; iter < 8; iter++) {
    const sh = Math.sinh(h);
    const ch = Math.cosh(h);
    const f = e * sh - h - absM;
    const fp = e * ch - 1;
    if (Math.abs(fp) < 1e-9) break;
    const step = f / fp;
    h -= step;
    if (Math.abs(step) < 1e-7) break;
  }
  return sign * h;
}

function formatRelativeApproachFr(dtSec: number): string {
  const absMin = Math.round(Math.abs(dtSec) / 60);
  if (absMin < 15) return 'Au périgée maintenant';
  const days = Math.floor(absMin / 1440);
  const hours = Math.floor((absMin % 1440) / 60);
  const mins = absMin % 60;
  const span =
    days > 0
      ? `${days} j ${hours} h`
      : hours > 0
        ? `${hours} h ${String(mins).padStart(2, '0')} min`
        : `${mins} min`;
  return dtSec < 0 ? `Périgée dans ${span}` : `Passé il y a ${span}`;
}

/**
 * Computes a TRUE 3D inertial Keplerian hyperbolic flyby trajectory around Earth:
 *   e = 1 + (r_p * v_inf^2) / mu_Earth
 *   r(nu) = r_p * (1 + e) / (1 + e * cos(nu))
 *   M_h = n_h * (t - t_perigee) = e * sinh(H) - H
 *   v(r) = sqrt(v_inf^2 + 2 * mu_Earth / r)   (vis-viva equation)
 *
 * Unlike distorted Earth-rotating spirals, every asteroid moves along a smooth, physically
 * realistic 3D hyperbolic path in Earth-centered inertial space with exact perigee altitude,
 * exact instantaneous orbital speed, and exact current 3D position at `referenceTimeMs`!
 */
export function computeKeplerianFlybyState(
  neo: Pick<
    NearEarthAsteroid,
    'id' | 'subEarthLat' | 'subEarthLon' | 'distanceKm' | 'distanceLd' | 'velocityKms' | 'closeApproachUtc'
  >,
  referenceTimeMs: number = Date.now(),
  steps = 44
): KeplerianFlybyState {
  const perigeeAltKm = Math.max(2_500, neo.distanceKm || neo.distanceLd * LUNAR_DISTANCE_KM || LUNAR_DISTANCE_KM);
  const rpKm = EARTH_RADIUS_KM + perigeeAltKm;
  const vInf = Math.max(2.0, Math.min(68.0, neo.velocityKms || 12.5));
  const eccentricity = 1 + (rpKm * vInf * vInf) / EARTH_MU_KM3_S2;
  const semiLatusP = rpKm * (1 + eccentricity);
  const aAbsKm = EARTH_MU_KM3_S2 / (vInf * vInf); // |a| = mu / v_inf^2
  const meanMotion = Math.sqrt(EARTH_MU_KM3_S2 / Math.pow(aAbsKm, 3));
  const deflectionDeg = 2 * Math.asin(Math.min(1, 1 / eccentricity)) * RAD2DEG;

  // Perigee unit vector P pointing from Earth's center directly above (subEarthLat, subEarthLon)
  const pHat = latLonRadiusToGlobeVec3(neo.subEarthLat, neo.subEarthLon, 1.0);

  // Build clean ecliptic-aligned orbital plane (prograde ecliptic tangent + small realistic inclination)
  const eclipticPole = normalize3([0, Math.cos(23.44 * DEG2RAD), -Math.sin(23.44 * DEG2RAD)]);
  let prograde = cross3(eclipticPole, pHat);
  if (Math.hypot(prograde[0], prograde[1], prograde[2]) < 0.15) {
    prograde = cross3([1, 0, 0], pHat);
  }
  const baseTangent = normalize3(prograde);
  const perpTangent = normalize3(cross3(pHat, baseTangent));

  // Small deterministic ecliptic inclination tilt (-24° .. +24°), NEVER wild erratic loops
  const seed = hashDeterministic(neo.id);
  const tiltDeg = ((seed % 49) - 24);
  const tiltRad = tiltDeg * DEG2RAD;
  const qHat = normalize3([
    baseTangent[0] * Math.cos(tiltRad) + perpTangent[0] * Math.sin(tiltRad),
    baseTangent[1] * Math.cos(tiltRad) + perpTangent[1] * Math.sin(tiltRad),
    baseTangent[2] * Math.cos(tiltRad) + perpTangent[2] * Math.sin(tiltRad),
  ]);

  const nuAsymptote = Math.acos(Math.max(-0.999999, -1 / eccentricity));
  const nuSweepMax = Math.min(1.18, nuAsymptote * 0.78);

  const evalPointAtNu = (nu: number, timeOffsetSec: number): KeplerianFlybyPoint => {
    const denom = Math.max(0.12, 1 + eccentricity * Math.cos(nu));
    const rKm = semiLatusP / denom;
    const altKm = Math.max(1_000, rKm - EARTH_RADIUS_KM);
    const dir = normalize3([
      pHat[0] * Math.cos(nu) + qHat[0] * Math.sin(nu),
      pHat[1] * Math.cos(nu) + qHat[1] * Math.sin(nu),
      pHat[2] * Math.cos(nu) + qHat[2] * Math.sin(nu),
    ]);
    const visualR = altitudeKmToGlobeR(altKm);
    const vec3: [number, number, number] = [
      dir[0] * visualR,
      dir[1] * visualR,
      dir[2] * visualR,
    ];
    const geo = globeVec3ToLatLon(dir);
    return {
      lat: Number(geo.lat.toFixed(2)),
      lon: Number(geo.lon.toFixed(2)),
      radiusKm: Math.round(rKm),
      altitudeKm: Math.round(altKm),
      visualR: Number(visualR.toFixed(4)),
      vec3,
      trueAnomalyRad: nu,
      timeOffsetSec: Math.round(timeOffsetSec),
    };
  };

  // Sample smooth symmetric 3D hyperbolic trajectory around perigee
  const points: KeplerianFlybyPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = (i / steps) * 2 - 1; // -1 .. 0 (perigee) .. +1
    const nu = u * nuSweepMax;
    // Exact elapsed time via hyperbolic anomaly H from true anomaly nu
    const tanHalfNu = Math.tan(nu * 0.5);
    const factor = Math.sqrt(Math.max(0, (eccentricity - 1) / (eccentricity + 1)));
    const tanhHalfH = Math.max(-0.9999, Math.min(0.9999, tanHalfNu * factor));
    const hVal = 2 * Math.atanh(tanhHalfH);
    const tSec = (eccentricity * Math.sinh(hVal) - hVal) / meanMotion;
    points.push(evalPointAtNu(nu, tSec));
  }

  // Compute EXACT current physical position, altitude, and vis-viva velocity at referenceTimeMs
  const caParsed = Date.parse(neo.closeApproachUtc);
  const dtSec = Number.isFinite(caParsed) ? (referenceTimeMs - caParsed) / 1000 : 0;
  const mh = meanMotion * dtSec;
  const hCurrent = solveHyperbolicKepler(eccentricity, mh);
  const coshH = Math.cosh(hCurrent);
  const sinhH = Math.sinh(hCurrent);
  const currentRadiusKm = Math.max(rpKm, aAbsKm * (eccentricity * coshH - 1));
  const currentAltitudeKm = Math.max(perigeeAltKm, currentRadiusKm - EARTH_RADIUS_KM);
  const currentDistanceLd = currentAltitudeKm / LUNAR_DISTANCE_KM;
  const currentSpeedKms = Math.sqrt(vInf * vInf + (2 * EARTH_MU_KM3_S2) / Math.max(EARTH_RADIUS_KM + 500, currentRadiusKm));

  const cosNuRaw = (eccentricity - coshH) / Math.max(1e-6, eccentricity * coshH - 1);
  const sinNuRaw = (Math.sqrt(Math.max(0, eccentricity * eccentricity - 1)) * sinhH) / Math.max(1e-6, eccentricity * coshH - 1);
  const nuExact = Math.atan2(sinNuRaw, cosNuRaw);

  // Clamp visual marker strictly along the displayed hyperbolic arc so even asteroids 2–5 days away
  // sit visibly on their inbound/outbound hyperbolic branch while showing their exact live telemetry!
  const nuVisual = Math.max(-nuSweepMax * 0.94, Math.min(nuSweepMax * 0.94, nuExact));
  const visPt = evalPointAtNu(nuVisual, dtSec);

  // Exact instantaneous velocity direction along hyperbola: d/dnu (r cos nu P + r sin nu Q)
  const vxP = -Math.sin(nuVisual);
  const vxQ = eccentricity + Math.cos(nuVisual);
  const currentVelUnit3 = normalize3([
    pHat[0] * vxP + qHat[0] * vxQ,
    pHat[1] * vxP + qHat[1] * vxQ,
    pHat[2] * vxP + qHat[2] * vxQ,
  ]);

  const perigeePt = evalPointAtNu(0, 0);

  return {
    neoId: neo.id,
    eccentricity: Number(eccentricity.toFixed(2)),
    deflectionDeg: Number(deflectionDeg.toFixed(2)),
    perigeeRadiusKm: Math.round(rpKm),
    perigeeAltitudeKm: Math.round(perigeeAltKm),
    perigeeVisualR: perigeePt.visualR,
    perigeeVec3: perigeePt.vec3,
    perigeeLat: perigeePt.lat,
    perigeeLon: perigeePt.lon,
    currentTimeOffsetSec: Math.round(dtSec),
    currentRadiusKm: Math.round(currentRadiusKm),
    currentAltitudeKm: Math.round(currentAltitudeKm),
    currentDistanceLd: Number(currentDistanceLd.toFixed(2)),
    currentSpeedKms: Number(currentSpeedKms.toFixed(2)),
    currentLat: visPt.lat,
    currentLon: visPt.lon,
    currentVisualR: visPt.visualR,
    currentVec3: visPt.vec3,
    currentVelUnit3,
    currentStatusLabel: formatRelativeApproachFr(dtSec),
    points,
  };
}

/**
 * Convenience wrapper returning the sampled Keplerian trajectory points (backward-compatible).
 */
export function computeKeplerianFlybyTrajectory(
  neo: Pick<
    NearEarthAsteroid,
    'id' | 'subEarthLat' | 'subEarthLon' | 'distanceKm' | 'distanceLd' | 'velocityKms'
  > & { closeApproachUtc?: string },
  steps = 40
): KeplerianFlybyPoint[] {
  return computeKeplerianFlybyState(
    { ...neo, closeApproachUtc: neo.closeApproachUtc ?? new Date().toISOString() },
    Date.now(),
    steps
  ).points;
}

/**
 * Splits a Keplerian trajectory's [lon, lat] ground track cleanly at the +-180° antimeridian.
 */
export function keplerianTrackToMultiLine(
  pts: KeplerianFlybyPoint[]
): Array<Array<[number, number]>> {
  const segments: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    const coord: [number, number] = [pts[i].lon, pts[i].lat];
    if (current.length > 0 && Math.abs(coord[0] - current[current.length - 1][0]) > 170) {
      if (current.length > 1) segments.push(current);
      current = [coord];
    } else {
      current.push(coord);
    }
  }
  if (current.length > 1) segments.push(current);
  return segments;
}

/**
 * Computes the live ISS 3D orbital state propagated cleanly to `referenceTimeMs`
 * along its true 51.64° inclined LEO circular orbit (period 92.68 min).
 */
export function computeIss3dOrbitState(
  iss: NonNullable<SpaceWeatherData['iss']>,
  referenceTimeMs: number = Date.now(),
  steps = 72
): {
  currentLat: number;
  currentLon: number;
  currentAltKm: number;
  currentVisualR: number;
  currentVec3: [number, number, number];
  orbitPts3: Array<[number, number, number]>;
} {
  const incRad = 51.64 * DEG2RAD;
  const altKm = Math.max(350, Math.min(460, iss.altitudeKm || 420));
  const visualR = altitudeKmToGlobeR(altKm);

  const issTs = Date.parse(iss.timestampUtc);
  const dtSec = Number.isFinite(issTs) ? Math.max(-72 * 3600, Math.min(72 * 3600, (referenceTimeMs - issTs) / 1000)) : 0;

  // Orbital phase u0 at iss.timestampUtc (ascending branch sin(u0) = sin(lat)/sin(inc))
  const sinLat = Math.sin(Math.max(-51.6, Math.min(51.6, iss.latitude)) * DEG2RAD);
  const sinU0 = Math.max(-1, Math.min(1, sinLat / Math.sin(incRad)));
  const u0 = Math.asin(sinU0);
  // Ascending node longitude Omega0 so that at u = u0, lon = iss.longitude
  const relLon0 = Math.atan2(Math.sin(u0) * Math.cos(incRad), Math.cos(u0)) * RAD2DEG;
  const omega0Deg = normalizeLonDeg(iss.longitude - relLon0);

  const omegaOrb = (2 * Math.PI) / ISS_ORBITAL_PERIOD_SEC;
  const uNow = u0 + omegaOrb * dtSec;
  const omegaNowDeg = normalizeLonDeg(omega0Deg - EARTH_ROT_DEG_PER_SEC * dtSec);

  const evalOrbitAtU = (u: number, omegaDeg: number): { lat: number; lon: number; vec3: [number, number, number] } => {
    const lat = Math.asin(Math.max(-1, Math.min(1, Math.sin(incRad) * Math.sin(u)))) * RAD2DEG;
    const relLon = Math.atan2(Math.sin(u) * Math.cos(incRad), Math.cos(u)) * RAD2DEG;
    const lon = normalizeLonDeg(omegaDeg + relLon);
    return { lat, lon, vec3: latLonRadiusToGlobeVec3(lat, lon, visualR) };
  };

  const nowPos = evalOrbitAtU(uNow, omegaNowDeg);

  // Build exact closed 3D orbital ring in inertial plane passing strictly through nowPos!
  const orbitPts3: Array<[number, number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const u = uNow + (i / steps) * Math.PI * 2;
    orbitPts3.push(evalOrbitAtU(u, omegaNowDeg).vec3);
  }

  return {
    currentLat: Number(nowPos.lat.toFixed(2)),
    currentLon: Number(nowPos.lon.toFixed(2)),
    currentAltKm: Math.round(altKm),
    currentVisualR: visualR,
    currentVec3: nowPos.vec3,
    orbitPts3,
  };
}

/**
 * Reconstructs the real 3D atmospheric entry trajectory for a NASA CNEOS bolide:
 * - Uses true NASA CNEOS Earth-fixed geocentric velocity vector (vx, vy, vz) when available
 *   to compute the real incoming radiant azimuth, entry elevation angle, and curved ballistic arc
 *   from 135 km thermosphere down to the exact peak airburst altitude (zero artificial arrows).
 * - Includes luminous terminal fragmentation wake, tangent airburst shockwave ring, and ground track.
 */
export function computeBolide3dTrajectory(
  fb: NonNullable<SpaceWeatherData['fireballs']>[number],
  steps = 24
): Bolide3dTrajectory {
  const seed = hashDeterministic(fb.id);
  const entryAltKm = 135;
  const detAltKm = Math.max(15, Math.min(80, fb.altitudeKm ?? 34));

  // Visual radial height cleanly above cloud deck while preserving monotonic physical altitudes
  const detR = altitudeKmToGlobeR(detAltKm) + 0.016;
  const entryR = altitudeKmToGlobeR(entryAltKm) + 0.088;
  const tailEndR = Math.max(1.005, detR - 0.008);

  const detPos3 = latLonRadiusToGlobeVec3(fb.latitude, fb.longitude, detR);
  const groundPos3 = latLonRadiusToGlobeVec3(fb.latitude, fb.longitude, 1.002);
  const localUp = normalize3(detPos3);
  const worldUp: [number, number, number] = Math.abs(localUp[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
  const east = normalize3(cross3(worldUp, localUp));
  const north = normalize3(cross3(localUp, east));

  // Reconstruct true incoming direction from NASA CNEOS ECEF (vx, vy, vz) -> MapLibre Globe [vy, vz, vx]
  let backDir: [number, number, number];
  let entryAngleDeg: number;
  let azimuthDeg: number;
  let hasRealVelocityVector = false;

  const hasVec =
    fb.vx !== null &&
    fb.vx !== undefined &&
    fb.vy !== null &&
    fb.vy !== undefined &&
    fb.vz !== null &&
    fb.vz !== undefined &&
    Number.isFinite(fb.vx) &&
    Number.isFinite(fb.vy) &&
    Number.isFinite(fb.vz) &&
    Math.hypot(fb.vx, fb.vy, fb.vz) > 1.0;

  if (hasVec) {
    // Incoming radiant points strictly opposite to velocity vector
    const radiantGlobe = normalize3([-(fb.vy as number), -(fb.vz as number), -(fb.vx as number)]);
    const upComp = dot3(radiantGlobe, localUp);
    const horizVec: [number, number, number] = [
      radiantGlobe[0] - localUp[0] * upComp,
      radiantGlobe[1] - localUp[1] * upComp,
      radiantGlobe[2] - localUp[2] * upComp,
    ];
    const horizLen = Math.hypot(horizVec[0], horizVec[1], horizVec[2]);
    if (horizLen > 0.08) {
      hasRealVelocityVector = true;
      backDir = [horizVec[0] / horizLen, horizVec[1] / horizLen, horizVec[2] / horizLen];
      const eDot = dot3(backDir, east);
      const nDot = dot3(backDir, north);
      azimuthDeg = Math.round(((Math.atan2(eDot, nDot) * RAD2DEG) + 360) % 360);
      entryAngleDeg = Math.round(
        Math.max(14, Math.min(78, Math.asin(Math.max(0.22, Math.min(0.96, Math.abs(upComp)))) * RAD2DEG))
      );
    } else {
      const az = (seed % 360) * DEG2RAD;
      azimuthDeg = seed % 360;
      entryAngleDeg = 68;
      backDir = [
        east[0] * Math.sin(az) + north[0] * Math.cos(az),
        east[1] * Math.sin(az) + north[1] * Math.cos(az),
        east[2] * Math.sin(az) + north[2] * Math.cos(az),
      ];
    }
  } else {
    azimuthDeg = seed % 360;
    const az = azimuthDeg * DEG2RAD;
    entryAngleDeg = 26 + ((seed >> 4) % 28);
    backDir = [
      east[0] * Math.sin(az) + north[0] * Math.cos(az),
      east[1] * Math.sin(az) + north[1] * Math.cos(az),
      east[2] * Math.sin(az) + north[2] * Math.cos(az),
    ];
  }

  // Horizontal entry corridor length driven physically by entry elevation angle (shallower angle = longer grazing path!)
  const tanAngle = Math.tan(Math.max(16, Math.min(72, entryAngleDeg)) * DEG2RAD);
  const physicalGroundKm = Math.max(240, Math.min(920, ((entryAltKm - detAltKm) / tanAngle) * 3.1));
  const corridorRad = (physicalGroundKm / EARTH_RADIUS_KM);

  const entryPts3: Array<[number, number, number]> = [];
  const groundTrack: Array<[number, number]> = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps; // 0 = 135 km thermosphere entry, 1 = peak detonation altitude
    const angBack = (1 - u) * corridorRad;
    const cA = Math.cos(angBack);
    const sA = Math.sin(angBack);
    const unitDir: [number, number, number] = [
      localUp[0] * cA + backDir[0] * sA,
      localUp[1] * cA + backDir[1] * sA,
      localUp[2] * cA + backDir[2] * sA,
    ];
    // Smooth ballistic gravity/drag curvature (slightly convex atmospheric deceleration profile)
    const r = entryR * (1 - u) + detR * u + Math.sin(u * Math.PI) * 0.007;
    entryPts3.push([unitDir[0] * r, unitDir[1] * r, unitDir[2] * r]);
    const geo = globeVec3ToLatLon(unitDir);
    groundTrack.push([Number(geo.lon.toFixed(2)), Number(geo.lat.toFixed(2))]);
  }

  // Subtle terminal fragmentation wake continuing naturally along trajectory past peak ablation
  const tailPts3: Array<[number, number, number]> = [detPos3];
  const tailRad = corridorRad * 0.14;
  for (let i = 1; i <= 4; i++) {
    const u = i / 4;
    const angFwd = -u * tailRad;
    const cA = Math.cos(angFwd);
    const sA = Math.sin(angFwd);
    const unitDir: [number, number, number] = [
      localUp[0] * cA + backDir[0] * sA,
      localUp[1] * cA + backDir[1] * sA,
      localUp[2] * cA + backDir[2] * sA,
    ];
    const r = detR * (1 - u) + tailEndR * u;
    tailPts3.push([unitDir[0] * r, unitDir[1] * r, unitDir[2] * r]);
  }

  // Concentric 3D airburst shockwave ring tangent to Earth at detonation altitude
  const shockRing3: Array<[number, number, number]> = [];
  const shockRadius = 0.018 + Math.min(0.022, Math.log10(1 + Math.max(0.05, fb.energyKt) * 10) * 0.013);
  const ringSegs = 24;
  for (let i = 0; i <= ringSegs; i++) {
    const theta = (i / ringSegs) * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    shockRing3.push([
      detPos3[0] + (east[0] * ct + north[0] * st) * shockRadius,
      detPos3[1] + (east[1] * ct + north[1] * st) * shockRadius,
      detPos3[2] + (east[2] * ct + north[2] * st) * shockRadius,
    ]);
  }

  return {
    entryPts3,
    tailPts3,
    detPos3,
    groundPos3,
    shockRing3,
    groundTrack,
    detAltKm: Math.round(detAltKm),
    entryAltKm,
    azimuthDeg,
    entryAngleDeg,
    hasRealVelocityVector,
  };
}

/**
 * Builds rich, physically authentic 3D atmospheric entry geometry for a hovered/selected NASA CNEOS bolide:
 * - 4-stage thermal plasma entry curve (ionized cyan-white thermosphere -> white-gold mesosphere ->
 *   blazing amber-orange ablation peak -> crimson fragmentation dark-flight wake)
 * - Dual volumetric ionization sheath ribbons along peak heating zone
 * - Earth surface ground-track footprint + subtle 100 km / peak altitude reference drops
 * - Dual concentric 3D airburst shockwave rings tangent to Earth at peak detonation altitude
 */
export function buildHoveredBolide3dGeometry(
  fb: NonNullable<SpaceWeatherData['fireballs']>[number]
): HoveredBolide3dGeometry {
  const traj = computeBolide3dTrajectory(fb, 32);
  const out: number[] = [];
  const pts = traj.entryPts3;
  const n = pts.length;

  // 4-stage thermal plasma gradient along ballistic entry curve (135 km -> peak airburst)
  const s1 = Math.max(2, Math.floor(n * 0.28)); // 135 -> ~102 km: ionized hypersonic entry
  const s2 = Math.max(s1 + 2, Math.floor(n * 0.58)); // ~102 -> ~68 km: white-gold plasma heating
  const s3 = Math.max(s2 + 2, Math.floor(n * 0.84)); // ~68 -> peak: intense solar-orange ablation

  pushPolylineSegments(out, pts.slice(0, s1 + 1), [0.64, 0.88, 1.0], 7);
  pushPolylineSegments(out, pts.slice(s1, s2 + 1), [1.0, 0.94, 0.72], 7);
  pushPolylineSegments(out, pts.slice(s2, s3 + 1), [1.0, 0.66, 0.22], 7);
  pushPolylineSegments(out, pts.slice(s3), [1.0, 0.36, 0.14], 7);

  // Dual volumetric plasma ionization halo ribbons enveloping the peak ablation corridor
  const peakSlice = pts.slice(Math.max(0, s1 - 1));
  const upperSheath: Array<[number, number, number]> = peakSlice.map(([x, y, z]) => [
    x * 1.0038,
    y * 1.0038,
    z * 1.0038,
  ]);
  const lowerSheath: Array<[number, number, number]> = peakSlice.map(([x, y, z]) => [
    x * 0.9968,
    y * 0.9968,
    z * 0.9968,
  ]);
  pushPolylineSegments(out, upperSheath, [1.0, 0.92, 0.62], 7);
  pushPolylineSegments(out, lowerSheath, [1.0, 0.52, 0.22], 7);

  // True Earth-surface ground-track shadow directly beneath the 3D atmospheric entry curve
  const surfaceTrack3: Array<[number, number, number]> = pts.map(([x, y, z]) => {
    const r = Math.hypot(x, y, z) || 1;
    const s = 1.0022 / r;
    return [x * s, y * s, z * s];
  });
  pushPolylineSegments(out, surfaceTrack3, [0.95, 0.68, 0.34], 7);

  // 2 subtle vertical altitude reference drops (thermospheric entry & peak detonation) for instant 3D depth perception
  const entryPt = pts[0];
  const entrySurf = surfaceTrack3[0];
  if (entryPt && entrySurf) {
    pushPolylineSegments(out, [entryPt, entrySurf], [0.58, 0.82, 0.98], 7);
  }
  pushPolylineSegments(out, [traj.detPos3, traj.groundPos3], [1.0, 0.64, 0.28], 7);

  // Terminal dark-flight fragmentation trail continuing past peak airburst
  pushPolylineSegments(out, traj.tailPts3, [0.98, 0.28, 0.16], 7);

  // Dual concentric 3D airburst shockwave rings (bright inner core + wider infrasound blast wave)
  pushPolylineSegments(out, traj.shockRing3, [1.0, 0.82, 0.42], 7);
  const outerRing3: Array<[number, number, number]> = traj.shockRing3.map(([x, y, z]) => [
    traj.detPos3[0] + (x - traj.detPos3[0]) * 1.75,
    traj.detPos3[1] + (y - traj.detPos3[1]) * 1.75,
    traj.detPos3[2] + (z - traj.detPos3[2]) * 1.75,
  ]);
  pushPolylineSegments(out, outerRing3, [1.0, 0.48, 0.20], 7);

  const vertices = new Float32Array(out);
  return {
    bolideId: fb.id,
    vertices,
    vertexCount: vertices.length / SPACE_3D_FLOATS_PER_VERTEX,
    entryPts3: traj.entryPts3,
    detPos3: traj.detPos3,
    traj,
  };
}

/**
 * Projects a 3D point on MapLibre's elevated globe unit-sphere frame into CSS pixel coordinates
 * using the exact column-major `mainMatrix` and `clippingPlane` from MapLibre's custom layer render pass.
 * Returns `null` when the point is occluded behind Earth's solid globe or outside the viewport.
 */
export function projectGlobeVec3ToScreen(
  vec3: [number, number, number],
  mainMatrix: ArrayLike<number>,
  clippingPlane: ArrayLike<number>,
  viewportWidth: number,
  viewportHeight: number
): { x: number; y: number } | null {
  if (viewportWidth <= 0 || viewportHeight <= 0 || mainMatrix.length < 16) return null;
  const [x, y, z] = vec3;
  const r = Math.hypot(x, y, z);
  const cpX = clippingPlane[0] ?? 0;
  const cpY = clippingPlane[1] ?? 0;
  const cpZ = clippingPlane[2] ?? 1;
  const cpW = clippingPlane[3] ?? 0;
  const hDot = x * cpX + y * cpY + z * cpZ + cpW;

  if (r <= 1.08 && hDot < -0.02) {
    return null;
  }
  if (r > 1.08 && hDot < -0.02) {
    const nLen = Math.hypot(cpX, cpY, cpZ) || 1;
    const axisDot = (x * cpX + y * cpY + z * cpZ) / nLen;
    if (axisDot < 0) {
      const perpSq = Math.max(0, r * r - axisDot * axisDot);
      if (perpSq < 0.96) return null;
    }
  }

  const cx = mainMatrix[0] * x + mainMatrix[4] * y + mainMatrix[8] * z + mainMatrix[12];
  const cy = mainMatrix[1] * x + mainMatrix[5] * y + mainMatrix[9] * z + mainMatrix[13];
  const cw = mainMatrix[3] * x + mainMatrix[7] * y + mainMatrix[11] * z + mainMatrix[15];
  if (cw <= 1e-5) return null;

  const ndcX = cx / cw;
  const ndcY = cy / cw;
  if (ndcX < -1.04 || ndcX > 1.04 || ndcY < -1.04 || ndcY > 1.04) return null;

  return {
    x: (ndcX * 0.5 + 0.5) * viewportWidth,
    y: (0.5 - ndcY * 0.5) * viewportHeight,
  };
}

/**
 * Builds an individual per-object/per-visual filter catalog for the Map controls so the user
 * can toggle EVERY single asteroid, ISS, bolide, meteor shower, solar wind, magnetosphere,
 * aurora hemisphere, SAA, and solar zenith independently.
 */
export function buildSpaceEventFilterCatalog(
  spaceWeather: SpaceWeatherData | null,
  subsolar: { lat: number; lon: number } = { lat: 0, lon: 0 },
  referenceTimeMs: number = Date.now()
): SpaceEventFilterItem[] {
  const items: SpaceEventFilterItem[] = [];
  const kp = spaceWeather?.kpIndex ?? 2.0;
  const ovalLat = Math.max(48, Math.min(72, spaceWeather?.auroraOvalLatitudeDeg ?? Math.round(67 - kp * 2.4)));
  const midnightLon = ((((subsolar.lon + 180) % 360) + 540) % 360) - 180;

  // Individual Near-Earth Asteroids (live current distance & speed!)
  for (const neo of (spaceWeather?.nearEarthAsteroids ?? []).slice(0, 10)) {
    const st = computeKeplerianFlybyState(neo, referenceTimeMs, 16);
    items.push({
      id: neo.id,
      category: 'asteroids',
      label: neo.name,
      subtitle: `${st.currentDistanceLd.toFixed(2)} DL · ${st.currentSpeedKms.toFixed(1)} km/s · ${st.currentStatusLabel}`,
      accentHex: neo.isPotentiallyHazardous ? '#f43f5e' : '#fbbf24',
      lat: st.currentLat,
      lon: st.currentLon,
      zoom: 2.1,
    });
  }

  // Solar Wind 3D Plasma Streams (independent from Magnetosphere!)
  items.push({
    id: 'solar-wind-3d',
    category: 'solarWind',
    label: 'Vent solaire 3D (particules)',
    subtitle: `${Math.round(spaceWeather?.solarWindSpeedKms ?? 430)} km/s · ${
      spaceWeather?.solarWindDensity !== null && spaceWeather?.solarWindDensity !== undefined
        ? `${spaceWeather.solarWindDensity.toFixed(1)} p/cm³`
        : 'Flux continu'
    }`,
    accentHex: '#f59e0b',
    lat: subsolar.lat * 0.45,
    lon: subsolar.lon,
    zoom: 1.45,
  });

  // Magnetosphere Dipole + Bow Shock + South Atlantic Anomaly
  items.push(
    {
      id: 'magnetosphere-field',
      category: 'magnetosphere',
      label: 'Champ magnétique & onde de choc',
      subtitle: `Bz ${
        spaceWeather?.bzGsmNt !== null && spaceWeather?.bzGsmNt !== undefined
          ? `${spaceWeather.bzGsmNt > 0 ? '+' : ''}${spaceWeather.bzGsmNt.toFixed(1)} nT`
          : '—'
      } · Kp ${kp.toFixed(1)}`,
      accentHex: '#38bdf8',
      lat: subsolar.lat * 0.4,
      lon: normalizeLonDeg(subsolar.lon + 75),
      zoom: 1.5,
    },
    {
      id: 'saa-zone',
      category: 'magnetosphere',
      label: 'Anomalie Atlantique Sud (SAA)',
      subtitle: 'Creux magnétique · Van Allen',
      accentHex: '#c084fc',
      lat: -26,
      lon: -48,
      zoom: 2.4,
    }
  );

  // Live ISS
  if (spaceWeather?.iss) {
    const issState = computeIss3dOrbitState(spaceWeather.iss, referenceTimeMs, 12);
    items.push({
      id: 'iss-live',
      category: 'iss',
      label: 'Station Spatiale (ISS)',
      subtitle: `Alt. ${issState.currentAltKm} km · ${spaceWeather.iss.velocityKmh.toLocaleString('fr-FR')} km/h`,
      accentHex: '#60a5fa',
      lat: issState.currentLat,
      lon: issState.currentLon,
      zoom: 2.6,
    });
  }

  // North & South Auroral Ovals independently
  items.push(
    {
      id: 'aurora-north',
      category: 'auroraNorth',
      label: 'Aurores boréales (Nord)',
      subtitle: `Kp ${kp.toFixed(1)} · ~${ovalLat.toFixed(0)}° N`,
      accentHex: kp >= 5 ? '#e879f9' : '#34d399',
      lat: Math.min(72, ovalLat + 1),
      lon: midnightLon,
      zoom: 2.2,
    },
    {
      id: 'aurora-south',
      category: 'auroraSouth',
      label: 'Aurores australes (Sud)',
      subtitle: `Kp ${kp.toFixed(1)} · ~${ovalLat.toFixed(0)}° S`,
      accentHex: kp >= 5 ? '#e879f9' : '#2dd4bf',
      lat: -Math.min(72, ovalLat + 1),
      lon: midnightLon,
      zoom: 2.2,
    }
  );

  // Individual CNEOS Bolides / Fireballs
  for (const fb of (spaceWeather?.fireballs ?? []).slice(0, 8)) {
    items.push({
      id: fb.id,
      category: 'bolides',
      label: `Bolide ${fb.dateUtc.slice(5, 10)} (${fb.energyKt} kt)`,
      subtitle: `${fb.altitudeKm ? `Alt. ${fb.altitudeKm} km` : 'Haute atmosphère'}${
        fb.velocityKms ? ` · ${fb.velocityKms} km/s` : ''
      }`,
      accentHex: '#f97316',
      lat: fb.latitude,
      lon: fb.longitude,
      zoom: 2.8,
    });
  }

  // Individual Active Meteor Showers
  for (const ms of spaceWeather?.meteorShowers ?? []) {
    items.push({
      id: `meteor-${ms.id}`,
      category: 'meteors',
      label: `Essaim ${ms.name}`,
      subtitle: `~${ms.zhr}/h · ${ms.velocityKms} km/s`,
      accentHex: '#a78bfa',
      lat: ms.radiantLat,
      lon: ms.radiantLon,
      zoom: 2.4,
    });
  }

  // Subsolar Point & Radio HF / Flares
  const latestFlare = spaceWeather?.latestFlares?.[0];
  items.push({
    id: 'solar-zenith',
    category: 'solar',
    label: `Zénith solaire · ${spaceWeather?.radioBlackoutScale ?? 'R0'}`,
    subtitle: latestFlare ? `Éruption ${latestFlare.classType}` : `F10.7 ${spaceWeather?.f107Flux ?? 135} sfu`,
    accentHex: '#fb923c',
    lat: subsolar.lat,
    lon: subsolar.lon,
    zoom: 1.9,
  });

  return items;
}

function pushPolylineSegments(
  out: number[],
  pts: Array<[number, number, number]>,
  rgb: [number, number, number],
  kindFlag: number
): void {
  if (pts.length < 2) return;
  const denom = Math.max(1, pts.length - 1);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const t0 = i / denom;
    const t1 = (i + 1) / denom;
    out.push(a[0], a[1], a[2], t0, rgb[0], rgb[1], rgb[2], kindFlag);
    out.push(b[0], b[1], b[2], t1, rgb[0], rgb[1], rgb[2], kindFlag);
  }
}

function pushObjectMarker(
  markers: number[],
  pos: [number, number, number],
  rgb: [number, number, number],
  sizePx: number,
  phase = 0.5
): void {
  markers.push(pos[0], pos[1], pos[2], phase, rgb[0], rgb[1], rgb[2], sizePx);
}

/**
 * Builds true 3D elevated geometry anchored strictly in Earth's 3D coordinate frame:
 * - Magnetosphere Dipole Field Lines + Nightside Magnetotail + Dayside Bow Shock (`filters.magnetosphere`)
 * - Planet-Anchored 3D Solar Wind Plasma Particle Streams arriving strictly from +sunHat (`filters.solarWind`)
 * - True Inertial 3D Keplerian Hyperbolic Asteroid Trajectories + Exact Current 3D Position & Velocity Vector (`filters.asteroids`)
 * - Live ISS 51.64° 3D Circular Orbit passing strictly through live/propagated ISS position (`filters.iss`)
 * - 3D Atmospheric Entry Vectors for NASA CNEOS Bolides (`filters.bolides`) & Meteor Showers (`filters.meteors`)
 * - 3D Rising Polar Auroral Curtains (`filters.auroraNorth` & `filters.auroraSouth` independently!)
 */
export function buildSpace3dGeometry(
  spaceWeather: SpaceWeatherData | null,
  subsolar: number | { lat: number; lon: number },
  filters: SpaceCategoryFilters,
  isSoftwareGl: boolean,
  disabledEventIds?: ReadonlySet<string>,
  referenceTimeMs: number = Date.now()
): Space3dLineGeometry {
  const out: number[] = [];
  const markers: number[] = [];
  const anchors: Space3dAnchor[] = [];
  const solarStreams: Space3dLineGeometry['solarStreams'] = [];

  const subLat = typeof subsolar === 'number' ? 0 : subsolar.lat;
  const subLon = typeof subsolar === 'number' ? subsolar : subsolar.lon;
  const isEventVisible = (id: string) => !disabledEventIds || !disabledEventIds.has(id);

  const kp = spaceWeather?.kpIndex ?? 2.2;
  const windKms = spaceWeather?.solarWindSpeedKms ?? 430;
  const bz = spaceWeather?.bzGsmNt ?? -1.5;

  // True 3D Sun-Earth GSM orthonormal basis
  const sunHat = latLonRadiusToGlobeVec3(subLat, subLon, 1.0);
  const poleGuess: [number, number, number] = [0, 1, 0];
  const sDotPole = dot3(sunHat, poleGuess);
  const northPerp = normalize3([
    poleGuess[0] - sunHat[0] * sDotPole,
    poleGuess[1] - sunHat[1] * sDotPole,
    poleGuess[2] - sunHat[2] * sDotPole,
  ]);
  const eastPerp = normalize3(cross3(northPerp, sunHat));
  const compression = Math.max(0.74, Math.min(1.06, 1.0 - (windKms - 400) / 2200));
  const standoffR = 1.82 * compression + 0.10;

  // 1A. 3D Magnetosphere Dipole Field Lines + Nightside Magnetotail + Parabolic Bow Shock
  if (filters.magnetosphere && isEventVisible('magnetosphere-field')) {
    const stormShift = kp >= 5.5 ? 1 : 0;
    const dipoleColor: [number, number, number] = stormShift
      ? [0.91, 0.47, 0.98]
      : kp >= 4 || bz <= -5
        ? [0.20, 0.85, 0.68]
        : [0.22, 0.74, 0.98];
    const tailColor: [number, number, number] = [0.35, 0.64, 0.99];
    const bowColor: [number, number, number] = stormShift ? [0.98, 0.45, 0.35] : [0.99, 0.78, 0.32];

    const azimuthCount = isSoftwareGl ? 10 : 16;
    const shells = isSoftwareGl ? [1.38, 1.72] : [1.30, 1.60, 1.92];
    const steps = isSoftwareGl ? 24 : 34;

    for (let a = 0; a < azimuthCount; a++) {
      const relAzDeg = (a / azimuthCount) * 360;
      const lonDeg = subLon + relAzDeg;
      const sunward = Math.cos(relAzDeg * DEG2RAD);

      for (let sIdx = 0; sIdx < shells.length; sIdx++) {
        const baseL = shells[sIdx];
        const effectiveL =
          sunward >= 0
            ? 1.0 + (baseL - 1.0) * (1.0 - (1.0 - compression) * sunward * 0.78)
            : 1.0 + (baseL - 1.0) * (1.0 + Math.abs(sunward) * (0.54 + sIdx * 0.24));

        const pts: Array<[number, number, number]> = [];
        const maxLatDeg = Math.min(76, Math.acos(Math.sqrt(1 / Math.max(1.06, effectiveL))) * RAD2DEG);
        for (let i = 0; i <= steps; i++) {
          const frac = i / steps;
          const latDeg = -maxLatDeg + frac * (2 * maxLatDeg);
          const cosLat = Math.cos(latDeg * DEG2RAD);
          const r = Math.max(1.008, effectiveL * cosLat * cosLat);
          const tiltedLat = latDeg + Math.cos((lonDeg + 72) * DEG2RAD) * 7.5 * (1 - Math.abs(latDeg) / 90);
          pts.push(latLonRadiusToGlobeVec3(tiltedLat, lonDeg, r));
        }

        const lineRgb = sunward < -0.25 ? tailColor : dipoleColor;
        pushPolylineSegments(out, pts, lineRgb, 0);
      }
    }

    // 3D Parabolic Bow Shock Shield centered around the TRUE 3D subsolar vector sunHat
    const bowRings = isSoftwareGl ? [0.42, 0.84, 1.25] : [0.35, 0.72, 1.08, 1.42];
    const ringSegs = isSoftwareGl ? 24 : 36;
    for (const alphaRad of bowRings) {
      const ringPts: Array<[number, number, number]> = [];
      const rho = Math.sin(alphaRad) * standoffR * 1.18;
      const xSun = standoffR - 0.36 * rho * rho;
      for (let i = 0; i <= ringSegs; i++) {
        const phi = (i / ringSegs) * Math.PI * 2;
        const ce = Math.cos(phi) * rho;
        const cn = Math.sin(phi) * rho;
        ringPts.push([
          sunHat[0] * xSun + eastPerp[0] * ce + northPerp[0] * cn,
          sunHat[1] * xSun + eastPerp[1] * ce + northPerp[1] * cn,
          sunHat[2] * xSun + eastPerp[2] * ce + northPerp[2] * cn,
        ]);
      }
      pushPolylineSegments(out, ringPts, bowColor, 4);
    }
  }

  // 1B. Independent 3D Planet-Anchored Solar Wind Plasma Streams (`filters.solarWind`)
  if (filters.solarWind && isEventVisible('solar-wind-3d')) {
    const streamCount = isSoftwareGl ? 24 : 40;
    const streamSteps = isSoftwareGl ? 26 : 36;
    const windSpeedNorm = Math.max(0.65, Math.min(2.2, windKms / 420));

    for (let s = 0; s < streamCount; s++) {
      const phi = s * 2.3999632;
      const radialTier = ((s % 5) + 0.45) / 5.0;
      const bImpact = 0.22 + radialTier * 1.38;
      const isPolarCusp = bImpact < 0.52 && Math.abs(Math.sin(phi)) > 0.52;

      const cPhi = Math.cos(phi);
      const sPhi = Math.sin(phi);
      const pts: Array<[number, number, number]> = [];

      for (let i = 0; i <= streamSteps; i++) {
        const frac = i / streamSteps;
        if (isPolarCusp) {
          const hemi = sPhi >= 0 ? 1 : -1;
          const xSun = 3.05 * (1 - frac) - 0.15 * frac;
          const funnel = Math.pow(1 - frac, 1.35);
          const rhoE = cPhi * bImpact * (0.28 + 0.72 * funnel);
          const rhoN = hemi * (0.98 + (1.0 - funnel) * 0.04 + funnel * (bImpact * 0.95));
          let px = sunHat[0] * xSun + eastPerp[0] * rhoE + northPerp[0] * rhoN;
          let py = sunHat[1] * xSun + eastPerp[1] * rhoE + northPerp[1] * rhoN;
          let pz = sunHat[2] * xSun + eastPerp[2] * rhoE + northPerp[2] * rhoN;
          const rad = Math.hypot(px, py, pz);
          const minR = frac > 0.78 ? 1.03 : 1.18;
          if (rad < minR && rad > 0.01) {
            const sc = minR / rad;
            px *= sc;
            py *= sc;
            pz *= sc;
          }
          pts.push([px, py, pz]);
        } else {
          const xSun = 3.15 - frac * 6.05;
          const bowBoundary =
            xSun > standoffR
              ? 0
              : Math.sqrt(Math.max(0, (standoffR - xSun) * 1.48)) + 0.85 * compression;
          const deflectStrength = Math.exp(-Math.pow((xSun - standoffR * 0.45) / 1.55, 2));
          const minClearance = Math.max(bImpact, bowBoundary * 0.88 + bImpact * 0.34);
          const rho = bImpact + (minClearance - bImpact) * Math.min(1, deflectStrength * 1.15 + (xSun < 0.2 ? 0.55 : 0));

          pts.push([
            sunHat[0] * xSun + eastPerp[0] * (cPhi * rho) + northPerp[0] * (sPhi * rho),
            sunHat[1] * xSun + eastPerp[1] * (cPhi * rho) + northPerp[1] * (sPhi * rho),
            sunHat[2] * xSun + eastPerp[2] * (cPhi * rho) + northPerp[2] * (sPhi * rho),
          ]);
        }
      }

      const streamColor: [number, number, number] = isPolarCusp
        ? kp >= 5
          ? [0.95, 0.45, 0.98]
          : [0.22, 0.96, 0.72]
        : [1.0, 0.78, 0.28];

      if (s % 4 === 0 || isPolarCusp) {
        pushPolylineSegments(out, pts, streamColor, 6);
      }
      solarStreams.push({
        pts,
        speedFactor: windSpeedNorm * (0.82 + ((s * 37) % 100) / 260),
        phaseOffset: (((s * 0.6180339) % 1) + 1) % 1,
        isCusp: isPolarCusp,
      });
    }
  }

  // 2. TRUE Inertial 3D Keplerian Hyperbolic Asteroid Trajectories + Live Current 3D Position, Velocity Arrowhead & Callout Anchor
  if (filters.asteroids && spaceWeather?.nearEarthAsteroids?.length) {
    const maxNeos = isSoftwareGl ? 5 : 6;
    const neos = [...spaceWeather.nearEarthAsteroids]
      .sort((a, b) => a.distanceLd - b.distanceLd)
      .slice(0, maxNeos);
    neos.forEach((neo, idx) => {
      if (!isEventVisible(neo.id)) return;
      const flybySteps = isSoftwareGl ? 30 : 48;
      const state = computeKeplerianFlybyState(neo, referenceTimeMs, flybySteps);
      const arcPts = state.points.map((p) => p.vec3);

      const arcColor: [number, number, number] = neo.isPotentiallyHazardous
        ? [0.98, 0.42, 0.35]
        : [0.99, 0.78, 0.25];
      pushPolylineSegments(out, arcPts, arcColor, 1);

      // Vertical nadir altitude drop-stem from EXACT CURRENT 3D position down to sub-Earth point
      const curGround = latLonRadiusToGlobeVec3(state.currentLat, state.currentLon, 1.003);
      pushPolylineSegments(out, [curGround, state.currentVec3], [0.99, 0.88, 0.52], 3);

      // 3D velocity vector arrow (shaft + two arrowhead barbs) starting at exact current 3D position
      const velLen = 0.16;
      const vDir = state.currentVelUnit3;
      const velTip: [number, number, number] = [
        state.currentVec3[0] + vDir[0] * velLen,
        state.currentVec3[1] + vDir[1] * velLen,
        state.currentVec3[2] + vDir[2] * velLen,
      ];
      pushPolylineSegments(out, [state.currentVec3, velTip], [1.0, 0.96, 0.78], 3);
      const radialUp = normalize3(state.currentVec3);
      const side = normalize3(cross3(vDir, radialUp));
      const barbBack = 0.045;
      const barbSpread = 0.028;
      const barbA: [number, number, number] = [
        velTip[0] - vDir[0] * barbBack + side[0] * barbSpread,
        velTip[1] - vDir[1] * barbBack + side[1] * barbSpread,
        velTip[2] - vDir[2] * barbBack + side[2] * barbSpread,
      ];
      const barbB: [number, number, number] = [
        velTip[0] - vDir[0] * barbBack - side[0] * barbSpread,
        velTip[1] - vDir[1] * barbBack - side[1] * barbSpread,
        velTip[2] - vDir[2] * barbBack - side[2] * barbSpread,
      ];
      pushPolylineSegments(out, [barbA, velTip, barbB], [1.0, 0.96, 0.78], 3);

      // Glowing 3D asteroid nucleus beacon floating at exact current 3D position in space!
      pushObjectMarker(
        markers,
        state.currentVec3,
        neo.isPotentiallyHazardous ? [1.0, 0.38, 0.35] : [1.0, 0.88, 0.34],
        neo.isPotentiallyHazardous ? 13.0 : 11.0,
        0.5
      );

      const latStr = `${Math.abs(state.currentLat).toFixed(1)}°${state.currentLat >= 0 ? 'N' : 'S'}`;
      const lonStr = `${Math.abs(state.currentLon).toFixed(1)}°${state.currentLon >= 0 ? 'E' : 'O'}`;
      anchors.push({
        id: `neo-${neo.id}`,
        eventId: neo.id,
        kind: 'asteroid',
        vec3: state.currentVec3,
        label: neo.name,
        metricLine: `${state.currentDistanceLd.toFixed(2)} DL · ${state.currentAltitudeKm.toLocaleString('fr-FR')} km · ${state.currentSpeedKms.toFixed(1)} km/s`,
        statusLine: `${state.currentStatusLabel} · ${latStr} ${lonStr}`,
        accentHex: neo.isPotentiallyHazardous ? '#fb7185' : '#fbbf24',
        lat: state.currentLat,
        lon: state.currentLon,
        hazardous: neo.isPotentiallyHazardous,
        priority: (neo.isPotentiallyHazardous ? 120 : 100) - idx * 8,
      });
    });
  }

  // 3. Live ISS 3D Circular Inclined Orbit (51.64°) + Real Propagated 3D Position & Nadir Stem
  if (filters.iss && spaceWeather?.iss && isEventVisible('iss-live')) {
    const issState = computeIss3dOrbitState(
      spaceWeather.iss,
      referenceTimeMs,
      isSoftwareGl ? 56 : 84
    );
    pushPolylineSegments(out, issState.orbitPts3, [0.38, 0.78, 1.0], 2);

    const issGround3 = latLonRadiusToGlobeVec3(issState.currentLat, issState.currentLon, 1.002);
    pushPolylineSegments(out, [issGround3, issState.currentVec3], [0.62, 0.90, 1.0], 3);

    pushObjectMarker(markers, issState.currentVec3, [0.48, 0.90, 1.0], 11.5, 0.5);

    const issLatStr = `${Math.abs(issState.currentLat).toFixed(1)}°${issState.currentLat >= 0 ? 'N' : 'S'}`;
    const issLonStr = `${Math.abs(issState.currentLon).toFixed(1)}°${issState.currentLon >= 0 ? 'E' : 'O'}`;
    anchors.push({
      id: 'iss',
      eventId: 'iss-live',
      kind: 'iss',
      vec3: issState.currentVec3,
      label: 'ISS',
      metricLine: `Alt. ${issState.currentAltKm} km · ${Math.round(spaceWeather.iss.velocityKmh).toLocaleString('fr-FR')} km/h`,
      statusLine: `En direct · ${issLatStr} ${issLonStr}`,
      accentHex: '#38bdf8',
      lat: issState.currentLat,
      lon: issState.currentLon,
      priority: 110,
    });
  }

  // 4A. NASA CNEOS Bolides — Subtle Ambient Atmospheric Entry Streaks + Blazing Airburst Beacons
  // (Full 135 km multi-sheath thermal plasma curve, Earth ground track & racing fireball ignite on hover/click!)
  if (filters.bolides) {
    const bolides = (spaceWeather?.fireballs ?? []).slice(0, isSoftwareGl ? 8 : 16);
    bolides.forEach((fb, idx) => {
      if (!isEventVisible(fb.id)) return;
      const traj = computeBolide3dTrajectory(fb, 10);

      // Subtle ambient terminal entry arc (final 40% of real incoming descent) for immediate visual clarity
      const ambientStart = Math.max(0, Math.floor(traj.entryPts3.length * 0.6));
      pushPolylineSegments(out, traj.entryPts3.slice(ambientStart), [1.0, 0.68, 0.28], 7);
      pushObjectMarker(markers, traj.detPos3, [1.0, 0.64, 0.22], idx === 0 ? 11.2 : 9.6, 0.5);

      anchors.push({
        id: fb.id,
        eventId: fb.id,
        kind: 'bolide',
        vec3: traj.detPos3,
        label: `Bolide ${fb.dateUtc.slice(5, 10)}`,
        metricLine: `Alt. ${traj.detAltKm} km${fb.velocityKms ? ` · ${fb.velocityKms.toFixed(1)} km/s` : ''} · ${fb.energyKt} kt`,
        statusLine: `${traj.hasRealVelocityVector ? 'Vecteur NASA 3D' : 'Entrée atm.'} · ${traj.entryAngleDeg}° · Az. ${traj.azimuthDeg}°`,
        accentHex: '#fb923c',
        lat: fb.latitude,
        lon: fb.longitude,
        priority: 76 - idx * 3,
      });
    });
  }

  // 4B. Active Meteor Showers — Independent Toggle (`filters.meteors`)
  if (filters.meteors) {
    for (const ms of (spaceWeather?.meteorShowers ?? []).slice(0, 4)) {
      if (!isEventVisible(`meteor-${ms.id}`)) continue;
      for (let ray = 0; ray < 4; ray++) {
        const az = ray * (Math.PI * 0.5) + 0.35;
        const entryPts: Array<[number, number, number]> = [];
        for (let i = 0; i <= 6; i++) {
          const u = i / 6;
          const distDeg = 2.5 + u * 9.5;
          const lat = Math.max(-82, Math.min(82, ms.radiantLat + Math.sin(az) * distDeg));
          const lon = normalizeLonDeg(ms.radiantLon + Math.cos(az) * distDeg);
          const r = altitudeKmToGlobeR(125 - u * 45);
          entryPts.push(latLonRadiusToGlobeVec3(lat, lon, r));
        }
        pushPolylineSegments(out, entryPts, [0.78, 0.62, 1.0], 7);
      }
    }
  }

  // 5. 3D Rising Polar Auroral Energy Curtains (North & South Independently Toggleable!)
  const ovalLat = Math.max(48, Math.min(72, spaceWeather?.auroraOvalLatitudeDeg ?? Math.round(67 - kp * 2.4)));
  const ribCount = isSoftwareGl ? 18 : 30;
  const baseCol: [number, number, number] = kp >= 6 ? [0.91, 0.48, 0.98] : [0.20, 0.92, 0.65];

  const hemis: Array<{ sign: number; eventId: string; enabled: boolean }> = [
    { sign: 1, eventId: 'aurora-north', enabled: filters.auroraNorth },
    { sign: -1, eventId: 'aurora-south', enabled: filters.auroraSouth },
  ];
  for (const h of hemis) {
    if (!h.enabled || !isEventVisible(h.eventId)) continue;
    for (let i = 0; i < ribCount; i++) {
      const lon = (i / ribCount) * 360 - 180;
      const nightBoost = 0.5 + 0.5 * Math.cos((lon - (subLon + 180)) * DEG2RAD);
      const lat = h.sign * (ovalLat + Math.sin(lon * DEG2RAD * 3) * 1.8);
      const topR = 1.032 + nightBoost * (0.028 + Math.min(0.032, kp * 0.004));
      const pBot = latLonRadiusToGlobeVec3(lat, lon, 1.008);
      const pTop = latLonRadiusToGlobeVec3(lat, lon, topR);
      pushPolylineSegments(out, [pBot, pTop], baseCol, 5);
    }
  }

  const vertices = new Float32Array(out);
  const vertexCount = vertices.length / SPACE_3D_FLOATS_PER_VERTEX;
  const objectMarkers = new Float32Array(markers);
  return {
    vertices,
    vertexCount,
    segmentCount: Math.floor(vertexCount / 2),
    solarStreams,
    objectMarkers,
    objectMarkerCount: objectMarkers.length / SOLAR_PARTICLE_FLOATS_PER_VERTEX,
    anchors,
  };
}

/**
 * Samples animated 3D Solar Wind Plasma Ion positions (GL_POINTS buffer) along the planet-anchored
 * 3D solar streams at `timeSec`. Particles visibly shift color as they approach Earth:
 *  - Sunlit upstream & dayside bow-shock impact: luminous golden-amber -> white-hot compression
 *  - Polar cusp funneling: vivid aurora emerald / magenta
 *  - Terminator flank deflection: bright electric cyan
 *  - Nightside magnetotail wake: deep indigo-violet
 */
export function sampleSolarWindParticles3d(
  streams: Space3dLineGeometry['solarStreams'],
  timeSec: number,
  particlesPerStream = 5,
  reuseOut?: Float32Array
): { data: Float32Array; count: number } {
  const total = streams.length * particlesPerStream;
  if (total === 0) return { data: reuseOut ?? new Float32Array(0), count: 0 };

  const needed = total * SOLAR_PARTICLE_FLOATS_PER_VERTEX;
  const out = reuseOut && reuseOut.length >= needed ? reuseOut : new Float32Array(needed);
  let ptr = 0;

  for (let s = 0; s < streams.length; s++) {
    const st = streams[s];
    const pts = st.pts;
    const maxSeg = pts.length - 1;
    if (maxSeg < 1) continue;

    for (let k = 0; k < particlesPerStream; k++) {
      const frac = (((timeSec * 0.24 * st.speedFactor + st.phaseOffset + k / particlesPerStream) % 1) + 1) % 1;
      const fIdx = frac * maxSeg;
      const idx0 = Math.min(maxSeg - 1, Math.floor(fIdx));
      const t = fIdx - idx0;
      const a = pts[idx0];
      const b = pts[idx0 + 1];

      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const z = a[2] + (b[2] - a[2]) * t;

      let r: number;
      let g: number;
      let bl: number;
      let sizePx: number;

      if (st.isCusp) {
        if (frac < 0.42) {
          r = 1.0;
          g = 0.84;
          bl = 0.36;
          sizePx = 5.4;
        } else {
          const u = (frac - 0.42) / 0.58;
          r = 1.0 * (1 - u) + 0.24 * u;
          g = 0.88 * (1 - u) + 0.98 * u;
          bl = 0.55 * (1 - u) + 0.72 * u;
          sizePx = 6.0 + Math.sin(u * Math.PI) * 2.2;
        }
      } else if (frac < 0.28) {
        r = 1.0;
        g = 0.82;
        bl = 0.32;
        sizePx = 5.4;
      } else if (frac < 0.48) {
        const u = (frac - 0.28) / 0.20;
        r = 1.0;
        g = 0.86 + 0.14 * Math.sin(u * Math.PI);
        bl = 0.48 + 0.50 * Math.sin(u * Math.PI);
        sizePx = 6.8 + Math.sin(u * Math.PI) * 2.4;
      } else if (frac < 0.72) {
        const u = (frac - 0.48) / 0.24;
        r = 0.92 * (1 - u) + 0.28 * u;
        g = 0.94 * (1 - u) + 0.84 * u;
        bl = 0.98;
        sizePx = 5.2;
      } else {
        const u = (frac - 0.72) / 0.28;
        r = 0.28 + 0.20 * u;
        g = 0.74 * (1 - u * 0.55);
        bl = 0.98;
        sizePx = 4.4 * (1 - u * 0.35);
      }

      out[ptr++] = x;
      out[ptr++] = y;
      out[ptr++] = z;
      out[ptr++] = frac;
      out[ptr++] = r;
      out[ptr++] = g;
      out[ptr++] = bl;
      out[ptr++] = sizePx;
    }
  }

  return { data: out, count: ptr / SOLAR_PARTICLE_FLOATS_PER_VERTEX };
}

/**
 * Writes an animated luminous fireball head + glowing ablation spark trail + peak airburst flash
 * racing along a hovered bolide's real 3D atmospheric entry curve into `out` starting at `offsetFloats`.
 * Returns the number of particles written (up to 7).
 */
export function writeHoveredBolideFireballParticles(
  hovered: HoveredBolide3dGeometry,
  timeSec: number,
  out: Float32Array,
  offsetFloats: number
): number {
  const pts = hovered.entryPts3;
  const maxSeg = pts.length - 1;
  if (maxSeg < 1) return 0;

  // Smooth 1.85s atmospheric entry cycle: 0..0.78 descent -> 0.78..1.00 glowing airburst bloom
  const cycle = ((timeSec * 0.54) % 1 + 1) % 1;
  const headU = Math.min(1.0, cycle / 0.78);
  let ptr = offsetFloats;
  let count = 0;

  const evalCurve = (u: number): [number, number, number] => {
    const cu = Math.max(0, Math.min(1, u));
    const fIdx = cu * maxSeg;
    const i0 = Math.min(maxSeg - 1, Math.floor(fIdx));
    const t = fIdx - i0;
    const a = pts[i0];
    const b = pts[i0 + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };

  // 1. Subtle glowing thermospheric entry gate beacon at 135 km
  const entryPt = pts[0];
  out[ptr++] = entryPt[0];
  out[ptr++] = entryPt[1];
  out[ptr++] = entryPt[2];
  out[ptr++] = 0.5;
  out[ptr++] = 0.65;
  out[ptr++] = 0.90;
  out[ptr++] = 1.0;
  out[ptr++] = 6.2 + 1.8 * Math.sin(timeSec * 3.5);
  count++;

  // 2. 7-particle blazing hypersonic meteor head + glowing plasma wake + ablation sparks
  for (let k = 0; k < 7; k++) {
    const trailU = headU - k * 0.036;
    if (trailU < 0) continue;
    const pos = evalCurve(trailU);
    const fade = cycle > 0.78 ? Math.max(0, 1 - (cycle - 0.78) / 0.22) : 1;
    const heat = Math.min(1, trailU * 1.15);
    const isHead = k === 0;
    const isCorona = k === 1;
    // Slight deterministic radial spark flutter on trailing ablation sparks (k >= 3)
    const sparkScale = k >= 3 ? 1.0 + Math.sin(timeSec * 14 + k * 2.7) * 0.0022 : 1.0;
    const r = 1.0;
    const g = isHead ? 0.98 : isCorona ? 0.88 : Math.max(0.28, 0.78 - k * 0.09);
    const b = isHead ? 0.92 : isCorona ? 0.64 : Math.max(0.10, 0.50 - heat * 0.32 - k * 0.06);
    const size = (isHead ? 15.5 : isCorona ? 11.2 : Math.max(4.2, 8.8 - k * 0.85)) * (0.45 + 0.55 * fade);
    out[ptr++] = pos[0] * sparkScale;
    out[ptr++] = pos[1] * sparkScale;
    out[ptr++] = pos[2] * sparkScale;
    out[ptr++] = 0.5;
    out[ptr++] = r * fade;
    out[ptr++] = g * fade;
    out[ptr++] = b * fade;
    out[ptr++] = size;
    count++;
  }

  // 3. Peak airburst shockwave flash + dual fragmentation embers at detonation point
  const flashPulse = cycle >= 0.72
    ? Math.sin(Math.min(1, (cycle - 0.72) / 0.28) * Math.PI)
    : 0.30 + 0.14 * Math.sin(timeSec * 4.2);
  const det = hovered.detPos3;
  out[ptr++] = det[0];
  out[ptr++] = det[1];
  out[ptr++] = det[2];
  out[ptr++] = 0.5;
  out[ptr++] = 1.0;
  out[ptr++] = 0.82 + 0.18 * flashPulse;
  out[ptr++] = 0.38 + 0.54 * flashPulse;
  out[ptr++] = 12.0 + flashPulse * 14.0;
  count++;

  // Terminal dark-flight fragment ember descending slightly past detonation during airburst bloom
  const tail = hovered.traj.tailPts3;
  if (tail.length >= 2 && cycle >= 0.70) {
    const tailFrac = Math.min(1, (cycle - 0.70) / 0.30);
    const tIdx = Math.min(tail.length - 1, Math.floor(tailFrac * (tail.length - 1)));
    const fragPos = tail[tIdx];
    const emberFade = Math.max(0, 1 - tailFrac * 0.85);
    out[ptr++] = fragPos[0];
    out[ptr++] = fragPos[1];
    out[ptr++] = fragPos[2];
    out[ptr++] = 0.5;
    out[ptr++] = 1.0 * emberFade;
    out[ptr++] = 0.38 * emberFade;
    out[ptr++] = 0.14 * emberFade;
    out[ptr++] = 7.5 * emberFade;
    count++;
  }

  return count;
}

export interface AltitudeReferenceBand {
  id: string;
  label: string;
  altKm: number;
  normY: number;
}

export interface TrajectoryAltitudeProfile {
  kind: 'asteroid' | 'iss' | 'fireball' | 'aurora' | 'saa' | 'weather';
  primaryAltitudeKm: number;
  primaryAltitudeLabel: string;
  objectNormY: number;
  velocityLabel: string;
  trajectoryTypeLabel: string;
  accentColor: string;
  bands: AltitudeReferenceBand[];
  isFlybyArc: boolean;
  scaleNote: string;
}

/**
 * Computes a logarithmic physical altitude & trajectory cross-section profile
 * for any clicked object/event on the 3D globe so users see real physical height vs Earth layers.
 */
export function buildTrajectoryAltitudeProfile(
  card: GlobeContextCardData,
  spaceWeather: SpaceWeatherData | null,
  referenceTimeMs: number = Date.now()
): TrajectoryAltitudeProfile | null {
  const mapAltLog = (km: number): number => {
    const safe = Math.max(1, km);
    const logMin = Math.log10(8);
    const logMax = Math.log10(2_000_000);
    const norm = (Math.log10(safe) - logMin) / (logMax - logMin);
    return Math.max(0.08, Math.min(0.92, norm));
  };

  const spaceBands: AltitudeReferenceBand[] = [
    { id: 'atmo', label: 'Stratosphère · 50 km', altKm: 50, normY: mapAltLog(50) },
    { id: 'iss', label: 'ISS · 420 km', altKm: 420, normY: mapAltLog(420) },
    { id: 'gps', label: 'GPS · 20 200 km', altKm: 20_200, normY: mapAltLog(20_200) },
    { id: 'moon', label: 'Lune · 384 400 km (1 DL)', altKm: 384_400, normY: mapAltLog(384_400) },
  ];

  if (card.rawSpacePoint?.kind === 'asteroid') {
    const neo = spaceWeather?.nearEarthAsteroids?.find(
      (a) => `neo-${a.id}` === card.rawSpacePoint?.id || a.id === card.rawSpacePoint?.id
    );
    const state = neo ? computeKeplerianFlybyState(neo, referenceTimeMs, 16) : null;
    const distKm = state ? state.currentAltitudeKm : 450_000;
    const distLd = state ? state.currentDistanceLd : distKm / LUNAR_DISTANCE_KM;
    const perigeeLd = neo ? neo.distanceLd : distLd;
    return {
      kind: 'asteroid',
      primaryAltitudeKm: distKm,
      primaryAltitudeLabel: `${distLd.toFixed(2)} DL · ${distKm.toLocaleString('fr-FR')} km`,
      objectNormY: mapAltLog(distKm),
      velocityLabel: state
        ? `${state.currentSpeedKms.toFixed(2)} km/s (${Math.round(state.currentSpeedKms * 3600).toLocaleString('fr-FR')} km/h)`
        : '14 km/s',
      trajectoryTypeLabel: state
        ? `Hyperbole 3D (e = ${state.eccentricity}) · ${state.currentStatusLabel}`
        : 'Orbite hyperbolique képlérienne 3D',
      accentColor: card.accentColor,
      bands: spaceBands,
      isFlybyArc: true,
      scaleNote:
        perigeeLd < 1
          ? `Périgée plus proche que la Lune (${perigeeLd.toFixed(2)} DL) sans risque d’impact.`
          : `Périgée à ${perigeeLd.toFixed(2)} DL (${Math.round(perigeeLd * LUNAR_DISTANCE_KM).toLocaleString('fr-FR')} km), bien au-delà de l’orbite géostationnaire.`,
    };
  }

  if (card.rawSpacePoint?.kind === 'iss') {
    const altKm = Math.round(spaceWeather?.iss?.altitudeKm ?? 420);
    return {
      kind: 'iss',
      primaryAltitudeKm: altKm,
      primaryAltitudeLabel: `${altKm} km (Orbite LEO)`,
      objectNormY: mapAltLog(altKm),
      velocityLabel: `${Math.round(spaceWeather?.iss?.velocityKmh ?? 27600).toLocaleString('fr-FR')} km/h (7,66 km/s)`,
      trajectoryTypeLabel: 'Orbite circulaire inclinée 51,64° (92,7 min)',
      accentColor: '#38bdf8',
      bands: spaceBands,
      isFlybyArc: false,
      scaleNote: 'Survole la Terre en 92,7 min juste au-dessus des aurores boréales.',
    };
  }

  if (card.rawSpacePoint?.kind === 'fireball') {
    const fb = spaceWeather?.fireballs?.find(
      (f) => `fb-${f.id}` === card.rawSpacePoint?.id || f.id === card.rawSpacePoint?.id
    );
    const altKm = Math.round(fb?.altitudeKm ?? 36);
    return {
      kind: 'fireball',
      primaryAltitudeKm: altKm,
      primaryAltitudeLabel: `${altKm} km (Mésosphère)`,
      objectNormY: mapAltLog(altKm),
      velocityLabel: fb?.velocityKms ? `${fb.velocityKms.toFixed(1)} km/s` : '18 km/s',
      trajectoryTypeLabel: 'Entrée atmosphérique directe (125 km → pic)',
      accentColor: '#f97316',
      bands: spaceBands,
      isFlybyArc: true,
      scaleNote: 'Désintégration lumineuse en haute atmosphère, bien au-dessus de l’aviation commerciale (11 km).',
    };
  }

  if (card.id === 'zone-aurora-north' || card.id === 'zone-aurora-south') {
    return {
      kind: 'aurora',
      primaryAltitudeKm: 210,
      primaryAltitudeLabel: '110 – 320 km (Thermosphère)',
      objectNormY: mapAltLog(210),
      velocityLabel: `${Math.round(spaceWeather?.solarWindSpeedKms ?? 430)} km/s`,
      trajectoryTypeLabel: 'Précipitation le long du champ magnétique',
      accentColor: card.accentColor,
      bands: spaceBands,
      isFlybyArc: false,
      scaleNote: 'Oxygène vert à ~110 km, azote et oxygène pourpre entre 200 et 320 km.',
    };
  }

  if (card.id === 'zone-saa-radiation') {
    return {
      kind: 'saa',
      primaryAltitudeKm: 500,
      primaryAltitudeLabel: '200 – 800 km (Ceinture interne)',
      objectNormY: mapAltLog(500),
      velocityLabel: 'Protons piégés',
      trajectoryTypeLabel: 'Creux magnétique de Van Allen',
      accentColor: '#c084fc',
      bands: spaceBands,
      isFlybyArc: false,
      scaleNote: 'Zone orbitale surveillée pour les satellites LEO ; absorption totale par l’atmosphère avant le sol.',
    };
  }

  return null;
}
