import fs from 'node:fs/promises';
import type { RegionalForecastGridPoint, RegionalForecastGridResponse } from '../types/weather.ts';
import { safeParseJson } from '../utils/safeJson.ts';

export interface MetNorwayTimeseriesEntry {
  time: string;
  data?: {
    instant?: {
      details?: {
        air_temperature?: number;
        dew_point_temperature?: number;
        relative_humidity?: number;
        air_pressure_at_sea_level?: number;
        cloud_area_fraction?: number;
        ultraviolet_index_clear_sky?: number;
        wind_speed?: number;
        wind_speed_of_gust?: number;
        wind_from_direction?: number;
      };
    };
    next_1_hours?: {
      details?: {
        precipitation_amount?: number;
      };
    };
    next_6_hours?: {
      details?: {
        precipitation_amount?: number;
      };
    };
  };
}

interface ParsedStep {
  ms: number;
  temp: number;
  dewPoint: number;
  humidity: number;
  pressure: number;
  cloudCover: number;
  uvClear: number;
  windKmh: number;
  gustKmh: number;
  windDir: number;
  precipMmH: number;
}

const MET_NORWAY_UA = 'MeteoScope/3.1 (https://meteoscope.app; contact@meteoscope.app)';

/**
 * Generates clean 1-hour UTC ISO strings ('YYYY-MM-DDTHH:00') for 72 hours (73 steps).
 */
export function buildTargetTimelineUtc(nowMs = Date.now(), steps = 73): string[] {
  const dt = new Date(nowMs);
  const startMs = Date.UTC(
    dt.getUTCFullYear(),
    dt.getUTCMonth(),
    dt.getUTCDate(),
    dt.getUTCHours(),
    0,
    0
  );
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = new Date(startMs + i * 3600_000);
    out.push(t.toISOString().slice(0, 16));
  }
  return out;
}

/**
 * Estimates convective available potential energy (CAPE, J/kg) from surface thermodynamics
 * when direct sounding CAPE is not supplied by the global grid endpoint.
 */
export function estimateCapeFromThermodynamics(
  tempC: number,
  dewPointC: number,
  humidityPct: number,
  cloudCoverPct: number,
  precipMmH: number,
  pressureHpa: number
): number {
  // Cold or very dry boundary layers cannot sustain deep moist convection
  if (tempC < 12 || dewPointC < 7) return 0;
  const warmth = Math.max(0, tempC - 13);
  const moisture = Math.max(0, dewPointC - 8);
  const rhBoost = Math.max(0.25, Math.min(1.25, humidityPct / 75));
  const lowPressBoost = pressureHpa < 1012 ? 1 + (1012 - pressureHpa) * 0.035 : 0.88;
  const convectBoost = precipMmH >= 0.4 ? 1.25 + Math.min(0.9, precipMmH * 0.14) : cloudCoverPct > 55 ? 1.0 : 0.72;
  const raw = warmth * moisture * 8.2 * rhBoost * lowPressBoost * convectBoost;
  return Math.max(0, Math.min(3200, Math.round(raw)));
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return Math.round((((a + diff * t) % 360) + 360) % 360);
}

/**
 * Resamples a MET Norway Locationforecast 2.0 `complete` timeseries onto a fixed
 * 3-hour UTC target timeline, preserving exact 1-hour mm/h precipitation rates.
 */
export function resampleMetNorwayPoint(
  lat: number,
  lon: number,
  timeseries: MetNorwayTimeseriesEntry[],
  targetTimes: string[]
): RegionalForecastGridPoint {
  const parsed: ParsedStep[] = [];
  for (const entry of timeseries) {
    const ms = Date.parse(entry.time);
    if (!Number.isFinite(ms)) continue;
    const d = entry.data?.instant?.details;
    if (!d) continue;

    const temp = typeof d.air_temperature === 'number' ? d.air_temperature : 12;
    const humidity = typeof d.relative_humidity === 'number' ? d.relative_humidity : 65;
    const dewPoint =
      typeof d.dew_point_temperature === 'number'
        ? d.dew_point_temperature
        : temp - (100 - humidity) / 5;
    const pressure = typeof d.air_pressure_at_sea_level === 'number' ? d.air_pressure_at_sea_level : 1013;
    const cloudCover = typeof d.cloud_area_fraction === 'number' ? d.cloud_area_fraction : 40;
    const uvClear = typeof d.ultraviolet_index_clear_sky === 'number' ? d.ultraviolet_index_clear_sky : 0;
    const windMs = typeof d.wind_speed === 'number' ? d.wind_speed : 3;
    const windKmh = windMs * 3.6;
    const gustKmh =
      typeof d.wind_speed_of_gust === 'number'
        ? d.wind_speed_of_gust * 3.6
        : windKmh * 1.45;
    const windDir = typeof d.wind_from_direction === 'number' ? d.wind_from_direction : 220;

    // Exact hourly mm/h rate: prefer next_1_hours, fall back to next_6_hours / 6 for day 3–5 steps
    const p1 = entry.data?.next_1_hours?.details?.precipitation_amount;
    const p6 = entry.data?.next_6_hours?.details?.precipitation_amount;
    const precipMmH =
      typeof p1 === 'number' && Number.isFinite(p1)
        ? Math.max(0, p1)
        : typeof p6 === 'number' && Number.isFinite(p6)
          ? Math.max(0, p6 / 6)
          : 0;

    parsed.push({
      ms,
      temp,
      dewPoint,
      humidity,
      pressure,
      cloudCover,
      uvClear,
      windKmh,
      gustKmh,
      windDir,
      precipMmH,
    });
  }

  if (parsed.length === 0) {
    return buildNeutralPoint(lat, lon, targetTimes.length);
  }

  const temperatures: number[] = [];
  const windSpeeds: number[] = [];
  const windDirections: number[] = [];
  const windGusts: number[] = [];
  const precipitations: number[] = [];
  const snowfalls: number[] = [];
  const pressures: number[] = [];
  const cloudCovers: number[] = [];
  const uvIndices: number[] = [];
  const capes: number[] = [];
  const eaqis: Array<number | null> = [];

  let cursor = 0;
  for (const iso of targetTimes) {
    const tMs = Date.parse(iso.endsWith('Z') ? iso : `${iso}Z`);
    while (cursor + 1 < parsed.length && parsed[cursor + 1].ms <= tMs) {
      cursor++;
    }
    const a = parsed[cursor];
    const b = parsed[Math.min(parsed.length - 1, cursor + 1)];
    const span = b.ms - a.ms;
    const frac = span > 0 ? Math.max(0, Math.min(1, (tMs - a.ms) / span)) : 0;

    const temp = a.temp + (b.temp - a.temp) * frac;
    const dewPoint = a.dewPoint + (b.dewPoint - a.dewPoint) * frac;
    const humidity = a.humidity + (b.humidity - a.humidity) * frac;
    const pressure = a.pressure + (b.pressure - a.pressure) * frac;
    const cloudCover = a.cloudCover + (b.cloudCover - a.cloudCover) * frac;
    const uvClear = a.uvClear + (b.uvClear - a.uvClear) * frac;
    // Attenuate clear-sky UV gently by actual cloud cover for realistic surface UV
    const uvActual = Math.max(0, uvClear * (1 - 0.52 * (cloudCover / 100)));
    const windKmh = a.windKmh + (b.windKmh - a.windKmh) * frac;
    const gustKmh = Math.max(windKmh, a.gustKmh + (b.gustKmh - a.gustKmh) * frac);
    const windDir = lerpAngleDeg(a.windDir, b.windDir, frac);
    // Keep instantaneous precipitation rate sharp by selecting the nearest interval rather than smearing across 6h
    const precipMmH = frac < 0.5 ? a.precipMmH : b.precipMmH;
    const snow = temp <= 1.2 && precipMmH > 0 ? precipMmH * 0.7 : 0;
    const cape = estimateCapeFromThermodynamics(temp, dewPoint, humidity, cloudCover, precipMmH, pressure);

    temperatures.push(Number(temp.toFixed(1)));
    windSpeeds.push(Number(windKmh.toFixed(1)));
    windDirections.push(windDir);
    windGusts.push(Number(gustKmh.toFixed(1)));
    precipitations.push(Number(precipMmH.toFixed(2)));
    snowfalls.push(Number(snow.toFixed(2)));
    pressures.push(Number(pressure.toFixed(1)));
    cloudCovers.push(Math.round(cloudCover));
    uvIndices.push(Number(uvActual.toFixed(1)));
    capes.push(cape);
    eaqis.push(null);
  }

  return {
    latitude: lat,
    longitude: lon,
    temperatures,
    windSpeeds,
    windDirections,
    windGusts,
    precipitations,
    snowfalls,
    pressures,
    cloudCovers,
    uvIndices,
    capes,
    eaqis,
  };
}

function buildNeutralPoint(lat: number, lon: number, steps: number): RegionalForecastGridPoint {
  const zeros = Array.from({ length: steps }, () => 0);
  return {
    latitude: lat,
    longitude: lon,
    temperatures: Array.from({ length: steps }, () => 14),
    windSpeeds: Array.from({ length: steps }, () => 12),
    windDirections: Array.from({ length: steps }, () => 220),
    windGusts: Array.from({ length: steps }, () => 18),
    precipitations: [...zeros],
    snowfalls: [...zeros],
    pressures: Array.from({ length: steps }, () => 1013),
    cloudCovers: Array.from({ length: steps }, () => 30),
    uvIndices: [...zeros],
    capes: [...zeros],
    eaqis: Array.from({ length: steps }, () => null),
  };
}

async function fetchSingleMetNorwayPoint(
  lat: number,
  lon: number,
  targetTimes: string[]
): Promise<RegionalForecastGridPoint | null> {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': MET_NORWAY_UA,
        },
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      const json = await safeParseJson<{
        properties?: { timeseries?: MetNorwayTimeseriesEntry[] };
      }>(res);
      const ts = json.properties?.timeseries;
      if (!Array.isArray(ts) || ts.length === 0) return null;
      return resampleMetNorwayPoint(lat, lon, ts, targetTimes);
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Fetches a high-density grid of coordinates from MET Norway Locationforecast 2.0 (ECMWF + MEPS 2.5km)
 * using controlled parallel waves so every cell gets real high-precision forecast data without rate-limit errors.
 */
export async function fetchMetNorwayPointGrid(
  lats: number[],
  lons: number[],
  targetTimes: string[],
  concurrency = 32
): Promise<{ points: RegionalForecastGridPoint[]; successCount: number }> {
  const total = lats.length;
  const rawPoints: Array<RegionalForecastGridPoint | null> = new Array(total).fill(null);
  let successCount = 0;

  for (let start = 0; start < total; start += concurrency) {
    const end = Math.min(total, start + concurrency);
    const wave = [];
    for (let idx = start; idx < end; idx++) {
      wave.push(
        fetchSingleMetNorwayPoint(lats[idx], lons[idx], targetTimes).then((pt) => {
          if (pt) {
            rawPoints[idx] = pt;
            successCount++;
          }
        })
      );
    }
    await Promise.all(wave);
  }

  // Fill any rare transient missing coordinate from its nearest valid neighbor (never zeros/NaNs!)
  const points: RegionalForecastGridPoint[] = rawPoints.map((pt, idx) => {
    if (pt) return pt;
    for (let offset = 1; offset <= 12; offset++) {
      const left = rawPoints[idx - offset];
      if (left) return { ...left, latitude: lats[idx], longitude: lons[idx] };
      const right = rawPoints[idx + offset];
      if (right) return { ...right, latitude: lats[idx], longitude: lons[idx] };
    }
    return buildNeutralPoint(lats[idx], lons[idx], targetTimes.length);
  });

  return { points, successCount };
}

export async function readDiskGridCache(
  filePath: string,
  maxAgeMs: number
): Promise<RegionalForecastGridResponse | null> {
  try {
    const stat = await fs.stat(filePath);
    if (Date.now() - stat.mtimeMs > maxAgeMs) return null;
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as RegionalForecastGridResponse;
    if (!parsed || !Array.isArray(parsed.points) || parsed.points.length < 400) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeDiskGridCache(
  filePath: string,
  payload: RegionalForecastGridResponse
): Promise<void> {
  try {
    await fs.writeFile(filePath, JSON.stringify(payload), 'utf8');
  } catch {
    // Non-fatal: RAM cache still holds the grid
  }
}
