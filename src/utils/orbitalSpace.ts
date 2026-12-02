import type { GeoLocation, SpaceWeatherData } from '../types/weather';
import { computeAuroraOvalMinLatitude, estimateAuroraVisibility } from './globalMath';
import {
  computeBolide3dTrajectory,
  computeIss3dOrbitState,
  computeKeplerianFlybyState,
} from './space3dGeometry';

export interface SubsolarPoint {
  lat: number;
  lon: number;
  declinationDeg: number;
}

export interface OrbitalVisibilityState {
  /** 0 when zoomed into streets, smoothly rises to 1 in planetary/orbital view */
  factor: number;
  /** True when space HUD & globe space layers should be active */
  isOrbitalMode: boolean;
  /** Human-readable altitude regime in French */
  regimeLabel: string;
}

export type OrbitalSpaceTopic =
  | 'personal_impact'
  | 'asteroids'
  | 'aurora'
  | 'iss_bolides'
  | 'geomagnetic'
  | 'solarwind'
  | 'flares';

export type SpaceGlobePointKind =
  | 'asteroid'
  | 'iss'
  | 'fireball'
  | 'meteor'
  | 'aurora'
  | 'solar'
  | 'saa';

export interface SpaceGlobePointProperties {
  id: string;
  eventId?: string;
  kind: SpaceGlobePointKind;
  topic: OrbitalSpaceTopic;
  title: string;
  subtitle: string;
  detail: string;
  color: string;
  scale: number;
  lat: number;
  lon: number;
}

export interface PersonalTechImpactItem {
  id: string;
  domain: string;
  statusLabel: string;
  tone: 'nominal' | 'caution' | 'alert';
  detail: string;
}

export interface PersonalEarthSpaceImpact {
  referenceName: string;
  referenceCoordsLabel: string;
  overallStatus: 'nominal' | 'caution' | 'alert';
  overallHeadline: string;
  skyObservation: {
    auroraProbabilityPct: number;
    auroraLabel: string;
    horizonDirection: string;
    cloudCoverPct: number | null;
    skyClearEnough: boolean;
    verdict: string;
  };
  issProximity: {
    available: boolean;
    distanceKm: number | null;
    inFootprintNow: boolean;
    altitudeKm: number;
    velocityKmh: number;
    verdict: string;
  };
  asteroidSafety: {
    totalTracked: number;
    hazardousCount: number;
    closestName: string | null;
    closestDistanceLd: number | null;
    closestDistanceKm: number | null;
    closestDiameterM: number | null;
    verdict: string;
  };
  meteorsAndBolides: {
    activeShowerName: string | null;
    activeShowerZhr: number | null;
    recentBolidesCount: number;
    verdict: string;
  };
  dailyTechImpacts: PersonalTechImpactItem[];
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;

function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * Great-circle surface distance in km between two WGS84 coordinates.
 */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG2RAD) *
      Math.cos(lat2 * DEG2RAD) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_RADIUS_KM * c);
}

/**
 * Computes the exact astronomical subsolar point (latitude & longitude where the Sun is directly overhead)
 * for any UTC timestamp using J2000 ecliptic longitude, obliquity, Right Ascension, and exact Equation of Time
 * (accurate to < 0.5 minute of solar time worldwide on every day of the year).
 */
export function computeSubsolarPoint(isoOrMs?: string | number): SubsolarPoint {
  const ms =
    typeof isoOrMs === 'number'
      ? isoOrMs
      : typeof isoOrMs === 'string' && Number.isFinite(Date.parse(isoOrMs))
        ? Date.parse(isoOrMs)
        : Date.now();
  const dt = new Date(ms);

  // Julian days since J2000.0 (2000-01-01T12:00:00Z = Unix 946728000000 ms)
  const daysSinceJ2000 = ms / 86_400_000 - 10957.5;
  const meanLonDeg = (((280.460 + 0.9856474 * daysSinceJ2000) % 360) + 360) % 360;
  const meanAnomRad = ((((357.528 + 0.9856003 * daysSinceJ2000) % 360) + 360) % 360) * DEG2RAD;
  const eclipticLonDeg =
    (((meanLonDeg + 1.915 * Math.sin(meanAnomRad) + 0.020 * Math.sin(2 * meanAnomRad)) % 360) + 360) % 360;
  const eclipticLonRad = eclipticLonDeg * DEG2RAD;
  const obliquityRad = (23.439 - 0.0000004 * daysSinceJ2000) * DEG2RAD;

  const sinDec = Math.sin(obliquityRad) * Math.sin(eclipticLonRad);
  const declinationDeg = Math.asin(Math.max(-1, Math.min(1, sinDec))) * RAD2DEG;

  // Exact Right Ascension α and Equation of Time: EoT = (L - α) * 4 minutes
  const raDeg =
    (((Math.atan2(Math.cos(obliquityRad) * Math.sin(eclipticLonRad), Math.cos(eclipticLonRad)) *
      RAD2DEG) %
      360) +
      360) %
    360;
  let deltaLonDeg = meanLonDeg - raDeg;
  if (deltaLonDeg > 180) deltaLonDeg -= 360;
  if (deltaLonDeg < -180) deltaLonDeg += 360;
  const eotMin = deltaLonDeg * 4;

  const utcHours =
    dt.getUTCHours() + dt.getUTCMinutes() / 60 + dt.getUTCSeconds() / 3600 + eotMin / 60;
  const lon = normalizeLon((12 - utcHours) * 15);

  return {
    lat: Number(declinationDeg.toFixed(2)),
    lon: Number(lon.toFixed(2)),
    declinationDeg: Number(declinationDeg.toFixed(2)),
  };
}

/**
 * Exact solar altitude / elevation angle in degrees [-90, +90] at (latDeg, lonDeg)
 * for a given subsolar point:
 *   > 0°  : daylight
 *   0°..-6° : civil twilight (golden hour / sunset / sunrise)
 *   -6°..-12° : nautical twilight
 *   -12°..-18° : astronomical twilight
 *   < -18° : full astronomical night
 */
export function computeSolarElevationDeg(
  latDeg: number,
  lonDeg: number,
  subsolar: SubsolarPoint
): number {
  const latR = latDeg * DEG2RAD;
  const decR = subsolar.lat * DEG2RAD;
  const haR = (lonDeg - subsolar.lon) * DEG2RAD;
  const sinAlt =
    Math.sin(latR) * Math.sin(decR) + Math.cos(latR) * Math.cos(decR) * Math.cos(haR);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD2DEG;
}

/**
 * Generates a geodesic circle ring on the WGS84 sphere around a center (lat, lon)
 * with angular radius `radiusDeg`, split cleanly if it crosses the antimeridian when used as a line,
 * or clamped cleanly for local footprints.
 */
export function buildSphericalCapRing(
  centerLatDeg: number,
  centerLonDeg: number,
  radiusDeg: number,
  segments = 96
): Array<[number, number]> {
  const lat1 = centerLatDeg * DEG2RAD;
  const lon1 = centerLonDeg * DEG2RAD;
  const d = Math.max(1, Math.min(179, radiusDeg)) * DEG2RAD;
  const ring: Array<[number, number]> = [];

  for (let i = 0; i <= segments; i++) {
    const bearing = (i / segments) * 2 * Math.PI;
    const sinLat2 =
      Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing);
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
    const y = Math.sin(bearing) * Math.sin(d) * Math.cos(lat1);
    const x = Math.cos(d) - Math.sin(lat1) * Math.sin(lat2);
    const lon2 = normalizeLon((lon1 + Math.atan2(y, x)) * RAD2DEG);
    const clampedLat = Math.max(-85, Math.min(85, lat2 * RAD2DEG));
    ring.push([Number(lon2.toFixed(3)), Number(clampedLat.toFixed(3))]);
  }
  return ring;
}

function splitRingAtAntimeridian(ring: Array<[number, number]>): Array<Array<[number, number]>> {
  if (ring.length < 2) return [];
  const segs: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [ring[0]];
  for (let i = 1; i < ring.length; i++) {
    if (Math.abs(ring[i][0] - cur[cur.length - 1][0]) > 170) {
      if (cur.length >= 2) segs.push(cur);
      cur = [ring[i]];
    } else {
      cur.push(ring[i]);
    }
  }
  if (cur.length >= 2) segs.push(cur);
  return segs;
}

/**
 * Computes the exact spherical Solar Day/Night Terminator GeoJSON FeatureCollection
 * (solving sin(lat)*sin(dec) + cos(lat)*cos(dec)*cos(ha) = sin(-depression) accurately).
 */
export function buildSolarTerminatorGeoJson(subsolar: SubsolarPoint): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: { kind: 'night-core' | 'twilight-penumbra' };
    geometry: { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
  }>;
} {
  const decRad = subsolar.lat * DEG2RAD;
  const subLonRad = subsolar.lon * DEG2RAD;
  const safeDecRad = Math.abs(decRad) < 0.015 ? (decRad >= 0 ? 0.015 : -0.015) : decRad;
  const nightPoleLat = safeDecRad > 0 ? -85 : 85;

  const buildNightPolygon = (solarDepressionDeg: number): Array<[number, number]> => {
    const targetSinAlt = Math.sin(-solarDepressionDeg * DEG2RAD);
    const pts: Array<[number, number]> = [];
    const steps = 144;
    for (let i = 0; i <= steps; i++) {
      const lonDeg = -180 + (i / steps) * 360;
      const ha = lonDeg * DEG2RAD - subLonRad;
      // Solve a*sin(lat) + b*cos(lat) = targetSinAlt -> r*sin(lat + phi) = targetSinAlt
      const a = Math.sin(safeDecRad);
      const b = Math.cos(safeDecRad) * Math.cos(ha);
      const r = Math.hypot(a, b);
      let latDeg: number;
      if (r < 1e-6) {
        latDeg = nightPoleLat;
      } else {
        const ratio = targetSinAlt / r;
        if (ratio >= 1) {
          latDeg = safeDecRad > 0 ? 85 : -85;
        } else if (ratio <= -1) {
          latDeg = nightPoleLat;
        } else {
          // Two roots in [-90, 90]: pick the one on the side transitioning toward the night pole
          const phi = Math.atan2(b, a);
          const alpha = Math.asin(ratio);
          const cand1 = normalizeLon(((alpha - phi) * RAD2DEG));
          const cand2 = normalizeLon((((Math.PI - alpha) - phi) * RAD2DEG));
          const valid1 = cand1 >= -90 && cand1 <= 90;
          const valid2 = cand2 >= -90 && cand2 <= 90;
          if (valid1 && !valid2) {
            latDeg = cand1;
          } else if (valid2 && !valid1) {
            latDeg = cand2;
          } else {
            // Both valid near equinox: choose the root closer to the zero-depression terminator
            const zeroLat = Math.atan(-Math.cos(ha) / Math.tan(safeDecRad)) * RAD2DEG;
            latDeg = Math.abs(cand1 - zeroLat) <= Math.abs(cand2 - zeroLat) ? cand1 : cand2;
          }
        }
      }
      pts.push([Number(lonDeg.toFixed(2)), Number(Math.max(-85, Math.min(85, latDeg)).toFixed(3))]);
    }
    pts.push([180, nightPoleLat]);
    pts.push([-180, nightPoleLat]);
    pts.push(pts[0]);
    return pts;
  };

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { kind: 'twilight-penumbra' },
        geometry: {
          type: 'Polygon',
          coordinates: [buildNightPolygon(0)],
        },
      },
      {
        type: 'Feature',
        properties: { kind: 'night-core' },
        geometry: {
          type: 'Polygon',
          coordinates: [buildNightPolygon(6)],
        },
      },
    ],
  };
}

/**
 * Generates realistic Northern & Southern Auroral Oval bands directly on the 3D Earth globe,
 * dynamically sized and tinted from live NOAA SWPC Kp index and IMF Bz component.
 */
export function buildAuroralOvalsGeoJson(
  kpIndex: number | null,
  bzGsmNt: number | null,
  subsolarLon: number
): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: {
      hemisphere: 'north' | 'south';
      band: 'outer' | 'core';
      color: string;
      opacity: number;
      kp: number;
      equatorwardLat: number;
    };
    geometry: { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
  }>;
} {
  const kp = Math.max(0, Math.min(9, kpIndex ?? 1.5));
  const bzBoost = bzGsmNt !== null && bzGsmNt < -3 ? Math.min(3.5, Math.abs(bzGsmNt + 3) * 0.35) : 0;
  const equatorwardLat = Math.max(40, computeAuroraOvalMinLatitude(kp) - bzBoost);
  const midnightLon = normalizeLon(subsolarLon + 180);

  const outerColor = kp >= 6 ? '#c026d3' : kp >= 4 ? '#22d3ee' : '#10b981';
  const coreColor = kp >= 6 ? '#f0abfc' : kp >= 4 ? '#34d399' : '#6ee7b7';
  const intensityOpacity = Math.min(0.76, 0.28 + kp * 0.055);

  const buildOvalAnnulus = (
    hemisphere: 'north' | 'south',
    outerEqLat: number,
    widthDeg: number
  ): Array<Array<[number, number]>> => {
    const sign = hemisphere === 'north' ? 1 : -1;
    const magPoleLon = hemisphere === 'north' ? -72.7 : 107.3;
    const steps = 96;
    const outerRing: Array<[number, number]> = [];
    const innerRing: Array<[number, number]> = [];

    for (let i = 0; i <= steps; i++) {
      const lon = -180 + (i / steps) * 360;
      const dNight = Math.cos(((lon - midnightLon) * Math.PI) / 180);
      const dMag = Math.cos(((lon - magPoleLon) * Math.PI) / 180);
      const localEqLat = Math.max(
        38,
        Math.min(79, outerEqLat - dNight * 2.8 - dMag * 2.2)
      );
      const localInnerLat = Math.min(84.5, localEqLat + widthDeg);
      outerRing.push([Number(lon.toFixed(2)), Number((sign * localEqLat).toFixed(3))]);
      innerRing.push([Number(lon.toFixed(2)), Number((sign * localInnerLat).toFixed(3))]);
    }

    const bandPoly: Array<[number, number]> = [...outerRing, ...innerRing.reverse(), outerRing[0]];
    return [bandPoly];
  };

  const outerWidth = Math.min(13, 6.5 + kp * 0.65);
  const coreWidth = outerWidth * 0.45;

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          hemisphere: 'north',
          band: 'outer',
          color: outerColor,
          opacity: intensityOpacity * 0.56,
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildOvalAnnulus('north', equatorwardLat - 1.4, outerWidth),
        },
      },
      {
        type: 'Feature',
        properties: {
          hemisphere: 'north',
          band: 'core',
          color: coreColor,
          opacity: intensityOpacity,
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildOvalAnnulus('north', equatorwardLat + 0.6, coreWidth),
        },
      },
      {
        type: 'Feature',
        properties: {
          hemisphere: 'south',
          band: 'outer',
          color: outerColor,
          opacity: intensityOpacity * 0.5,
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildOvalAnnulus('south', equatorwardLat - 1.2, outerWidth),
        },
      },
      {
        type: 'Feature',
        properties: {
          hemisphere: 'south',
          band: 'core',
          color: coreColor,
          opacity: intensityOpacity * 0.92,
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildOvalAnnulus('south', equatorwardLat + 0.6, coreWidth),
        },
      },
    ],
  };
}

/**
 * Builds ALL orbital & spatial layers directly on the 3D Globe so users can see everything simultaneously:
 * - Equatorward Aurora Horizon View-Lines (North & South)
 * - ISS Live 90-min Ground Track + 2,250 km Visibility Footprint Ring + Live ISS Marker
 * - Near-Earth Asteroid Flyby Trajectories + Closest-Approach Sub-Earth Markers
 * - NASA CNEOS Atmospheric Fireballs / Bolides
 * - Active IAU Meteor Shower Radiant Zenith Points
 * - South Atlantic Anomaly (SAA) Geomagnetic Weak-Shield Radiation Zone
 * - Subsolar Solar Flux / Radio HF Footprint
 */
export function buildComprehensiveSpaceGlobeGeoJson(
  subsolar: SubsolarPoint,
  spaceWeather: SpaceWeatherData | null,
  referenceTimeMs: number = Date.now()
): {
  tracks: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        id: string;
        eventId: string;
        kind: 'aurora-viewline' | 'iss-track' | 'iss-footprint' | 'asteroid-track' | 'saa-ring' | 'bolide-track';
        color: string;
        width: number;
        dashed: boolean;
      };
      geometry: { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> };
    }>;
  };
  zones: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        id: string;
        eventId: string;
        kind: 'saa-zone' | 'solar-blackout-zone';
        color: string;
        opacity: number;
      };
      geometry: { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
    }>;
  };
  points: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: SpaceGlobePointProperties;
      geometry: { type: 'Point'; coordinates: [number, number] };
    }>;
  };
} {
  const kp = Math.max(0, Math.min(9, spaceWeather?.kpIndex ?? 1.5));
  const bzNt = spaceWeather?.bzGsmNt ?? null;
  const bzBoost = bzNt !== null && bzNt < -3 ? Math.min(3.5, Math.abs(bzNt + 3) * 0.35) : 0;
  const equatorwardLat = Math.max(40, computeAuroraOvalMinLatitude(kp) - bzBoost);
  const midnightLon = normalizeLon(subsolar.lon + 180);

  const trackFeatures: Array<{
    type: 'Feature';
    properties: {
      id: string;
      eventId: string;
      kind: 'aurora-viewline' | 'iss-track' | 'iss-footprint' | 'asteroid-track' | 'saa-ring' | 'bolide-track';
      color: string;
      width: number;
      dashed: boolean;
    };
    geometry: { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> };
  }> = [];

  const zoneFeatures: Array<{
    type: 'Feature';
    properties: {
      id: string;
      eventId: string;
      kind: 'saa-zone' | 'solar-blackout-zone';
      color: string;
      opacity: number;
    };
    geometry: { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
  }> = [];

  const pointFeatures: Array<{
    type: 'Feature';
    properties: SpaceGlobePointProperties;
    geometry: { type: 'Point'; coordinates: [number, number] };
  }> = [];

  // 1. Aurora Horizon View-Lines (~7.5° equatorward of the overhead oval, where auroras are visible low on the horizon)
  const buildViewLine = (hemisphere: 'north' | 'south'): Array<[number, number]> => {
    const sign = hemisphere === 'north' ? 1 : -1;
    const magPoleLon = hemisphere === 'north' ? -72.7 : 107.3;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 96; i++) {
      const lon = -180 + (i / 96) * 360;
      const dNight = Math.cos(((lon - midnightLon) * Math.PI) / 180);
      const dMag = Math.cos(((lon - magPoleLon) * Math.PI) / 180);
      const viewLat = Math.max(31, Math.min(75, equatorwardLat - 7.5 - dNight * 2.8 - dMag * 2.2));
      pts.push([Number(lon.toFixed(2)), Number((sign * viewLat).toFixed(2))]);
    }
    return pts;
  };

  const viewLineColor = kp >= 6 ? '#f0abfc' : kp >= 4 ? '#34d399' : '#10b981';
  trackFeatures.push(
    {
      type: 'Feature',
      properties: {
        id: 'aurora-viewline-north',
        eventId: 'aurora-north',
        kind: 'aurora-viewline',
        color: viewLineColor,
        width: 1.8,
        dashed: true,
      },
      geometry: { type: 'MultiLineString', coordinates: [buildViewLine('north')] },
    },
    {
      type: 'Feature',
      properties: {
        id: 'aurora-viewline-south',
        eventId: 'aurora-south',
        kind: 'aurora-viewline',
        color: viewLineColor,
        width: 1.6,
        dashed: true,
      },
      geometry: { type: 'MultiLineString', coordinates: [buildViewLine('south')] },
    }
  );

  // 2. South Atlantic Anomaly (SAA) — Weak geomagnetic shield zone (-26°S, -48°W)
  const saaRing = buildSphericalCapRing(-26, -48, 19, 72);
  zoneFeatures.push({
    type: 'Feature',
    properties: {
      id: 'saa-radiation-zone',
      eventId: 'saa-zone',
      kind: 'saa-zone',
      color: '#a855f7',
      opacity: 0.12,
    },
    geometry: { type: 'Polygon', coordinates: [saaRing] },
  });
  trackFeatures.push({
    type: 'Feature',
    properties: {
      id: 'saa-radiation-ring',
      eventId: 'saa-zone',
      kind: 'saa-ring',
      color: '#c084fc',
      width: 1.3,
      dashed: true,
    },
    geometry: { type: 'MultiLineString', coordinates: splitRingAtAntimeridian(saaRing) },
  });
  pointFeatures.push({
    type: 'Feature',
    properties: {
      id: 'space-saa-core',
      eventId: 'saa-zone',
      kind: 'saa',
      topic: 'geomagnetic',
      title: 'Anomalie Magnétique Atlantique Sud (SAA)',
      subtitle: 'Bouclier magnétique affaibli · Ceinture de Van Allen interne',
      detail:
        'Zone où le champ magnétique terrestre est le plus faible (~22 000 nT) : flux accru de protons énergétiques pour les satellites LEO, le télescope Hubble et l’ISS.',
      color: '#c084fc',
      scale: 0.85,
      lat: -26,
      lon: -48,
    },
    geometry: { type: 'Point', coordinates: [-48, -26] },
  });

  // 3. Subsolar Solar X-Ray & Radio HF Point (+ Blackout Zone when R1+ or M/X flare active)
  const latestFlare = spaceWeather?.latestFlares?.[0];
  const hasRadioImpact =
    (spaceWeather?.radioBlackoutScale && spaceWeather.radioBlackoutScale !== 'R0') ||
    Boolean(latestFlare && /^[MX]/i.test(latestFlare.classType));

  if (hasRadioImpact) {
    const solarCap = buildSphericalCapRing(subsolar.lat, subsolar.lon, 34, 72);
    if (splitRingAtAntimeridian(solarCap).length === 1) {
      zoneFeatures.push({
        type: 'Feature',
        properties: {
          id: 'solar-blackout-zone',
          eventId: 'solar-zenith',
          kind: 'solar-blackout-zone',
          color: '#f59e0b',
          opacity: 0.14,
        },
        geometry: { type: 'Polygon', coordinates: [solarCap] },
      });
    }
  }

  pointFeatures.push({
    type: 'Feature',
    properties: {
      id: 'space-subsolar-point',
      eventId: 'solar-zenith',
      kind: 'solar',
      topic: 'flares',
      title: `Zénith solaire · Radio ${spaceWeather?.radioBlackoutScale ?? 'R0'}`,
      subtitle: latestFlare
        ? `Dernière éruption GOES : Classe ${latestFlare.classType}`
        : `Flux solaire F10.7 : ${spaceWeather?.f107Flux ?? 135} sfu`,
      detail:
        'Point subsolaire recevant le rayonnement X et UV maximal du Soleil en direct. Les éruptions solaires y provoquent les atténuations radio HF côté jour.',
      color: '#fbbf24',
      scale: 0.95,
      lat: subsolar.lat,
      lon: subsolar.lon,
    },
    geometry: { type: 'Point', coordinates: [subsolar.lon, subsolar.lat] },
  });

  // 4. Auroral Borealis & Australis Core Landmarks
  pointFeatures.push(
    {
      type: 'Feature',
      properties: {
        id: 'space-aurora-north',
        eventId: 'aurora-north',
        kind: 'aurora',
        topic: 'aurora',
        title: `Ovale d'aurores boréales · Kp ${kp.toFixed(1)}`,
        subtitle: `Seuil zénithal ~${equatorwardLat.toFixed(0)}° N · Horizon ~${Math.max(32, equatorwardLat - 7.5).toFixed(0)}° N`,
        detail:
          'Anneau lumineux créé par la précipitation des électrons du vent solaire entre 100 et 300 km d’altitude autour du pôle géomagnétique Nord.',
        color: kp >= 5 ? '#e879f9' : '#34d399',
        scale: 0.95,
        lat: Math.min(72, equatorwardLat + 2),
        lon: midnightLon,
      },
      geometry: { type: 'Point', coordinates: [midnightLon, Math.min(72, equatorwardLat + 2)] },
    },
    {
      type: 'Feature',
      properties: {
        id: 'space-aurora-south',
        eventId: 'aurora-south',
        kind: 'aurora',
        topic: 'aurora',
        title: `Ovale d'aurores australes · Kp ${kp.toFixed(1)}`,
        subtitle: `Seuil zénithal ~${equatorwardLat.toFixed(0)}° S`,
        detail:
          'Aurores australes conjuguées autour de l’Antarctique et de l’océan Austral (visibles jusqu’en Tasmanie et Nouvelle-Zélande lors des tempêtes G2+).',
        color: kp >= 5 ? '#e879f9' : '#2dd4bf',
        scale: 0.9,
        lat: -Math.min(72, equatorwardLat + 2),
        lon: midnightLon,
      },
      geometry: { type: 'Point', coordinates: [midnightLon, -Math.min(72, equatorwardLat + 2)] },
    }
  );

  // 5. Live International Space Station (ISS) + 90-min Orbit + Horizon Visibility Ring (synced to referenceTimeMs)
  const iss = spaceWeather?.iss;
  if (iss) {
    const issState = computeIss3dOrbitState(iss, referenceTimeMs, 24);
    const footprintRadiusDeg = Math.max(12, Math.min(26, (iss.footprintKm / 2 / EARTH_RADIUS_KM) * RAD2DEG));
    const issFootprintRing = buildSphericalCapRing(
      issState.currentLat,
      issState.currentLon,
      footprintRadiusDeg,
      72
    );
    trackFeatures.push({
      type: 'Feature',
      properties: {
        id: 'iss-visibility-footprint',
        eventId: 'iss-live',
        kind: 'iss-footprint',
        color: '#7dd3fc',
        width: 1.35,
        dashed: true,
      },
      geometry: {
        type: 'MultiLineString',
        coordinates: splitRingAtAntimeridian(issFootprintRing),
      },
    });

    pointFeatures.push({
      type: 'Feature',
      properties: {
        id: 'space-iss-live',
        eventId: 'iss-live',
        kind: 'iss',
        topic: 'iss_bolides',
        title: 'Station Spatiale Internationale (ISS)',
        subtitle: `Alt. ${issState.currentAltKm} km · ${iss.velocityKmh.toLocaleString('fr-FR')} km/h (7,66 km/s) · ${
          iss.visibility === 'daylight' ? 'Côté éclairé' : 'Dans l’ombre terrestre'
        }`,
        detail:
          'Position orbitale réelle (inclinaison 51,64°, période 92,7 min). Le cercle bleu indique la zone au sol (~2 250 km) d’où l’ISS est au-dessus de l’horizon.',
        color: '#38bdf8',
        scale: 1.08,
        lat: issState.currentLat,
        lon: issState.currentLon,
      },
      geometry: { type: 'Point', coordinates: [issState.currentLon, issState.currentLat] },
    });
  }

  // 6. Near-Earth Asteroids (NASA JPL CNEOS): true 3D hyperbolic trajectory is rendered in 3D space
  // by volumetric-space-3d; place clickable sub-Earth nadir markers at the EXACT live current position!
  for (const neo of (spaceWeather?.nearEarthAsteroids ?? []).slice(0, 10)) {
    const state = computeKeplerianFlybyState(neo, referenceTimeMs, 16);
    const neoColor = neo.isPotentiallyHazardous
      ? '#f43f5e'
      : neo.distanceLd <= 3
        ? '#fb923c'
        : '#fbbf24';

    pointFeatures.push({
      type: 'Feature',
      properties: {
        id: neo.id,
        eventId: neo.id,
        kind: 'asteroid',
        topic: 'asteroids',
        title: `Astéroïde ${neo.name}`,
        subtitle: `Actuel : ${state.currentDistanceLd.toFixed(2)} DL (${state.currentAltitudeKm.toLocaleString('fr-FR')} km) · ${state.currentSpeedKms.toFixed(1)} km/s · ${state.currentStatusLabel}`,
        detail: `Orbite hyperbolique 3D (e = ${state.eccentricity}, périgée ${neo.distanceLd.toFixed(2)} DL · ${neo.distanceKm.toLocaleString('fr-FR')} km, diamètre ~${neo.estimatedDiameterM} m). ${
          neo.isPotentiallyHazardous
            ? 'Classé géocroiseur potentiellement dangereux (PHA) par la NASA CNEOS, sans risque de collision.'
            : 'Passage suivi par le radar planétaire NASA JPL CNEOS. Aucun risque d’impact.'
        }`,
        color: neoColor,
        scale: neo.distanceLd <= 3 ? 1.02 : 0.88,
        lat: state.currentLat,
        lon: state.currentLon,
      },
      geometry: { type: 'Point', coordinates: [state.currentLon, state.currentLat] },
    });
  }

  // 7. NASA CNEOS Atmospheric Fireballs / Bolides (clean impact beacon; full real 3D entry trajectory appears on hover)
  for (const fb of (spaceWeather?.fireballs ?? []).slice(0, 10)) {
    const bolideTraj = computeBolide3dTrajectory(fb, 10);
    pointFeatures.push({
      type: 'Feature',
      properties: {
        id: fb.id,
        eventId: fb.id,
        kind: 'fireball',
        topic: 'iss_bolides',
        title: `Bolide atmosphérique (${fb.energyKt} kt TNT)`,
        subtitle: `${fb.dateUtc.slice(0, 10)} · Entrée ${bolideTraj.entryAltKm}→${bolideTraj.detAltKm} km · ${bolideTraj.entryAngleDeg}°${
          fb.velocityKms ? ` · ${fb.velocityKms} km/s` : ''
        }`,
        detail:
          'Météoroïde détecté par les capteurs infrarouges américains et catalogué par la NASA CNEOS lors de son entrée lumineuse dans la haute atmosphère.',
        color: '#f97316',
        scale: 0.9,
        lat: fb.latitude,
        lon: fb.longitude,
      },
      geometry: { type: 'Point', coordinates: [fb.longitude, fb.latitude] },
    });
  }

  // 8. Active Meteor Showers Radiant Sub-Points
  for (const ms of spaceWeather?.meteorShowers ?? []) {
    pointFeatures.push({
      type: 'Feature',
      properties: {
        id: `meteor-${ms.id}`,
        eventId: `meteor-${ms.id}`,
        kind: 'meteor',
        topic: 'iss_bolides',
        title: `Étoiles filantes · ${ms.name}`,
        subtitle: `Pic ${ms.peakDateLabel} · ~${ms.zhr} météores/h · ${ms.velocityKms} km/s`,
        detail: `Essaim issu de ${ms.parentBody}. Point du globe où le radiant céleste culmine actuellement au zénith.`,
        color: '#a78bfa',
        scale: 0.84,
        lat: ms.radiantLat,
        lon: ms.radiantLon,
      },
      geometry: { type: 'Point', coordinates: [ms.radiantLon, ms.radiantLat] },
    });
  }

  return {
    tracks: { type: 'FeatureCollection', features: trackFeatures },
    zones: { type: 'FeatureCollection', features: zoneFeatures },
    points: { type: 'FeatureCollection', features: pointFeatures },
  };
}

/**
 * Legacy-compatible wrapper returning point landmarks.
 */
export function buildOrbitalSpacePointsGeoJson(
  subsolar: SubsolarPoint,
  spaceWeather: SpaceWeatherData | null
) {
  return buildComprehensiveSpaceGlobeGeoJson(subsolar, spaceWeather).points;
}

/**
 * Synthesizes concrete, plain-French Earth impacts ("Ce que ça fait pour moi sur Terre")
 * combining live space telemetry (Auroras, Asteroids, ISS, Solar Flares, Kp, SAA) with
 * the user's real Earth position and local cloud cover / UV!
 */
export function computePersonalEarthSpaceImpact(
  spaceWeather: SpaceWeatherData | null,
  targetLocation: Pick<GeoLocation, 'name' | 'latitude' | 'longitude'> | null,
  fallbackCenter: { lat: number; lon: number },
  localCloudCoverPct: number | null = null,
  localUvIndex: number | null = null
): PersonalEarthSpaceImpact {
  const lat = targetLocation ? targetLocation.latitude : fallbackCenter.lat;
  const lon = targetLocation ? targetLocation.longitude : fallbackCenter.lon;
  const referenceName = targetLocation?.name || 'Position sur le globe';
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'O';
  const referenceCoordsLabel = `${Math.abs(lat).toFixed(1)}° ${ns}, ${Math.abs(lon).toFixed(1)}° ${ew}`;

  const kp = spaceWeather?.kpIndex ?? 1.5;
  const bzNt = spaceWeather?.bzGsmNt ?? null;
  const rScale = spaceWeather?.radioBlackoutScale ?? 'R0';
  const sScale = spaceWeather?.solarRadiationScale ?? 'S0';
  const gScale = spaceWeather?.geomagneticScale ?? 'G0';

  // 1. Aurora + Local Cloud Cover check
  const auroraEst = estimateAuroraVisibility(kp, lat, bzNt);
  const horizonDirection =
    Math.abs(lat) >= 66
      ? 'Au zénith et tout autour de vous'
      : lat >= 0
        ? 'Vers l’horizon Nord'
        : 'Vers l’horizon Sud';
  const roundedClouds =
    localCloudCoverPct !== null && Number.isFinite(localCloudCoverPct)
      ? Math.max(0, Math.min(100, Math.round(localCloudCoverPct)))
      : null;
  const skyClearEnough = roundedClouds === null ? true : roundedClouds <= 55;

  let skyVerdict: string;
  if (auroraEst.probabilityPct >= 35) {
    if (roundedClouds !== null && roundedClouds > 65) {
      skyVerdict = `Activité aurorale favorable (${auroraEst.probabilityPct} %), mais votre ciel est couvert à ${roundedClouds} % : cherchez une éclaircie loin des lumières urbaines.`;
    } else if (roundedClouds !== null) {
      skyVerdict = `Ciel favorable (${roundedClouds} % de nuages) et ${auroraEst.probabilityPct} % de chance d’aurores ${horizonDirection.toLowerCase()} dès la nuit noire !`;
    } else {
      skyVerdict = `${auroraEst.probabilityPct} % de probabilité d’observer des aurores ${horizonDirection.toLowerCase()} sous ciel dégagé.`;
    }
  } else if (roundedClouds !== null) {
    skyVerdict =
      roundedClouds <= 35
        ? `Pas d’aurore prévue à votre latitude (${auroraEst.probabilityPct} %), mais ciel bien dégagé (${roundedClouds} % de nuages) idéal pour voir l’ISS et les étoiles filantes.`
        : roundedClouds <= 70
          ? `Aurores cantonnées aux hautes latitudes (${auroraEst.probabilityPct} %) · passages nuageux (${roundedClouds} %) au-dessus de vous.`
          : `Ciel très nuageux (${roundedClouds} % de nuages) au-dessus de votre position et activité aurorale calme à votre latitude.`;
  } else {
    skyVerdict = auroraEst.detail;
  }

  // 2. ISS Live Proximity
  const iss = spaceWeather?.iss ?? null;
  let issDistKm: number | null = null;
  let inFootprintNow = false;
  let issVerdict = 'Télémétrie orbitale ISS en cours de synchronisation.';
  if (iss) {
    issDistKm = haversineDistanceKm(lat, lon, iss.latitude, iss.longitude);
    const radiusKm = Math.round((iss.footprintKm || 4500) / 2);
    inFootprintNow = issDistKm <= radiusKm;
    if (inFootprintNow) {
      issVerdict = `L’ISS passe actuellement au-dessus de votre horizon (à ${issDistKm.toLocaleString(
        'fr-FR'
      )} km, alt. ${iss.altitudeKm} km) ! ${
        roundedClouds !== null && roundedClouds > 70
          ? 'Attention : nuages denses au-dessus de vous.'
          : 'Visible à l’œil nu comme une étoile brillante rapide à l’aube ou au crépuscule.'
      }`;
    } else {
      issVerdict = `L’ISS orbite actuellement à ${issDistKm.toLocaleString(
        'fr-FR'
      )} km de vous (${iss.velocityKmh.toLocaleString('fr-FR')} km/h, 1 tour de Terre toutes les 93 min).`;
    }
  }

  // 3. Asteroid Safety for Earth & User
  const asteroids = spaceWeather?.nearEarthAsteroids ?? [];
  const closestNeo = asteroids[0] ?? null;
  const hazardousCount = asteroids.filter((a) => a.isPotentiallyHazardous).length;
  const asteroidVerdict = closestNeo
    ? `Aucun danger pour vous sur Terre : ${asteroids.length} géocroiseurs suivis par la NASA, le plus proche (${
        closestNeo.name
      }, ~${closestNeo.estimatedDiameterM} m) passe à ${closestNeo.distanceLd.toFixed(
        2
      )} fois la distance Terre–Lune (${closestNeo.distanceKm.toLocaleString('fr-FR')} km).`
    : 'Aucun astéroïde géocroiseur menaçant détecté à proximité de la Terre.';

  // 4. Meteors & Bolides
  const topShower = spaceWeather?.meteorShowers?.[0] ?? null;
  const bolideCount = spaceWeather?.fireballs?.length ?? 0;
  const meteorVerdict = topShower
    ? `Essaim actif : ${topShower.name} (~${topShower.zhr} météores/h sous ciel noir, pic ${topShower.peakDateLabel}) · ${bolideCount} bolides atmosphériques récents enregistrés par la NASA.`
    : `${bolideCount} bolides atmosphériques récents détectés dans la haute atmosphère.`;

  // 5. Daily Tech & Health Impacts on Earth
  const saaDistKm = haversineDistanceKm(lat, lon, -26, -48);
  const insideSaa = saaDistKm <= 2100;

  const gpsTone: 'nominal' | 'caution' | 'alert' = kp >= 7 ? 'alert' : kp >= 5 ? 'caution' : 'nominal';
  const gridTone: 'nominal' | 'caution' | 'alert' = kp >= 7 ? 'alert' : kp >= 5.5 ? 'caution' : 'nominal';
  const radioTone: 'nominal' | 'caution' | 'alert' =
    rScale >= 'R3' || sScale >= 'S3'
      ? 'alert'
      : rScale !== 'R0' || sScale !== 'S0'
        ? 'caution'
        : 'nominal';
  const uvVal = localUvIndex !== null && Number.isFinite(localUvIndex) ? localUvIndex : null;
  const radTone: 'nominal' | 'caution' | 'alert' =
    sScale >= 'S2' || (uvVal !== null && uvVal >= 8)
      ? 'alert'
      : sScale !== 'S0' || insideSaa || (uvVal !== null && uvVal >= 5)
        ? 'caution'
        : 'nominal';

  const dailyTechImpacts: PersonalTechImpactItem[] = [
    {
      id: 'gps',
      domain: 'GPS, Téléphone & Drones',
      statusLabel:
        gpsTone === 'alert'
          ? 'Dégradation possible (5–15 m)'
          : gpsTone === 'caution'
            ? 'Légère scintillation'
            : 'Précision normale (±1–2 m)',
      tone: gpsTone,
      detail:
        gpsTone === 'nominal'
          ? 'Ionosphère calme : Waze, Google Maps, aviation et guidage agricole fonctionnent sans perturbation.'
          : 'L’activité géomagnétique perturbe légèrement les signaux satellites GNSS/GPS de haute précision.',
    },
    {
      id: 'grid',
      domain: 'Électricité & Électronique au sol',
      statusLabel:
        gridTone === 'alert'
          ? `Vigilance réseaux (${gScale})`
          : gridTone === 'caution'
            ? `Surveillance (${gScale})`
            : `100 % stable (${gScale})`,
      tone: gridTone,
      detail:
        gridTone === 'nominal'
          ? 'L’atmosphère et la magnétosphère protègent totalement vos appareils domestiques et le réseau électrique.'
          : 'Des courants induits géomagnétiques (GIC) sont surveillés par les opérateurs électriques des hautes latitudes.',
    },
    {
      id: 'radio',
      domain: 'Internet Satellite, Radio & Vols',
      statusLabel:
        radioTone === 'nominal' ? `Nominal (${rScale} · ${sScale})` : `Perturbations (${rScale} · ${sScale})`,
      tone: radioTone,
      detail:
        radioTone === 'nominal'
          ? 'Aucune coupure radio HF ni déroutement de vols long-courriers polaires en cours.'
          : 'Atténuation temporaire des ondes radio HF sur la face éclairée de la Terre et suivi accru pour l’aviation polaire.',
    },
    {
      id: 'radiation',
      domain: 'Rayonnement & Santé en surface',
      statusLabel:
        uvVal !== null
          ? `Bouclier terrestre actif · UV ${uvVal.toFixed(1)}`
          : insideSaa
            ? 'Zone SAA (satellites)'
            : 'Protégé au sol (S0)',
      tone: radTone,
      detail: insideSaa
        ? 'Vous êtes sous l’Anomalie de l’Atlantique Sud : sans danger au sol grâce à l’atmosphère, mais zone de radiation accrue pour les satellites à 400–800 km.'
        : uvVal !== null && uvVal >= 6
          ? `Les particules solaires sont bloquées par l’atmosphère, mais l’indice UV solaire au sol est élevé (${uvVal.toFixed(
              1
            )}) : protection solaire conseillée.`
          : 'L’atmosphère terrestre absorbe les rayons X et protons solaires : aucun effet biologique direct au niveau du sol.',
    },
  ];

  const overallStatus: 'nominal' | 'caution' | 'alert' =
    kp >= 6 || rScale >= 'R3' || sScale >= 'S2'
      ? 'alert'
      : kp >= 4.5 || auroraEst.probabilityPct >= 30 || inFootprintNow
        ? 'caution'
        : 'nominal';

  const overallHeadline =
    overallStatus === 'alert'
      ? `Tempête spatiale active (${gScale}) : aurores étendues et légères perturbations radio/GPS possibles.`
      : inFootprintNow
        ? `Ciel spatial animé : l’ISS passe près de votre horizon (${issDistKm} km) et la Terre vous protège intégralement.`
        : auroraEst.probabilityPct >= 30
          ? `Belle fenêtre d’aurores (${auroraEst.probabilityPct} %) à surveiller selon les nuages locaux.`
          : 'Bouclier magnétique calme : 0 danger d’astéroïde, GPS précis et protection atmosphérique maximale au sol.';

  return {
    referenceName,
    referenceCoordsLabel,
    overallStatus,
    overallHeadline,
    skyObservation: {
      auroraProbabilityPct: auroraEst.probabilityPct,
      auroraLabel: auroraEst.label,
      horizonDirection,
      cloudCoverPct: roundedClouds,
      skyClearEnough,
      verdict: skyVerdict,
    },
    issProximity: {
      available: Boolean(iss),
      distanceKm: issDistKm,
      inFootprintNow,
      altitudeKm: iss?.altitudeKm ?? 418,
      velocityKmh: iss?.velocityKmh ?? 27_580,
      verdict: issVerdict,
    },
    asteroidSafety: {
      totalTracked: asteroids.length,
      hazardousCount,
      closestName: closestNeo?.name ?? null,
      closestDistanceLd: closestNeo?.distanceLd ?? null,
      closestDistanceKm: closestNeo?.distanceKm ?? null,
      closestDiameterM: closestNeo?.estimatedDiameterM ?? null,
      verdict: asteroidVerdict,
    },
    meteorsAndBolides: {
      activeShowerName: topShower?.name ?? null,
      activeShowerZhr: topShower?.zhr ?? null,
      recentBolidesCount: bolideCount,
      verdict: meteorVerdict,
    },
    dailyTechImpacts,
  };
}

/**
 * Computes orbital visibility on the 3D globe.
 * When `keepSpaceAlwaysVisible` is true (default on the 3D Globe), `isOrbitalMode` remains true
 * across all zoom levels on the globe so space layers & the compact space HUD stay accessible everywhere!
 */
export function computeOrbitalVisibility(
  zoom: number,
  isGlobe: boolean,
  keepSpaceAlwaysVisible = true
): OrbitalVisibilityState {
  if (!isGlobe) {
    return { factor: 0, isOrbitalMode: false, regimeLabel: 'Carte 2D' };
  }
  const raw = (2.6 - zoom) / 1.25;
  const factor = Number(Math.max(0, Math.min(1, raw)).toFixed(3));
  const isOrbitalMode = keepSpaceAlwaysVisible ? true : factor >= 0.22;
  const regimeLabel =
    factor >= 0.7
      ? 'Espace orbital · Magnétosphère'
      : factor >= 0.22
        ? 'Haute orbite · Vue planétaire'
        : zoom >= 8
          ? 'Relief 3D & Spatial actif'
          : 'Globe 3D · Atmosphère & Espace';

  return { factor, isOrbitalMode, regimeLabel };
}
