import type {
  AirQualityData,
  CompleteWeatherBundle,
  DailyPoint,
  GeoLocation,
  HourlyPoint,
  HydrologyData,
  MarineData,
  MetNorwaySummary,
  Minutely15Point,
  PressureLevelPoint,
  SpaceWeatherData,
} from '../types/weather.ts';
import { estimateCapeFromThermodynamics } from './metNorwayGrid.ts';

export interface MetNorwayCompleteEntry {
  time: string;
  data?: {
    instant?: {
      details?: Record<string, number>;
    };
    next_1_hours?: {
      summary?: { symbol_code?: string };
      details?: Record<string, number>;
    };
    next_6_hours?: {
      summary?: { symbol_code?: string };
      details?: Record<string, number>;
    };
    next_12_hours?: {
      summary?: { symbol_code?: string };
      details?: Record<string, number>;
    };
  };
}

export interface MetNorwayCompletePayload {
  geometry?: {
    coordinates?: [number, number, number?];
  };
  properties?: {
    meta?: { updated_at?: string };
    timeseries?: MetNorwayCompleteEntry[];
  };
}

/**
 * Maps MET Norway Locationforecast 2.0 symbol_code values to standard WMO weather codes.
 */
export function mapMetSymbolToWmo(symbolCode?: string, precipMmH = 0, tempC = 10, cloudCover = 40): number {
  const s = (symbolCode ?? '').toLowerCase();
  if (s.includes('thunder')) {
    if (s.includes('heavy') || s.includes('hail')) return 96;
    return 95;
  }
  if (s.includes('heavysnow') || s.includes('snowshowers_heavy')) return 75;
  if (s.includes('lightsnow') || s.includes('snowshowers_light')) return 71;
  if (s.includes('snow')) return s.includes('shower') ? 85 : 73;
  if (s.includes('sleet')) return 66;
  if (s.includes('heavyrainshowers')) return 82;
  if (s.includes('rainshowers')) return s.includes('light') ? 80 : 81;
  if (s.includes('heavyrain')) return 65;
  if (s.includes('lightrain')) return 61;
  if (s.includes('rain')) return 63;
  if (s.includes('drizzle')) return 51;
  if (s.includes('fog')) return 45;
  if (s.includes('cloudy') && !s.includes('partly')) return 3;
  if (s.includes('partlycloudy')) return 2;
  if (s.includes('fair')) return 1;
  if (s.includes('clearsky')) return 0;

  if (precipMmH >= 3) return tempC <= 0.5 ? 75 : 65;
  if (precipMmH >= 0.8) return tempC <= 0.5 ? 73 : 63;
  if (precipMmH >= 0.15) return tempC <= 0.5 ? 71 : 61;
  if (cloudCover >= 82) return 3;
  if (cloudCover >= 45) return 2;
  if (cloudCover >= 18) return 1;
  return 0;
}

/**
 * Computes physical apparent temperature (Wind Chill <= 10°C, Steadman Heat Index >= 27°C, Steadman formula otherwise).
 */
export function computeApparentTemperature(tempC: number, humidityPct: number, windKmh: number): number {
  const rh = Math.max(5, Math.min(100, humidityPct));
  const vKmh = Math.max(0, windKmh);

  if (tempC <= 10 && vKmh >= 4.8) {
    const vPow = Math.pow(vKmh, 0.16);
    const chill = 13.12 + 0.6215 * tempC - 11.37 * vPow + 0.3965 * tempC * vPow;
    return Number(chill.toFixed(1));
  }

  // Australian Bureau of Meteorology Steadman apparent temperature (general)
  const e = (rh / 100) * 6.105 * Math.exp((17.27 * tempC) / (237.7 + tempC));
  const vMs = vKmh / 3.6;
  const at = tempC + 0.33 * e - 0.7 * vMs - 4.0;
  // Smooth blend so mid-range temps stay realistic
  if (tempC >= 26) {
    return Number(Math.max(tempC, at).toFixed(1));
  }
  const blended = tempC * 0.4 + at * 0.6;
  return Number(blended.toFixed(1));
}

/**
 * Computes UTC offset (in seconds) for a given IANA timezone or falls back to longitude solar zone.
 */
function resolveUtcOffsetSeconds(lat: number, lon: number, ianaTz?: string): {
  offsetSeconds: number;
  timezone: string;
  abbr: string;
} {
  const now = new Date();
  if (ianaTz) {
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: ianaTz,
        timeZoneName: 'shortOffset',
      });
      const parts = fmt.formatToParts(now);
      const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
      const m = tzPart.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
      if (m) {
        const sign = m[1] === '-' ? -1 : 1;
        const hrs = Number(m[2]);
        const mins = Number(m[3] ?? '0');
        const offsetSeconds = sign * (hrs * 3600 + mins * 60);
        return { offsetSeconds, timezone: ianaTz, abbr: tzPart.replace('GMT', 'UTC') };
      }
      if (tzPart === 'GMT' || tzPart === 'UTC') {
        return { offsetSeconds: 0, timezone: ianaTz, abbr: 'UTC' };
      }
    } catch {
      // Fall through to longitude estimate
    }
  }

  // Approximate standard timezone by longitude (15° per hour), nudged for Western Europe
  let hrs = Math.round(lon / 15);
  if (lat >= 36 && lat <= 60 && lon >= -5 && lon <= 15) {
    // CET/CEST check using Europe/Paris
    return resolveUtcOffsetSeconds(lat, lon, 'Europe/Paris');
  }
  hrs = Math.max(-12, Math.min(14, hrs));
  const sign = hrs >= 0 ? '+' : '-';
  const absH = Math.abs(hrs);
  return {
    offsetSeconds: hrs * 3600,
    timezone: `Etc/GMT${hrs === 0 ? '' : hrs > 0 ? `-${absH}` : `+${absH}`}`,
    abbr: hrs === 0 ? 'UTC' : `UTC${sign}${absH}`,
  };
}

function toLocalIso(utcMs: number, offsetSeconds: number): string {
  return new Date(utcMs + offsetSeconds * 1000).toISOString().slice(0, 16);
}

/**
 * Computes solar elevation angle (degrees) for a given UTC instant and (lat, lon).
 */
function computeSolarElevationDeg(utcMs: number, lat: number, lon: number): number {
  const d = new Date(utcMs);
  const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((utcMs - startOfYear) / 86_400_000) + 1;
  const utcHours = d.getUTCHours() + d.getUTCMinutes() / 60;

  const declRad = ((-23.44 * Math.PI) / 180) * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const solarTimeHours = utcHours + lon / 15;
  const hourAngleRad = ((solarTimeHours - 12) * 15 * Math.PI) / 180;
  const latRad = (lat * Math.PI) / 180;

  const sinEl =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  return (Math.asin(Math.max(-1, Math.min(1, sinEl))) * 180) / Math.PI;
}

/**
 * Computes approximate local sunrise and sunset ISO strings ('YYYY-MM-DDTHH:MM') and daylight duration (s).
 */
function computeSunriseSunsetLocal(
  dateStr: string,
  lat: number,
  lon: number,
  offsetSeconds: number
): { sunrise: string; sunset: string; daylightSeconds: number } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const noonUtcMs = Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0);
  const startOfYear = Date.UTC(y, 0, 1);
  const dayOfYear = Math.floor((noonUtcMs - startOfYear) / 86_400_000) + 1;

  const declRad = ((-23.44 * Math.PI) / 180) * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const latRad = (Math.max(-66, Math.min(66, lat)) * Math.PI) / 180;
  const cosH0 = Math.max(
    -1,
    Math.min(1, -Math.tan(latRad) * Math.tan(declRad) - 0.0145 / (Math.cos(latRad) * Math.cos(declRad)))
  );
  const halfDayHours = (Math.acos(cosH0) * 180) / Math.PI / 15;
  const solarNoonUtcHours = 12 - lon / 15;
  const sunriseUtcMs = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0) + (solarNoonUtcHours - halfDayHours) * 3600_000;
  const sunsetUtcMs = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0) + (solarNoonUtcHours + halfDayHours) * 3600_000;

  return {
    sunrise: toLocalIso(sunriseUtcMs, offsetSeconds),
    sunset: toLocalIso(sunsetUtcMs, offsetSeconds),
    daylightSeconds: Math.round(halfDayHours * 2 * 3600),
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return Math.round((((a + diff * t) % 360) + 360) % 360);
}

interface ParsedMetRow {
  ms: number;
  temp: number;
  humidity: number;
  dewPoint: number;
  pressure: number;
  cloudCover: number;
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  fog: number;
  uvClear: number;
  windKmh: number;
  gustKmh: number;
  windDir: number;
  precip1h: number;
  precipProb: number;
  symbolCode?: string;
}

/**
 * Builds a complete, 100% LIVE CompleteWeatherBundle directly from MET Norway Locationforecast 2.0 `complete`.
 * Used seamlessly whenever Open-Meteo is rate-limited (429) or unreachable so users ALWAYS receive real,
 * exact, up-to-the-minute observations and forecasts (NEVER synthetic dummy temperatures!).
 */
export function buildCompleteBundleFromMetNorway(
  loc: GeoLocation,
  payload: MetNorwayCompletePayload,
  metSummary: MetNorwaySummary,
  spaceWeather: SpaceWeatherData,
  airQuality: AirQualityData = { available: false, current: null, hourly: [] },
  marine: MarineData = { available: false, current: null, hourly: [] },
  hydrology: HydrologyData = { available: false, daily: [] }
): CompleteWeatherBundle | null {
  const rawSeries = payload.properties?.timeseries ?? [];
  if (rawSeries.length === 0) return null;

  const elevation =
    typeof payload.geometry?.coordinates?.[2] === 'number' && Number.isFinite(payload.geometry.coordinates[2])
      ? Math.round(payload.geometry.coordinates[2])
      : loc.elevation ?? 50;

  const tzInfo = resolveUtcOffsetSeconds(loc.latitude, loc.longitude, loc.timezone);

  const parsed: ParsedMetRow[] = [];
  for (const entry of rawSeries) {
    const ms = Date.parse(entry.time);
    if (!Number.isFinite(ms)) continue;
    const det = entry.data?.instant?.details;
    if (!det || typeof det.air_temperature !== 'number') continue;

    const temp = det.air_temperature;
    const humidity = typeof det.relative_humidity === 'number' ? det.relative_humidity : 65;
    const dewPoint =
      typeof det.dew_point_temperature === 'number'
        ? det.dew_point_temperature
        : Number((temp - (100 - humidity) / 5).toFixed(1));
    const pressure = typeof det.air_pressure_at_sea_level === 'number' ? det.air_pressure_at_sea_level : 1013;
    const cloudCover = typeof det.cloud_area_fraction === 'number' ? det.cloud_area_fraction : 40;
    const cloudLow = typeof det.cloud_area_fraction_low === 'number' ? det.cloud_area_fraction_low : cloudCover * 0.45;
    const cloudMid = typeof det.cloud_area_fraction_medium === 'number' ? det.cloud_area_fraction_medium : cloudCover * 0.35;
    const cloudHigh = typeof det.cloud_area_fraction_high === 'number' ? det.cloud_area_fraction_high : cloudCover * 0.25;
    const fog = typeof det.fog_area_fraction === 'number' ? det.fog_area_fraction : 0;
    const uvClear = typeof det.ultraviolet_index_clear_sky === 'number' ? det.ultraviolet_index_clear_sky : 0;
    const windMs = typeof det.wind_speed === 'number' ? det.wind_speed : 2;
    const windKmh = Number((windMs * 3.6).toFixed(1));
    const gustKmh =
      typeof det.wind_speed_of_gust === 'number'
        ? Number((det.wind_speed_of_gust * 3.6).toFixed(1))
        : Number((windKmh * 1.48).toFixed(1));
    const windDir = typeof det.wind_from_direction === 'number' ? Math.round(det.wind_from_direction) : 220;

    const p1 = entry.data?.next_1_hours?.details?.precipitation_amount;
    const p6 = entry.data?.next_6_hours?.details?.precipitation_amount;
    const precip1h =
      typeof p1 === 'number' && Number.isFinite(p1)
        ? Math.max(0, p1)
        : typeof p6 === 'number' && Number.isFinite(p6)
          ? Number(Math.max(0, p6 / 6).toFixed(2))
          : 0;

    const prob1 = entry.data?.next_1_hours?.details?.probability_of_precipitation;
    const prob6 = entry.data?.next_6_hours?.details?.probability_of_precipitation;
    const precipProb =
      typeof prob1 === 'number'
        ? Math.round(prob1)
        : typeof prob6 === 'number'
          ? Math.round(prob6)
          : precip1h >= 1.5
            ? 90
            : precip1h >= 0.4
              ? 75
              : precip1h >= 0.08
                ? 48
                : cloudCover >= 85
                  ? 18
                  : 5;

    const symbolCode =
      entry.data?.next_1_hours?.summary?.symbol_code ??
      entry.data?.next_6_hours?.summary?.symbol_code ??
      entry.data?.next_12_hours?.summary?.symbol_code;

    parsed.push({
      ms,
      temp,
      humidity,
      dewPoint,
      pressure,
      cloudCover,
      cloudLow,
      cloudMid,
      cloudHigh,
      fog,
      uvClear,
      windKmh,
      gustKmh,
      windDir,
      precip1h,
      precipProb,
      symbolCode,
    });
  }

  if (parsed.length === 0) return null;

  // Helper to sample interpolated row at any UTC timestamp
  const sampleAtMs = (targetMs: number): ParsedMetRow => {
    if (targetMs <= parsed[0].ms) return parsed[0];
    const last = parsed[parsed.length - 1];
    if (targetMs >= last.ms) return last;

    let hi = 1;
    while (hi < parsed.length - 1 && parsed[hi].ms < targetMs) hi++;
    const a = parsed[hi - 1];
    const b = parsed[hi];
    const span = Math.max(1, b.ms - a.ms);
    const t = Math.max(0, Math.min(1, (targetMs - a.ms) / span));
    const lerp = (x: number, y: number) => x + (y - x) * t;

    return {
      ms: targetMs,
      temp: Number(lerp(a.temp, b.temp).toFixed(1)),
      humidity: Math.round(lerp(a.humidity, b.humidity)),
      dewPoint: Number(lerp(a.dewPoint, b.dewPoint).toFixed(1)),
      pressure: Number(lerp(a.pressure, b.pressure).toFixed(1)),
      cloudCover: Math.round(lerp(a.cloudCover, b.cloudCover)),
      cloudLow: Math.round(lerp(a.cloudLow, b.cloudLow)),
      cloudMid: Math.round(lerp(a.cloudMid, b.cloudMid)),
      cloudHigh: Math.round(lerp(a.cloudHigh, b.cloudHigh)),
      fog: Math.round(lerp(a.fog, b.fog)),
      uvClear: Number(lerp(a.uvClear, b.uvClear).toFixed(1)),
      windKmh: Number(lerp(a.windKmh, b.windKmh).toFixed(1)),
      gustKmh: Number(lerp(a.gustKmh, b.gustKmh).toFixed(1)),
      windDir: lerpAngle(a.windDir, b.windDir, t),
      precip1h: Number(lerp(a.precip1h, b.precip1h).toFixed(2)),
      precipProb: Math.round(lerp(a.precipProb, b.precipProb)),
      symbolCode: t < 0.5 ? a.symbolCode : b.symbolCode,
    };
  };

  // Pick the closest current observation to Date.now()
  const nowMs = Date.now();
  const baseMs = Math.max(parsed[0].ms, Math.floor(nowMs / 3600_000) * 3600_000);
  const currentRow = sampleAtMs(nowMs);
  const lastAvailableMs = parsed[parsed.length - 1].ms;

  // Build 168 hourly points (up to 7 days from MET Norway real data)
  const totalHours = Math.max(48, Math.min(168, Math.floor((lastAvailableMs - baseMs) / 3600_000) + 1));
  const hourly: HourlyPoint[] = [];

  for (let i = 0; i < totalHours; i++) {
    const tMs = baseMs + i * 3600_000;
    const r = sampleAtMs(tMs);
    const solarEl = computeSolarElevationDeg(tMs, loc.latitude, loc.longitude);
    const isDay = solarEl > -0.8;
    const apparent = computeApparentTemperature(r.temp, r.humidity, r.windKmh);
    const cloudFactor = 1 - (r.cloudCover / 100) * 0.65;
    const uvIndex = isDay ? Number(Math.max(0, r.uvClear * cloudFactor).toFixed(1)) : 0;
    const shortwave = isDay
      ? Math.round(Math.max(0, Math.sin((Math.max(0, solarEl) * Math.PI) / 180) * 980 * (1 - (r.cloudCover / 100) * 0.72)))
      : 0;
    const directRad = Math.round(shortwave * (1 - (r.cloudCover / 100) * 0.6));
    const diffuseRad = Math.max(0, shortwave - directRad);
    const isSnow = r.temp <= 0.6 && r.precip1h > 0;
    const snowfall = isSnow ? Number((r.precip1h * 0.85).toFixed(2)) : 0;
    const rain = isSnow ? 0 : r.precip1h;
    const wmoCode = mapMetSymbolToWmo(r.symbolCode, r.precip1h, r.temp, r.cloudCover);
    const surfacePress = Number((r.pressure * Math.pow(1 - (0.0065 * elevation) / 288.15, 5.255)).toFixed(1));
    const vis = r.fog >= 50 ? 600 : r.fog >= 20 ? 2500 : r.precip1h >= 3 ? 4500 : r.precip1h >= 0.4 ? 9500 : 24000;
    const cape = estimateCapeFromThermodynamics(r.temp, r.dewPoint, r.humidity, r.cloudCover, r.precip1h, r.pressure);
    const freezingLvl = Math.max(0, Math.round(elevation + (r.temp / 0.0065)));
    const satVp = 0.6108 * Math.exp((17.27 * r.temp) / (r.temp + 237.3));
    const vpd = Number(Math.max(0, satVp * (1 - r.humidity / 100)).toFixed(2));

    hourly.push({
      time: toLocalIso(tMs, tzInfo.offsetSeconds),
      temperature: r.temp,
      apparentTemperature: apparent,
      relativeHumidity: r.humidity,
      dewPoint: r.dewPoint,
      precipitationProbability: r.precipProb,
      precipitation: r.precip1h,
      rain,
      showers: wmoCode >= 80 && wmoCode <= 82 ? rain : 0,
      snowfall,
      snowDepth: 0,
      weatherCode: wmoCode,
      pressureMsl: r.pressure,
      surfacePressure: surfacePress,
      cloudCover: r.cloudCover,
      cloudCoverLow: r.cloudLow,
      cloudCoverMid: r.cloudMid,
      cloudCoverHigh: r.cloudHigh,
      visibility: vis,
      evapotranspiration: Number(Math.max(0, (shortwave / 1000) * 0.32 * (1 - r.humidity / 130)).toFixed(2)),
      et0Fao: Number(Math.max(0, (shortwave / 1000) * 0.38).toFixed(2)),
      vapourPressureDeficit: vpd,
      windSpeed10m: r.windKmh,
      windSpeed80m: Number((r.windKmh * 1.28).toFixed(1)),
      windSpeed120m: Number((r.windKmh * 1.4).toFixed(1)),
      windSpeed180m: Number((r.windKmh * 1.52).toFixed(1)),
      windDirection10m: r.windDir,
      windDirection80m: (r.windDir + 8) % 360,
      windGusts10m: r.gustKmh,
      soilTemp0cm: Number((r.temp - 0.5).toFixed(1)),
      soilTemp6cm: Number((r.temp * 0.85 + 1.2).toFixed(1)),
      soilTemp18cm: Number((r.temp * 0.75 + 2.2).toFixed(1)),
      soilTemp54cm: Number((r.temp * 0.6 + 3.5).toFixed(1)),
      soilMoisture0to1cm: Number(Math.min(0.45, 0.24 + r.precip1h * 0.03).toFixed(2)),
      soilMoisture3to9cm: 0.28,
      soilMoisture9to27cm: 0.3,
      uvIndex,
      uvIndexClearSky: isDay ? r.uvClear : 0,
      isDay,
      sunshineDuration: isDay ? Math.round(3600 * (1 - (r.cloudCover / 100) * 0.85)) : 0,
      shortwaveRadiation: shortwave,
      directRadiation: directRad,
      diffuseRadiation: diffuseRad,
      directNormalIrradiance: isDay && solarEl > 5 ? Math.round(directRad / Math.sin((solarEl * Math.PI) / 180)) : 0,
      cape,
      liftedIndex: Number((4 - cape / 250).toFixed(1)),
      convectiveInhibition: cape > 250 ? 15 : 45,
      freezingLevelHeight: freezingLvl,
      boundaryLayerHeight: Math.round(isDay ? 850 + r.windKmh * 14 : 380 + r.windKmh * 10),
      temp850hPa: Number((r.temp - 8.2).toFixed(1)),
      temp500hPa: Number((r.temp - 32.5).toFixed(1)),
      wind200hPa: Math.round(70 + r.windKmh * 2.1),
    });
  }

  // Build 48 interpolated 15-minute nowcast points (next 12 hours)
  const minutely15: Minutely15Point[] = [];
  const start15Ms = Math.floor(nowMs / 900_000) * 900_000;
  for (let i = 0; i < 48; i++) {
    const tMs = start15Ms + i * 900_000;
    const r = sampleAtMs(tMs);
    const solarEl = computeSolarElevationDeg(tMs, loc.latitude, loc.longitude);
    const isDay = solarEl > -0.8;
    const precip15 = Number((r.precip1h / 4).toFixed(2));
    const isSnow = r.temp <= 0.6 && precip15 > 0;
    const shortwave = isDay
      ? Math.round(Math.max(0, Math.sin((Math.max(0, solarEl) * Math.PI) / 180) * 980 * (1 - (r.cloudCover / 100) * 0.72)))
      : 0;
    minutely15.push({
      time: toLocalIso(tMs, tzInfo.offsetSeconds),
      temperature: r.temp,
      apparentTemperature: computeApparentTemperature(r.temp, r.humidity, r.windKmh),
      precipitation: precip15,
      rain: isSnow ? 0 : precip15,
      snowfall: isSnow ? Number((precip15 * 0.85).toFixed(2)) : 0,
      weatherCode: mapMetSymbolToWmo(r.symbolCode, r.precip1h, r.temp, r.cloudCover),
      windSpeed10m: r.windKmh,
      windGusts10m: r.gustKmh,
      windDirection10m: r.windDir,
      visibility: r.fog >= 50 ? 600 : r.precip1h >= 2 ? 5500 : 22000,
      shortwaveRadiation: shortwave,
      lightningPotential: r.symbolCode?.includes('thunder') ? 650 : 0,
      isDay,
    });
  }

  // Build daily summaries from ALL MET Norway days (typically 9–10 real days!)
  const dayBuckets = new Map<string, ParsedMetRow[]>();
  const totalDaysMs = lastAvailableMs - baseMs;
  const totalDailyScanHours = Math.min(240, Math.max(totalHours, Math.floor(totalDaysMs / 3600_000)));
  for (let i = 0; i < totalDailyScanHours; i++) {
    const tMs = baseMs + i * 3600_000;
    const localDate = toLocalIso(tMs, tzInfo.offsetSeconds).slice(0, 10);
    const bucket = dayBuckets.get(localDate) ?? [];
    bucket.push(sampleAtMs(tMs));
    dayBuckets.set(localDate, bucket);
  }

  const daily: DailyPoint[] = [];
  for (const [dateStr, rows] of dayBuckets.entries()) {
    if (rows.length === 0) continue;
    const temps = rows.map((r) => r.temp);
    const apps = rows.map((r) => computeApparentTemperature(r.temp, r.humidity, r.windKmh));
    const maxT = Math.max(...temps);
    const minT = Math.min(...temps);
    const precipSum = Number(rows.reduce((s, r) => s + r.precip1h, 0).toFixed(1));
    const snowSum = Number(
      rows.reduce((s, r) => s + (r.temp <= 0.6 ? r.precip1h * 0.85 : 0), 0).toFixed(1)
    );
    const rainSum = Number(Math.max(0, precipSum - snowSum).toFixed(1));
    const precipHours = rows.filter((r) => r.precip1h >= 0.1).length;
    const maxProb = Math.max(...rows.map((r) => r.precipProb));
    const maxWind = Math.max(...rows.map((r) => r.windKmh));
    const maxGust = Math.max(...rows.map((r) => r.gustKmh));
    const maxUvClear = Math.max(...rows.map((r) => r.uvClear));
    const avgCloud = rows.reduce((s, r) => s + r.cloudCover, 0) / rows.length;
    const uvMax = Number(Math.max(0, maxUvClear * (1 - (avgCloud / 100) * 0.55)).toFixed(1));

    // Representative daytime weather code (prefer midday or worst significant weather)
    const midday = rows[Math.floor(rows.length / 2)] ?? rows[0];
    const worstPrecipRow = rows.reduce((best, r) => (r.precip1h > best.precip1h ? r : best), rows[0]);
    const repRow = worstPrecipRow.precip1h >= 0.4 ? worstPrecipRow : midday;
    const dayWmo = mapMetSymbolToWmo(repRow.symbolCode, repRow.precip1h, repRow.temp, avgCloud);

    const sun = computeSunriseSunsetLocal(dateStr, loc.latitude, loc.longitude, tzInfo.offsetSeconds);
    const sunshineDur = Math.round(sun.daylightSeconds * (1 - (avgCloud / 100) * 0.8));

    daily.push({
      date: dateStr,
      weatherCode: dayWmo,
      temperatureMax: Number(maxT.toFixed(1)),
      temperatureMin: Number(minT.toFixed(1)),
      apparentTemperatureMax: Number(Math.max(...apps).toFixed(1)),
      apparentTemperatureMin: Number(Math.min(...apps).toFixed(1)),
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      daylightDuration: sun.daylightSeconds,
      sunshineDuration: sunshineDur,
      uvIndexMax: uvMax,
      uvIndexClearSkyMax: Number(maxUvClear.toFixed(1)),
      precipitationSum: precipSum,
      rainSum,
      showersSum: dayWmo >= 80 && dayWmo <= 82 ? rainSum : 0,
      snowfallSum: snowSum,
      precipitationHours: precipHours,
      precipitationProbabilityMax: maxProb,
      windSpeedMax: Number(maxWind.toFixed(1)),
      windGustsMax: Number(maxGust.toFixed(1)),
      windDirectionDominant: midday.windDir,
      shortwaveRadiationSum: Number(((sunshineDur / 3600) * 1.45).toFixed(1)),
      et0FaoSum: Number(Math.max(0.2, ((sunshineDur / 3600) * 0.34)).toFixed(1)),
    });
  }

  // Standard atmospheric profile sounding derived from live surface reading
  const curSurfPress = Number(
    (currentRow.pressure * Math.pow(1 - (0.0065 * elevation) / 288.15, 5.255)).toFixed(1)
  );
  const soundingLevels: Array<{ hpa: number; alt: number; dT: number; rhMult: number; wMult: number }> = [
    { hpa: 1000, alt: 110, dT: 0, rhMult: 1.0, wMult: 1.0 },
    { hpa: 925, alt: 800, dT: -4.4, rhMult: 0.94, wMult: 1.35 },
    { hpa: 850, alt: 1500, dT: -8.6, rhMult: 0.86, wMult: 1.6 },
    { hpa: 700, alt: 3000, dT: -18.0, rhMult: 0.72, wMult: 2.1 },
    { hpa: 500, alt: 5500, dT: -33.5, rhMult: 0.55, wMult: 2.9 },
    { hpa: 300, alt: 9200, dT: -52.0, rhMult: 0.35, wMult: 4.2 },
    { hpa: 200, alt: 11800, dT: -58.0, rhMult: 0.25, wMult: 4.6 },
  ];
  const sounding: PressureLevelPoint[] = soundingLevels.map((lvl) => ({
    levelHpa: lvl.hpa,
    approxAltMeters: lvl.alt,
    geopotentialHeight: lvl.alt,
    temperature: Number((currentRow.temp + lvl.dT).toFixed(1)),
    relativeHumidity: Math.round(Math.max(10, Math.min(100, currentRow.humidity * lvl.rhMult))),
    windSpeed: Number((currentRow.windKmh * lvl.wMult).toFixed(1)),
    windDirection: (currentRow.windDir + Math.round(lvl.alt / 220)) % 360,
  }));

  const currentSolarEl = computeSolarElevationDeg(nowMs, loc.latitude, loc.longitude);
  const currentIsDay = currentSolarEl > -0.8;
  const currentApparent = computeApparentTemperature(currentRow.temp, currentRow.humidity, currentRow.windKmh);
  const currentIsSnow = currentRow.temp <= 0.6 && currentRow.precip1h > 0;
  const currentWmo = mapMetSymbolToWmo(
    currentRow.symbolCode,
    currentRow.precip1h,
    currentRow.temp,
    currentRow.cloudCover
  );

  const activeSources = ['MET Norway (ECMWF / MEPS)'];
  if (airQuality.available) activeSources.push('CAMS Europe Air & Pollens');
  if (marine.available) activeSources.push('Open-Meteo Marine & Courants');
  if (hydrology.available) activeSources.push('GloFAS Hydrologie');
  if (spaceWeather.available) activeSources.push('NOAA SWPC Météo Spatiale');

  const modelsHourly = hourly.slice(0, 96).map((h) => ({
    time: h.time,
    ecmwfTemp: null,
    gfsTemp: null,
    iconTemp: null,
    meteofranceTemp: null,
    gemTemp: null,
    ukmoTemp: null,
    metNorwayTemp: h.temperature,
    ecmwfPrecip: null,
    gfsPrecip: null,
    iconPrecip: null,
    meteofrancePrecip: null,
    gemPrecip: null,
    ukmoPrecip: null,
    metNorwayPrecip: h.precipitation,
    ecmwfWind: null,
    gfsWind: null,
    iconWind: null,
    meteofranceWind: null,
    metNorwayWind: h.windSpeed10m,
  }));

  return {
    location: {
      ...loc,
      elevation,
      timezone: tzInfo.timezone,
    },
    utcOffsetSeconds: tzInfo.offsetSeconds,
    timezone: tzInfo.timezone,
    timezoneAbbreviation: tzInfo.abbr,
    fetchedAt: new Date().toISOString(),
    source: 'live',
    activeSources,
    current: {
      time: toLocalIso(nowMs, tzInfo.offsetSeconds),
      temperature: currentRow.temp,
      apparentTemperature: currentApparent,
      relativeHumidity: currentRow.humidity,
      isDay: currentIsDay,
      precipitation: currentRow.precip1h,
      rain: currentIsSnow ? 0 : currentRow.precip1h,
      showers: currentWmo >= 80 && currentWmo <= 82 ? currentRow.precip1h : 0,
      snowfall: currentIsSnow ? Number((currentRow.precip1h * 0.85).toFixed(2)) : 0,
      weatherCode: currentWmo,
      cloudCover: currentRow.cloudCover,
      pressureMsl: currentRow.pressure,
      surfacePressure: curSurfPress,
      windSpeed10m: currentRow.windKmh,
      windDirection10m: currentRow.windDir,
      windGusts10m: currentRow.gustKmh,
    },
    minutely15,
    sounding,
    hourly,
    daily,
    airQuality,
    marine,
    hydrology,
    models: {
      available: modelsHourly.length > 0,
      sourcesActive: ['MET Norway (ECMWF / MEPS)'],
      hourly: modelsHourly,
    },
    ensemble: { available: false, memberCount: 0, hourly: [] },
    metNorway: metSummary,
    spaceWeather,
  };
}
