import type { GlobalWeatherEvent } from '../types/weather';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;

export type ShockwaveKind = 'earthquake' | 'tsunami';

export interface ActiveShockwaveBurst {
  id: string;
  eventId: string;
  kind: ShockwaveKind;
  title: string;
  region: string;
  latitude: number;
  longitude: number;
  magnitude: number | null;
  severity: 'info' | 'orange' | 'red';
  startedAtMs: number;
  durationMs: number;
  maxRadiusKm: number;
  isNewAlert: boolean;
  loopAmbient: boolean;
}

export interface ShockwaveRingLineFeature {
  type: 'Feature';
  properties: {
    burstId: string;
    eventId: string;
    waveType: 'p-wave' | 's-wave' | 'surface-wave' | 'tsunami-lead' | 'tsunami-train';
    color: string;
    glowColor: string;
    opacity: number;
    width: number;
    radiusKm: number;
  };
  geometry: {
    type: 'LineString' | 'MultiLineString';
    coordinates: Array<[number, number]> | Array<Array<[number, number]>>;
  };
}

export interface ShockwaveFillFeature {
  type: 'Feature';
  properties: {
    burstId: string;
    eventId: string;
    color: string;
    opacity: number;
  };
  geometry: {
    type: 'Polygon';
    coordinates: Array<Array<[number, number]>>;
  };
}

export interface ShockwaveEpicenterFeature {
  type: 'Feature';
  properties: {
    burstId: string;
    eventId: string;
    kind: ShockwaveKind;
    color: string;
    pulseRadius: number;
    pulseOpacity: number;
    label: string;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
}

export interface ShockwaveFrameResult {
  rings: { type: 'FeatureCollection'; features: ShockwaveRingLineFeature[] };
  fills: { type: 'FeatureCollection'; features: ShockwaveFillFeature[] };
  epicenters: { type: 'FeatureCollection'; features: ShockwaveEpicenterFeature[] };
  telemetry: Array<{
    burstId: string;
    eventId: string;
    kind: ShockwaveKind;
    title: string;
    region: string;
    magnitude: number | null;
    progress: number;
    primaryFrontKm: number;
    secondaryFrontKm: number | null;
    latitude: number;
    longitude: number;
    isNewAlert: boolean;
  }>;
}

export function extractMagnitudeFromEvent(ev: GlobalWeatherEvent): number | null {
  const fromMag = ev.magnitude?.match(/M?\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (fromMag) return Number(fromMag[1]);
  const fromTitle = ev.title.match(/\bM\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (fromTitle) return Number(fromTitle[1]);
  return null;
}

export function computeShockwaveMaxRadiusKm(kind: ShockwaveKind, magnitude: number | null): number {
  if (kind === 'tsunami') {
    const m = magnitude ?? 7.2;
    return Math.round(Math.max(950, Math.min(2600, 950 + Math.max(0, m - 6.0) * 520)));
  }
  const m = magnitude ?? 5.0;
  return Math.round(Math.max(260, Math.min(1850, 260 + Math.max(0, m - 4.0) * 340)));
}

/**
 * Generates an antimeridian-safe geodesic circle (split into clean segments if it crosses ±180°
 * so MapLibre GL JS 3D Globe never renders horizontal wrap-around streaks in the Pacific Ring of Fire).
 */
export function buildSafeGeodesicRingSegments(
  centerLatDeg: number,
  centerLonDeg: number,
  radiusKm: number,
  steps = 48
): Array<Array<[number, number]>> {
  const lat1 = centerLatDeg * DEG2RAD;
  const lon1 = centerLonDeg * DEG2RAD;
  const d = Math.max(5, radiusKm) / EARTH_RADIUS_KM;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinD = Math.sin(d);
  const cosD = Math.cos(d);

  const raw: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const brng = (i / steps) * 2 * Math.PI;
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat1 * cosD + cosLat1 * sinD * Math.cos(brng))));
    const lon2 =
      lon1 + Math.atan2(Math.sin(brng) * sinD * cosLat1, cosD - sinLat1 * Math.sin(lat2));
    const lonDeg = ((((lon2 * RAD2DEG + 180) % 360) + 360) % 360) - 180;
    const latDeg = Math.max(-84, Math.min(84, lat2 * RAD2DEG));
    raw.push([Number(lonDeg.toFixed(3)), Number(latDeg.toFixed(3))]);
  }

  const segments: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = current[current.length - 1];
    const next = raw[i];
    if (Math.abs(next[0] - prev[0]) > 150) {
      if (current.length >= 2) segments.push(current);
      current = [next];
    } else {
      current.push(next);
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

/**
 * Creates a safe closed polygon only when the ring does NOT cross the antimeridian
 * (avoids MapLibre polygon inversion across ±180°).
 */
function buildSafeGeodesicFillPolygon(
  centerLatDeg: number,
  centerLonDeg: number,
  radiusKm: number,
  steps = 36
): Array<[number, number]> | null {
  const segs = buildSafeGeodesicRingSegments(centerLatDeg, centerLonDeg, radiusKm, steps);
  if (segs.length !== 1 || segs[0].length < 4) return null;
  const ring = [...segs[0]];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push(first);
  }
  return ring;
}

export function createShockwaveBurstFromEvent(
  ev: GlobalWeatherEvent,
  nowMs: number,
  options?: { isNewAlert?: boolean; loopAmbient?: boolean; durationMs?: number }
): ActiveShockwaveBurst {
  const kind: ShockwaveKind = ev.category === 'tsunami' ? 'tsunami' : 'earthquake';
  const magnitude = extractMagnitudeFromEvent(ev);
  const maxRadiusKm = computeShockwaveMaxRadiusKm(kind, magnitude);
  const isNewAlert = options?.isNewAlert ?? true;
  const defaultDuration = kind === 'tsunami' ? 11_500 : isNewAlert ? 9_500 : 7_200;

  return {
    id: `shock-${ev.id}-${nowMs}`,
    eventId: ev.id,
    kind,
    title: ev.title,
    region: ev.country || ev.source,
    latitude: ev.latitude,
    longitude: ev.longitude,
    magnitude,
    severity: ev.severity,
    startedAtMs: nowMs,
    durationMs: options?.durationMs ?? defaultDuration,
    maxRadiusKm,
    isNewAlert,
    loopAmbient: options?.loopAmbient ?? false,
  };
}

/**
 * Inspects incoming global alert feeds and identifies:
 * 1) Newly received seismic/tsunami alerts (IDs not yet in `seenIds`), triggering immediate high-energy shockwave bursts.
 * 2) When `isInitialSeed` is true, picks the highest-priority active tsunami or M>=4.5 earthquake so the user sees live propagation immediately.
 */
export function detectNewShockwaveAlerts(
  events: GlobalWeatherEvent[],
  seenIds: ReadonlySet<string>,
  nowMs: number,
  isInitialSeed = false
): {
  triggeredBursts: ActiveShockwaveBurst[];
  nextSeenIds: Set<string>;
} {
  const nextSeenIds = new Set<string>(seenIds);
  const seismicAndTsunami = events.filter(
    (ev) => ev.category === 'earthquake' || ev.category === 'tsunami'
  );

  for (const ev of seismicAndTsunami) {
    nextSeenIds.add(ev.id);
  }

  if (seismicAndTsunami.length === 0) {
    return { triggeredBursts: [], nextSeenIds };
  }

  const scoreEvent = (ev: GlobalWeatherEvent): number => {
    const mag = extractMagnitudeFromEvent(ev) ?? 4.5;
    const catBonus = ev.category === 'tsunami' ? 20 : 0;
    const sevBonus = ev.severity === 'red' ? 10 : ev.severity === 'orange' ? 4 : 0;
    return catBonus + sevBonus + mag;
  };

  if (isInitialSeed) {
    const topEvents = [...seismicAndTsunami]
      .sort((a, b) => scoreEvent(b) - scoreEvent(a))
      .slice(0, 3);
    const triggeredBursts = topEvents.map((ev, idx) =>
      createShockwaveBurstFromEvent(ev, nowMs - idx * 1400, {
        isNewAlert: idx === 0,
        loopAmbient: true,
        durationMs: ev.category === 'tsunami' ? 10_500 : 8_200,
      })
    );
    return { triggeredBursts, nextSeenIds };
  }

  const brandNew = seismicAndTsunami
    .filter((ev) => !seenIds.has(ev.id))
    .sort((a, b) => scoreEvent(b) - scoreEvent(a))
    .slice(0, 4);

  const triggeredBursts = brandNew.map((ev, idx) =>
    createShockwaveBurstFromEvent(ev, nowMs + idx * 350, {
      isNewAlert: true,
      loopAmbient: false,
    })
  );

  return { triggeredBursts, nextSeenIds };
}

/**
 * Computes the complete multi-wave propagation geometry (P-waves, S-waves, surface waves,
 * or hydrodynamic tsunami wave trains + epicentral energy halo) at timestamp `nowMs`.
 */
export function buildShockwaveFrame(
  bursts: ActiveShockwaveBurst[],
  nowMs: number,
  ringSteps = 44
): ShockwaveFrameResult {
  const ringFeatures: ShockwaveRingLineFeature[] = [];
  const fillFeatures: ShockwaveFillFeature[] = [];
  const epicenterFeatures: ShockwaveEpicenterFeature[] = [];
  const telemetry: ShockwaveFrameResult['telemetry'] = [];

  for (const burst of bursts) {
    const rawElapsed = nowMs - burst.startedAtMs;
    if (rawElapsed < 0) continue;

    const rawProgress = rawElapsed / Math.max(1000, burst.durationMs);
    if (!burst.loopAmbient && rawProgress >= 1) continue;

    const progress = burst.loopAmbient ? rawProgress % 1 : Math.min(1, rawProgress);
    // Smooth ease-out radial expansion mimicking physical geometric spreading
    const eased = 1 - Math.pow(1 - progress, 1.55);
    const fadeTail = Math.max(0, 1 - Math.pow(progress, 1.35));

    const pushRing = (
      waveType: ShockwaveRingLineFeature['properties']['waveType'],
      radiusKm: number,
      color: string,
      glowColor: string,
      opacity: number,
      width: number
    ) => {
      if (opacity < 0.03 || radiusKm < 12) return;
      const segs = buildSafeGeodesicRingSegments(burst.latitude, burst.longitude, radiusKm, ringSteps);
      if (segs.length === 0) return;
      ringFeatures.push({
        type: 'Feature',
        properties: {
          burstId: burst.id,
          eventId: burst.eventId,
          waveType,
          color,
          glowColor,
          opacity: Number(Math.max(0.03, Math.min(1, opacity)).toFixed(3)),
          width: Number(Math.max(1, width).toFixed(2)),
          radiusKm: Math.round(radiusKm),
        },
        geometry:
          segs.length === 1
            ? { type: 'LineString', coordinates: segs[0] }
            : { type: 'MultiLineString', coordinates: segs },
      });
    };

    if (burst.kind === 'tsunami') {
      // Hydrodynamic tsunami wavefront: bright aqua leading wall + 2 trailing wave train crests
      const leadKm = 35 + eased * burst.maxRadiusKm;
      const crest2Km = Math.max(0, leadKm - burst.maxRadiusKm * 0.16);
      const crest3Km = Math.max(0, leadKm - burst.maxRadiusKm * 0.31);

      pushRing('tsunami-lead', leadKm, '#a5f3fc', '#06b6d4', fadeTail * 0.96, 3.8 - progress * 1.4);
      if (crest2Km > 25) {
        pushRing('tsunami-train', crest2Km, '#22d3ee', '#0284c7', fadeTail * 0.72, 2.7 - progress * 0.9);
      }
      if (crest3Km > 25) {
        pushRing('tsunami-train', crest3Km, '#0ea5e9', '#0369a1', fadeTail * 0.46, 1.9 - progress * 0.6);
      }

      const fillRing = buildSafeGeodesicFillPolygon(burst.latitude, burst.longitude, leadKm, 32);
      if (fillRing && fadeTail > 0.05) {
        fillFeatures.push({
          type: 'Feature',
          properties: {
            burstId: burst.id,
            eventId: burst.eventId,
            color: '#06b6d4',
            opacity: Number((fadeTail * 0.16).toFixed(3)),
          },
          geometry: { type: 'Polygon', coordinates: [fillRing] },
        });
      }

      epicenterFeatures.push({
        type: 'Feature',
        properties: {
          burstId: burst.id,
          eventId: burst.eventId,
          kind: 'tsunami',
          color: '#22d3ee',
          pulseRadius: Number((8 + Math.sin(progress * Math.PI * 4) * 3.5).toFixed(1)),
          pulseOpacity: Number(Math.max(0.25, fadeTail * 0.85).toFixed(2)),
          label: `TSUNAMI · ${Math.round(leadKm)} km`,
        },
        geometry: { type: 'Point', coordinates: [burst.longitude, burst.latitude] },
      });

      telemetry.push({
        burstId: burst.id,
        eventId: burst.eventId,
        kind: 'tsunami',
        title: burst.title,
        region: burst.region,
        magnitude: burst.magnitude,
        progress: Number(progress.toFixed(3)),
        primaryFrontKm: Math.round(leadKm),
        secondaryFrontKm: crest2Km > 25 ? Math.round(crest2Km) : null,
        latitude: burst.latitude,
        longitude: burst.longitude,
        isNewAlert: burst.isNewAlert,
      });
    } else {
      // Seismic P-wave (fast leading compression front ~6.5 km/s) + S-wave (destructive shear front ~3.6 km/s) + surface ripple
      const pWaveKm = 28 + eased * burst.maxRadiusKm;
      const sWaveKm = 22 + eased * (burst.maxRadiusKm * 0.56);
      const surfaceKm = Math.max(0, eased * (burst.maxRadiusKm * 0.34));

      const sColor = burst.severity === 'red' || (burst.magnitude ?? 0) >= 6.0 ? '#f43f5e' : '#fb923c';
      pushRing('p-wave', pWaveKm, '#fde047', '#f59e0b', fadeTail * 0.9, 2.5 - progress * 0.9);
      pushRing('s-wave', sWaveKm, sColor, '#ef4444', fadeTail * 0.96, 3.8 - progress * 1.4);
      if (surfaceKm > 22) {
        pushRing('surface-wave', surfaceKm, '#fda4af', '#e11d48', fadeTail * 0.55, 2.0 - progress * 0.6);
      }

      const fillRing = buildSafeGeodesicFillPolygon(burst.latitude, burst.longitude, sWaveKm, 32);
      if (fillRing && fadeTail > 0.05) {
        fillFeatures.push({
          type: 'Feature',
          properties: {
            burstId: burst.id,
            eventId: burst.eventId,
            color: sColor,
            opacity: Number((fadeTail * 0.17).toFixed(3)),
          },
          geometry: { type: 'Polygon', coordinates: [fillRing] },
        });
      }

      epicenterFeatures.push({
        type: 'Feature',
        properties: {
          burstId: burst.id,
          eventId: burst.eventId,
          kind: 'earthquake',
          color: sColor,
          pulseRadius: Number((7.5 + Math.sin(progress * Math.PI * 5) * 3.2).toFixed(1)),
          pulseOpacity: Number(Math.max(0.28, fadeTail * 0.9).toFixed(2)),
          label: `${burst.magnitude ? `M${burst.magnitude.toFixed(1)}` : 'SÉISME'} · P ${Math.round(pWaveKm)} km`,
        },
        geometry: { type: 'Point', coordinates: [burst.longitude, burst.latitude] },
      });

      telemetry.push({
        burstId: burst.id,
        eventId: burst.eventId,
        kind: 'earthquake',
        title: burst.title,
        region: burst.region,
        magnitude: burst.magnitude,
        progress: Number(progress.toFixed(3)),
        primaryFrontKm: Math.round(pWaveKm),
        secondaryFrontKm: Math.round(sWaveKm),
        latitude: burst.latitude,
        longitude: burst.longitude,
        isNewAlert: burst.isNewAlert,
      });
    }
  }

  return {
    rings: { type: 'FeatureCollection', features: ringFeatures },
    fills: { type: 'FeatureCollection', features: fillFeatures },
    epicenters: { type: 'FeatureCollection', features: epicenterFeatures },
    telemetry,
  };
}
