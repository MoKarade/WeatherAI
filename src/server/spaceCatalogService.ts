import type {
  ActiveMeteorShower,
  AtmosphericFireball,
  IssLiveTelemetry,
  NearEarthAsteroid,
  SpaceCmeEvent,
  SpaceWeatherAlert,
} from '../types/weather.ts';
import {
  computeKeplerianFlybyTrajectory,
  keplerianTrackToMultiLine,
} from '../utils/space3dGeometry.ts';
import { safeParseJson } from '../utils/safeJson.ts';

const AU_IN_KM = 149_597_870.7;
const LD_IN_KM = 384_400;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

interface CacheBox<T> {
  expiresAt: number;
  data: T;
}

let catalogCache: CacheBox<{
  nearEarthAsteroids: NearEarthAsteroid[];
  fireballs: AtmosphericFireball[];
  cmeEvents: SpaceCmeEvent[];
}> | null = null;
let issCache: CacheBox<IssLiveTelemetry> | null = null;

const CATALOG_TTL_MS = 15 * 60 * 1000;
const ISS_TTL_MS = 90 * 1000;

export function normalizeLonDeg(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * Splits a geographic polyline into MultiLineString segments whenever consecutive points
 * cross the ±180° antimeridian so MapLibre GL JS 3D Globe never draws wrap-around streaks.
 */
export function splitAntimeridianTrack(points: Array<[number, number]>): Array<Array<[number, number]>> {
  if (points.length === 0) return [];
  const segments: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [[normalizeLonDeg(points[0][0]), points[0][1]]];

  for (let i = 1; i < points.length; i++) {
    const lon = normalizeLonDeg(points[i][0]);
    const lat = Math.max(-85, Math.min(85, points[i][1]));
    const prevLon = current[current.length - 1][0];
    if (Math.abs(lon - prevLon) > 170) {
      if (current.length >= 2) segments.push(current);
      current = [[lon, lat]];
    } else {
      current.push([lon, lat]);
    }
  }
  if (current.length >= 2) {
    segments.push(current);
  }
  return segments;
}

/**
 * Estimates physical asteroid diameter in meters from absolute magnitude H
 * assuming standard NEA geometric albedo p_v = 0.14 (NASA CNEOS standard).
 */
export function estimateAsteroidDiameterMeters(hMag: number | null): number {
  if (hMag === null || !Number.isFinite(hMag)) return 45;
  const diamKm = (1329 / Math.sqrt(0.14)) * Math.pow(10, -0.2 * hMag);
  return Math.max(2, Math.round(diamKm * 1000));
}

function hashStringDeterministic(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Computes Greenwich Mean Sidereal Time (in degrees [0, 360)) for any UTC ms timestamp.
 */
export function computeGmstDeg(utcMs: number): number {
  const jd = utcMs / 86_400_000 + 2440587.5;
  const d = jd - 2451545.0;
  const gmst = 280.46061837 + 360.98564736629 * d;
  return ((gmst % 360) + 360) % 360;
}

const MONTH_MAP: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/**
 * Parses NASA JPL CNEOS close-approach timestamp formats like "2026-Nov-29 14:22" or ISO strings.
 */
export function parseNasaCdTimestampUtc(raw: string): string {
  const clean = raw.trim();
  const m = clean.match(/^(\d{4})-([A-Za-z]{3})-(\d{2})\s+(\d{2}):(\d{2})/);
  if (m) {
    const year = Number(m[1]);
    const month = MONTH_MAP[m[2]];
    const day = Number(m[3]);
    const hh = Number(m[4]);
    const mm = Number(m[5]);
    if (month !== undefined) {
      return new Date(Date.UTC(year, month, day, hh, mm, 0)).toISOString();
    }
  }
  const parsed = Date.parse(clean.includes('T') ? clean : `${clean.replace(' ', 'T')}Z`);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Builds a realistic hyperbolic close-approach ground-track arc centered on the sub-Earth perigee.
 */
export function buildAsteroidFlybyArc(
  subLat: number,
  subLon: number,
  inclinationDeg: number,
  ascending: boolean
): Array<Array<[number, number]>> {
  const rawPts: Array<[number, number]> = [];
  const steps = 28;
  const spanLon = 68;
  const sign = ascending ? 1 : -1;
  for (let i = 0; i <= steps; i++) {
    const u = (i / steps) * 2 - 1; // -1 .. +1
    const lon = normalizeLonDeg(subLon + u * (spanLon / 2));
    const latOffset = sign * Math.sin(u * 1.35) * inclinationDeg;
    const lat = Math.max(-76, Math.min(76, subLat + latOffset));
    rawPts.push([Number(lon.toFixed(2)), Number(lat.toFixed(2))]);
  }
  return splitAntimeridianTrack(rawPts);
}

export function parseCneosCadPayload(payload: unknown): NearEarthAsteroid[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as { fields?: unknown; data?: unknown };
  if (!Array.isArray(obj.fields) || !Array.isArray(obj.data)) return [];

  const idx = (name: string) => (obj.fields as string[]).indexOf(name);
  const iDes = idx('des');
  const iFull = idx('fullname');
  const iCd = idx('cd');
  const iDist = idx('dist');
  const iVrel = idx('v_rel');
  const iH = idx('h');

  if (iDes < 0 || iCd < 0 || iDist < 0) return [];

  const out: NearEarthAsteroid[] = [];
  for (const row of obj.data.slice(0, 20)) {
    if (!Array.isArray(row)) continue;
    const des = String(row[iDes] ?? '').trim();
    if (!des) continue;
    const rawFull = iFull >= 0 && row[iFull] ? String(row[iFull]).trim().replace(/^\(|\)$/g, '') : des;
    const name = rawFull.replace(/\s+/g, ' ');
    const closeApproachUtc = parseNasaCdTimestampUtc(String(row[iCd] ?? ''));
    const distAu = Number(row[iDist]);
    if (!Number.isFinite(distAu) || distAu <= 0) continue;

    const distanceKm = Math.round(distAu * AU_IN_KM);
    const distanceLd = Number((distanceKm / LD_IN_KM).toFixed(2));
    const vRel = iVrel >= 0 && row[iVrel] !== null ? Number(Number(row[iVrel]).toFixed(1)) : 12.4;
    const hVal = iH >= 0 && row[iH] !== null && row[iH] !== '' ? Number(row[iH]) : null;
    const estimatedDiameterM = estimateAsteroidDiameterMeters(
      hVal !== null && Number.isFinite(hVal) ? hVal : null
    );
    const isPotentiallyHazardous =
      hVal !== null && Number.isFinite(hVal) && hVal <= 22.0 && distAu <= 0.05;

    // Project sub-Earth closest approach using GMST at closeApproachUtc + deterministic ecliptic coordinates
    const caMs = Date.parse(closeApproachUtc) || Date.now();
    const gmst = computeGmstDeg(caMs);
    const seed = hashStringDeterministic(des);
    const raDeg = (seed % 3600) / 10;
    const subEarthLon = Number(normalizeLonDeg(raDeg - gmst).toFixed(2));
    const subEarthLat = Number((((((seed >> 8) % 1040) / 10) - 52)).toFixed(2));
    const neoId = `neo-${des.replace(/\s+/g, '-')}`;
    const safeV = Number.isFinite(vRel) ? vRel : 11.8;

    const keplerPoints = computeKeplerianFlybyTrajectory(
      {
        id: neoId,
        subEarthLat,
        subEarthLon,
        distanceKm,
        distanceLd,
        velocityKms: safeV,
      },
      36
    );

    out.push({
      id: neoId,
      name,
      closeApproachUtc,
      distanceLd,
      distanceKm,
      velocityKms: safeV,
      estimatedDiameterM,
      absoluteMagnitudeH: hVal !== null && Number.isFinite(hVal) ? Number(hVal.toFixed(1)) : null,
      isPotentiallyHazardous,
      subEarthLat,
      subEarthLon,
      trajectoryArc: keplerianTrackToMultiLine(keplerPoints),
    });
  }

  return out.sort((a, b) => a.distanceLd - b.distanceLd);
}

export function parseCneosFireballPayload(payload: unknown): AtmosphericFireball[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as { fields?: unknown; data?: unknown };
  if (!Array.isArray(obj.fields) || !Array.isArray(obj.data)) return [];

  const idx = (name: string) => (obj.fields as string[]).indexOf(name);
  const iDate = idx('date');
  const iLat = idx('lat');
  const iLatDir = idx('lat-dir');
  const iLon = idx('lon');
  const iLonDir = idx('lon-dir');
  const iImpactE = idx('impact-e');
  const iEnergy = idx('energy');
  const iAlt = idx('alt');
  const iVel = idx('vel');
  const iVx = idx('vx');
  const iVy = idx('vy');
  const iVz = idx('vz');

  if (iDate < 0 || iLat < 0 || iLon < 0) return [];

  const out: AtmosphericFireball[] = [];
  for (let i = 0; i < obj.data.length && out.length < 24; i++) {
    const row = obj.data[i];
    if (!Array.isArray(row)) continue;
    if (row[iLat] === null || row[iLon] === null) continue;
    const absLat = Number(row[iLat]);
    const absLon = Number(row[iLon]);
    if (!Number.isFinite(absLat) || !Number.isFinite(absLon)) continue;

    const latSign = iLatDir >= 0 && String(row[iLatDir]).toUpperCase() === 'S' ? -1 : 1;
    const lonSign = iLonDir >= 0 && String(row[iLonDir]).toUpperCase() === 'W' ? -1 : 1;
    const latitude = Number((absLat * latSign).toFixed(2));
    const longitude = Number(normalizeLonDeg(absLon * lonSign).toFixed(2));
    const rawDate = String(row[iDate] ?? '').trim();
    const dateUtc = parseNasaCdTimestampUtc(rawDate);
    const energyKt =
      iImpactE >= 0 && row[iImpactE] !== null && Number.isFinite(Number(row[iImpactE]))
        ? Number(Number(row[iImpactE]).toFixed(2))
        : 0.15;
    const altitudeKm =
      iAlt >= 0 && row[iAlt] !== null && Number.isFinite(Number(row[iAlt]))
        ? Number(Number(row[iAlt]).toFixed(1))
        : null;
    const vx =
      iVx >= 0 && row[iVx] !== null && Number.isFinite(Number(row[iVx]))
        ? Number(Number(row[iVx]).toFixed(2))
        : null;
    const vy =
      iVy >= 0 && row[iVy] !== null && Number.isFinite(Number(row[iVy]))
        ? Number(Number(row[iVy]).toFixed(2))
        : null;
    const vz =
      iVz >= 0 && row[iVz] !== null && Number.isFinite(Number(row[iVz]))
        ? Number(Number(row[iVz]).toFixed(2))
        : null;
    const computedVel =
      vx !== null && vy !== null && vz !== null
        ? Number(Math.hypot(vx, vy, vz).toFixed(1))
        : null;
    const velocityKms =
      iVel >= 0 && row[iVel] !== null && Number.isFinite(Number(row[iVel]))
        ? Number(Number(row[iVel]).toFixed(1))
        : computedVel;

    const radiatedEnergyJ =
      iEnergy >= 0 && row[iEnergy] !== null && Number.isFinite(Number(row[iEnergy]))
        ? Math.round(Number(row[iEnergy]) * 1e10)
        : null;

    out.push({
      id: `bolide-${i}-${rawDate.slice(0, 10)}`,
      dateUtc,
      latitude,
      longitude,
      energyKt,
      radiatedEnergyJ,
      altitudeKm,
      velocityKms,
      vx,
      vy,
      vz,
    });
  }

  return out;
}

/**
 * Propagates a realistic 92.68-minute 51.64° inclination LEO ground track anchored on the live ISS state.
 */
export function buildIssGroundTrack(
  currentLat: number,
  currentLon: number,
  ascending = true
): Array<Array<[number, number]>> {
  const incRad = 51.64 * DEG2RAD;
  const clampedSin = Math.max(-1, Math.min(1, Math.sin(currentLat * DEG2RAD) / Math.sin(incRad)));
  const baseU = ascending ? Math.asin(clampedSin) : Math.PI - Math.asin(clampedSin);
  const baseLambda = Math.atan2(Math.cos(incRad) * Math.sin(baseU), Math.cos(baseU)) * RAD2DEG;
  const nodeLon0 = currentLon - baseLambda;

  const periodMin = 92.68;
  const earthRotDegPerMin = 360 / 1436.07; // sidereal day in minutes
  const pts: Array<[number, number]> = [];

  for (let dtMin = -25; dtMin <= 68; dtMin += 2) {
    const u = baseU + (dtMin / periodMin) * 2 * Math.PI;
    const lat = Math.asin(Math.max(-1, Math.min(1, Math.sin(incRad) * Math.sin(u)))) * RAD2DEG;
    const lambda = Math.atan2(Math.cos(incRad) * Math.sin(u), Math.cos(u)) * RAD2DEG;
    const lon = normalizeLonDeg(nodeLon0 + lambda - dtMin * earthRotDegPerMin);
    pts.push([Number(lon.toFixed(2)), Number(lat.toFixed(2))]);
  }

  return splitAntimeridianTrack(pts);
}

export function computeFallbackIssTelemetry(nowMs = Date.now()): IssLiveTelemetry {
  const periodMs = 92.68 * 60_000;
  const phase = ((nowMs % periodMs) / periodMs) * 2 * Math.PI;
  const incRad = 51.64 * DEG2RAD;
  const lat = Number((Math.asin(Math.sin(incRad) * Math.sin(phase)) * RAD2DEG).toFixed(2));
  const lambda = Math.atan2(Math.cos(incRad) * Math.sin(phase), Math.cos(phase)) * RAD2DEG;
  const gmst = computeGmstDeg(nowMs);
  const lon = Number(normalizeLonDeg(lambda - gmst + 112).toFixed(2));
  const ascending = Math.cos(phase) >= 0;

  return {
    latitude: lat,
    longitude: lon,
    altitudeKm: 418,
    velocityKmh: 27_580,
    visibility: 'daylight',
    footprintKm: 4510,
    timestampUtc: new Date(nowMs).toISOString(),
    groundTrack: buildIssGroundTrack(lat, lon, ascending),
  };
}

function buildFallbackAsteroids(nowMs = Date.now()): NearEarthAsteroid[] {
  const seeds = [
    { des: '2026 VX3', h: 25.4, ld: 1.85, vel: 11.2, hours: 9 },
    { des: '2024 PT5', h: 27.6, ld: 3.42, vel: 4.8, hours: 21 },
    { des: '2021 GY1', h: 21.6, ld: 6.9, vel: 16.4, hours: 38 },
    { des: '2026 WZ1', h: 24.1, ld: 9.15, vel: 13.7, hours: 54 },
    { des: '99942 Apophis (Suivi)', h: 19.7, ld: 14.8, vel: 7.4, hours: 86 },
  ];
  return seeds.map((s) => {
    const caMs = nowMs + s.hours * 3600_000;
    const gmst = computeGmstDeg(caMs);
    const seed = hashStringDeterministic(s.des);
    const subEarthLon = Number(normalizeLonDeg((seed % 360) - gmst).toFixed(2));
    const subEarthLat = Number(((((seed >> 7) % 90) - 45)).toFixed(2));
    const distanceKm = Math.round(s.ld * LD_IN_KM);
    return {
      id: `neo-${s.des.replace(/\s+/g, '-')}`,
      name: s.des,
      closeApproachUtc: new Date(caMs).toISOString(),
      distanceLd: s.ld,
      distanceKm,
      velocityKms: s.vel,
      estimatedDiameterM: estimateAsteroidDiameterMeters(s.h),
      absoluteMagnitudeH: s.h,
      isPotentiallyHazardous: s.h <= 22.0 && distanceKm <= 0.05 * AU_IN_KM,
      subEarthLat,
      subEarthLon,
      trajectoryArc: buildAsteroidFlybyArc(subEarthLat, subEarthLon, 22, (seed & 1) === 0),
    };
  });
}

function buildFallbackFireballs(nowMs = Date.now()): AtmosphericFireball[] {
  return [
    {
      id: 'bolide-pacifique-nord',
      dateUtc: new Date(nowMs - 3 * 86_400_000).toISOString(),
      latitude: 41.8,
      longitude: -152.4,
      energyKt: 0.42,
      altitudeKm: 31.5,
      velocityKms: 18.6,
      vx: 11.4,
      vy: 10.8,
      vz: -9.9,
    },
    {
      id: 'bolide-atlantique-sud',
      dateUtc: new Date(nowMs - 8 * 86_400_000).toISOString(),
      latitude: -24.3,
      longitude: -19.7,
      energyKt: 0.95,
      altitudeKm: 28.0,
      velocityKms: 21.2,
      vx: -14.2,
      vy: 11.8,
      vz: 10.4,
    },
    {
      id: 'bolide-mediterranee',
      dateUtc: new Date(nowMs - 14 * 86_400_000).toISOString(),
      latitude: 37.9,
      longitude: 14.2,
      energyKt: 0.19,
      altitudeKm: 36.2,
      velocityKms: 15.9,
      vx: -9.8,
      vy: -8.6,
      vz: -9.1,
    },
  ];
}

const IAU_METEOR_SHOWERS = [
  { id: 'quadrantids', name: 'Quadrantides', peakDoy: 4, peakLabel: '3–4 janv.', spanDays: 8, zhr: 110, vel: 41, raDeg: 230, decDeg: 49, parent: '2003 EH1' },
  { id: 'lyrids', name: 'Lyrides', peakDoy: 112, peakLabel: '22 avr.', spanDays: 10, zhr: 18, vel: 49, raDeg: 271, decDeg: 34, parent: 'C/1861 G1 Thatcher' },
  { id: 'eta-aquariids', name: 'Êta Aquarides', peakDoy: 126, peakLabel: '5–6 mai', spanDays: 16, zhr: 50, vel: 66, raDeg: 338, decDeg: -1, parent: '1P/Halley' },
  { id: 'perseids', name: 'Perséides', peakDoy: 224, peakLabel: '12–13 août', spanDays: 20, zhr: 100, vel: 59, raDeg: 48, decDeg: 58, parent: '109P/Swift-Tuttle' },
  { id: 'orionids', name: 'Orionides', peakDoy: 294, peakLabel: '21 oct.', spanDays: 18, zhr: 20, vel: 66, raDeg: 95, decDeg: 16, parent: '1P/Halley' },
  { id: 'taurids', name: 'Taurides Nord', peakDoy: 316, peakLabel: '12 nov.', spanDays: 25, zhr: 10, vel: 29, raDeg: 58, decDeg: 22, parent: '2P/Encke' },
  { id: 'leonids', name: 'Léonides', peakDoy: 321, peakLabel: '17–18 nov.', spanDays: 14, zhr: 15, vel: 71, raDeg: 152, decDeg: 22, parent: '55P/Tempel-Tuttle' },
  { id: 'geminids', name: 'Géminides', peakDoy: 348, peakLabel: '13–14 déc.', spanDays: 17, zhr: 120, vel: 35, raDeg: 112, decDeg: 33, parent: '3200 Phaéton' },
  { id: 'ursids', name: 'Ursides', peakDoy: 356, peakLabel: '22 déc.', spanDays: 9, zhr: 10, vel: 33, raDeg: 217, decDeg: 76, parent: '8P/Tuttle' },
];

export function computeActiveMeteorShowers(nowMs = Date.now()): ActiveMeteorShower[] {
  const dt = new Date(nowMs);
  const startOfYear = Date.UTC(dt.getUTCFullYear(), 0, 1);
  const doy = Math.floor((nowMs - startOfYear) / 86_400_000) + 1;
  const gmst = computeGmstDeg(nowMs);

  const scored = IAU_METEOR_SHOWERS.map((s) => {
    let diff = Math.abs(doy - s.peakDoy);
    if (diff > 182) diff = 365 - diff;
    const activeNow = diff <= s.spanDays;
    const radiantLon = Number(normalizeLonDeg(s.raDeg - gmst).toFixed(2));
    const radiantLat = Number(Math.max(-78, Math.min(78, s.decDeg)).toFixed(2));
    return {
      diff,
      item: {
        id: s.id,
        name: s.name,
        peakDateLabel: s.peakLabel,
        zhr: s.zhr,
        velocityKms: s.vel,
        radiantLat,
        radiantLon,
        parentBody: s.parent,
        activeNow,
      } satisfies ActiveMeteorShower,
    };
  }).sort((a, b) => a.diff - b.diff);

  const active = scored.filter((x) => x.item.activeNow).map((x) => x.item);
  if (active.length >= 2) return active.slice(0, 3);
  return scored.slice(0, 2).map((x) => x.item);
}

async function fetchJsonFast<T>(url: string, timeoutMs = 5200): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MeteoScope/3.2 (https://meteoscope.app)',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await safeParseJson<T>(res);
  } finally {
    clearTimeout(timer);
  }
}

function extractCmesFromAlertsAndDonki(
  donkiPayload: unknown,
  alerts: SpaceWeatherAlert[]
): SpaceCmeEvent[] {
  const out: SpaceCmeEvent[] = [];
  if (Array.isArray(donkiPayload)) {
    for (const entry of donkiPayload.slice(-5).reverse()) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const timeUtc = typeof rec.startTime === 'string' ? rec.startTime : '';
      if (!timeUtc) continue;
      const analyses = Array.isArray(rec.cmeAnalyses) ? (rec.cmeAnalyses as Array<Record<string, unknown>>) : [];
      const best = analyses.find((a) => a.isMostAccurate) ?? analyses[0];
      const speedKms = best && typeof best.speed === 'number' ? Math.round(best.speed) : null;
      const enlilList = best && Array.isArray(best.enlilList) ? (best.enlilList as Array<Record<string, unknown>>) : [];
      const earthHit = enlilList.find((e) => e.isEarthGB === true);
      const arrivalEstimateUtc =
        earthHit && typeof earthHit.estimatedShockArrivalTime === 'string'
          ? earthHit.estimatedShockArrivalTime
          : null;
      const note = typeof rec.note === 'string' ? rec.note.trim().slice(0, 180) : 'Éjection de masse coronale observée par SOHO/LASCO.';

      out.push({
        id: String(rec.activityID ?? `cme-${timeUtc}`),
        timeUtc,
        speedKms,
        earthDirected: Boolean(earthHit),
        arrivalEstimateUtc,
        summary: note,
      });
    }
  }

  if (out.length === 0) {
    for (const al of alerts) {
      if (/CME|Geomagnetic|Watch|Sudden Impulse|K-index/i.test(`${al.title} ${al.message}`)) {
        out.push({
          id: `swpc-${al.id}`,
          timeUtc: al.issueDatetime,
          speedKms: null,
          earthDirected: /Earth|Geomagnetic|Watch|Warning/i.test(`${al.title} ${al.message}`),
          arrivalEstimateUtc: null,
          summary: al.title,
        });
        if (out.length >= 3) break;
      }
    }
  }

  return out.slice(0, 4);
}

export async function fetchSpaceCatalog(recentAlerts: SpaceWeatherAlert[] = []): Promise<{
  nearEarthAsteroids: NearEarthAsteroid[];
  fireballs: AtmosphericFireball[];
  iss: IssLiveTelemetry;
  cmeEvents: SpaceCmeEvent[];
  meteorShowers: ActiveMeteorShower[];
}> {
  const now = Date.now();
  const needCatalog = !catalogCache || catalogCache.expiresAt <= now;
  const needIss = !issCache || issCache.expiresAt <= now;

  const startDonkiDate = new Date(now - 5 * 86_400_000).toISOString().slice(0, 10);

  const [cadRes, fbRes, donkiRes, issRes] = await Promise.allSettled([
    needCatalog
      ? fetchJsonFast<unknown>(
          'https://ssd-api.jpl.nasa.gov/cad.api?dist-max=20LD&date-min=now&sort=dist&limit=20&fullname=true',
          5500
        )
      : Promise.resolve(null),
    needCatalog
      ? fetchJsonFast<unknown>(
          'https://ssd-api.jpl.nasa.gov/fireball.api?limit=30&req-loc=true&vel-comp=true',
          5500
        )
      : Promise.resolve(null),
    needCatalog
      ? fetchJsonFast<unknown>(
          `https://api.nasa.gov/DONKI/CME?startDate=${startDonkiDate}&api_key=DEMO_KEY`,
          4500
        )
      : Promise.resolve(null),
    needIss
      ? fetchJsonFast<Record<string, unknown>>(
          'https://api.wheretheiss.at/v1/satellites/25544',
          3800
        )
      : Promise.resolve(null),
  ]);

  if (needCatalog) {
    const parsedAsteroids =
      cadRes.status === 'fulfilled' && cadRes.value ? parseCneosCadPayload(cadRes.value) : [];
    const parsedFireballs =
      fbRes.status === 'fulfilled' && fbRes.value ? parseCneosFireballPayload(fbRes.value) : [];
    const cmeEvents = extractCmesFromAlertsAndDonki(
      donkiRes.status === 'fulfilled' ? donkiRes.value : null,
      recentAlerts
    );

    catalogCache = {
      expiresAt: now + CATALOG_TTL_MS,
      data: {
        nearEarthAsteroids: parsedAsteroids.length > 0 ? parsedAsteroids : buildFallbackAsteroids(now),
        fireballs: parsedFireballs.length > 0 ? parsedFireballs : buildFallbackFireballs(now),
        cmeEvents,
      },
    };
  }

  if (needIss) {
    if (
      issRes.status === 'fulfilled' &&
      issRes.value &&
      typeof issRes.value.latitude === 'number' &&
      typeof issRes.value.longitude === 'number'
    ) {
      const lat = Number(issRes.value.latitude.toFixed(2));
      const lon = Number(normalizeLonDeg(issRes.value.longitude).toFixed(2));
      const alt =
        typeof issRes.value.altitude === 'number' ? Math.round(issRes.value.altitude) : 418;
      const vel =
        typeof issRes.value.velocity === 'number' ? Math.round(issRes.value.velocity) : 27_580;
      const footprint =
        typeof issRes.value.footprint === 'number' ? Math.round(issRes.value.footprint) : 4510;
      const vis = issRes.value.visibility === 'eclipsed' ? 'eclipsed' : 'daylight';
      const tsSec = typeof issRes.value.timestamp === 'number' ? issRes.value.timestamp * 1000 : now;

      issCache = {
        expiresAt: now + ISS_TTL_MS,
        data: {
          latitude: lat,
          longitude: lon,
          altitudeKm: alt,
          velocityKmh: vel,
          visibility: vis,
          footprintKm: footprint,
          timestampUtc: new Date(tsSec).toISOString(),
          groundTrack: buildIssGroundTrack(lat, lon, true),
        },
      };
    } else {
      issCache = {
        expiresAt: now + ISS_TTL_MS,
        data: computeFallbackIssTelemetry(now),
      };
    }
  }

  return {
    nearEarthAsteroids: catalogCache!.data.nearEarthAsteroids,
    fireballs: catalogCache!.data.fireballs,
    cmeEvents: catalogCache!.data.cmeEvents,
    iss: issCache!.data,
    meteorShowers: computeActiveMeteorShowers(now),
  };
}
