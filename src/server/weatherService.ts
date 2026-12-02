import type {
  AirQualityData,
  AirQualityPoint,
  CompleteWeatherBundle,
  DailyPoint,
  EnsembleData,
  EnsemblePoint,
  GeoLocation,
  HourlyPoint,
  HydrologyData,
  MarineData,
  MetNorwaySummary,
  Minutely15Point,
  ModelComparisonData,
  ModelSeriesPoint,
  PressureLevelPoint,
  RadarFrame,
  RadarTimelineData,
  RegionalForecastGridPoint,
  RegionalForecastGridResponse,
  SpaceWeatherData,
} from '../types/weather.ts';
import { buildTargetTimelineUtc, fetchMetNorwayPointGrid } from './metNorwayGrid.ts';
import {
  buildCompleteBundleFromMetNorway,
  type MetNorwayCompletePayload,
} from './metNorwayComplete.ts';
import {
  computeAuroraOvalMinLatitude,
  parseSpaceWeatherAlerts,
  parseSpaceWeatherKpForecast,
} from '../utils/globalMath.ts';
import { fetchSpaceCatalog } from './spaceCatalogService.ts';
import { setBoundedCache } from './securityGuard.ts';
import { safeParseJson } from '../utils/safeJson.ts';

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const bundleCache = new Map<string, CacheEntry<CompleteWeatherBundle>>();
const bundleInFlight = new Map<string, Promise<CompleteWeatherBundle>>();
const MAX_BUNDLE_CACHE = 250;
const gridCache = new Map<string, CacheEntry<RegionalForecastGridResponse>>();
const gridInFlight = new Map<string, Promise<RegionalForecastGridResponse>>();
const MAX_REGIONAL_GRID_CACHE = 64;
const REGIONAL_GRID_TTL_MS = 20 * 60 * 1000;
let radarCache: CacheEntry<RadarTimelineData> | null = null;
let radarInFlight: Promise<RadarTimelineData> | null = null;
let spaceCache: CacheEntry<SpaceWeatherData> | null = null;
let spaceInFlight: Promise<SpaceWeatherData> | null = null;

const CACHE_TTL_MS = 3 * 60 * 1000;
const SPACE_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 8500,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MeteoScope/2.0 (https://meteoscope.app)',
        ...extraHeaders,
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on ${url}`);
    }
    return await safeParseJson<T>(res);
  } finally {
    clearTimeout(timer);
  }
}

function num(arr: unknown, idx: number, fallback = 0): number {
  if (!Array.isArray(arr)) return fallback;
  const v = arr[idx];
  return typeof v === 'number' && !Number.isNaN(v) ? v : fallback;
}

function nullableNum(arr: unknown, idx: number): number | null {
  if (!Array.isArray(arr)) return null;
  const v = arr[idx];
  return typeof v === 'number' && !Number.isNaN(v) ? v : null;
}

function quantile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return Number((sorted[base] + rest * (sorted[base + 1] - sorted[base])).toFixed(2));
  }
  return Number(sorted[base].toFixed(2));
}

export async function searchCities(query: string): Promise<GeoLocation[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=10&language=fr&format=json`;
    const data = await fetchJsonWithTimeout<{ results?: Array<Record<string, unknown>> }>(url, 6000);
    if (Array.isArray(data.results) && data.results.length > 0) {
      return data.results.map((r) => ({
        id: typeof r.id === 'number' ? r.id : undefined,
        name: String(r.name ?? clean),
        country: String(r.country ?? ''),
        countryCode: typeof r.country_code === 'string' ? r.country_code : undefined,
        admin1: typeof r.admin1 === 'string' ? r.admin1 : undefined,
        latitude: Number(r.latitude),
        longitude: Number(r.longitude),
        elevation: typeof r.elevation === 'number' ? Math.round(r.elevation) : undefined,
        timezone: typeof r.timezone === 'string' ? r.timezone : undefined,
        population: typeof r.population === 'number' ? r.population : undefined,
      }));
    }
  } catch {
    // Fallback to OpenStreetMap Nominatim search
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(clean)}&format=json&addressdetails=1&limit=8&accept-language=fr`;
    const rows = await fetchJsonWithTimeout<Array<Record<string, unknown>>>(nomUrl, 6000);
    return rows.map((r) => {
      const addr = (r.address ?? {}) as Record<string, string | undefined>;
      const name =
        addr.city ||
        addr.town ||
        addr.village ||
        addr.municipality ||
        String(r.name || r.display_name || clean).split(',')[0];
      return {
        name,
        country: addr.country ?? '',
        admin1: addr.state || addr.region || addr.county,
        latitude: Number(r.lat),
        longitude: Number(r.lon),
      };
    });
  } catch {
    return [];
  }
}

export async function reverseGeocode(lat: number, lon: number): Promise<GeoLocation> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&format=json&zoom=11&addressdetails=1&accept-language=fr`;
    const data = await fetchJsonWithTimeout<{
      name?: string;
      address?: Record<string, string | undefined>;
    }>(url, 5500);

    const addr = data.address ?? {};
    const name =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      addr.suburb ||
      addr.county ||
      data.name ||
      `Point ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;

    return {
      name,
      country: addr.country ?? 'Coordonnées GPS',
      countryCode: addr.country_code?.toUpperCase(),
      admin1: addr.state || addr.region || addr.county,
      latitude: lat,
      longitude: lon,
    };
  } catch {
    return {
      name: `Position ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
      country: 'Coordonnées GPS',
      latitude: lat,
      longitude: lon,
    };
  }
}

export async function fetchSpaceWeather(): Promise<SpaceWeatherData> {
  if (spaceCache && spaceCache.expiresAt > Date.now()) {
    const freshCatalog = await fetchSpaceCatalog(spaceCache.data.recentAlerts ?? []);
    return {
      ...spaceCache.data,
      ...freshCatalog,
    };
  }
  if (spaceInFlight) {
    return spaceInFlight;
  }

  spaceInFlight = (async (): Promise<SpaceWeatherData> => {
  const [
    kpRes,
    kpForecastRes,
    windSummaryRes,
    magSummaryRes,
    rtswWindRes,
    scalesRes,
    flux10cmRes,
    flaresRes,
    alertsRes,
    protonsRes,
    sunspotsRes,
    sentryRes,
  ] = await Promise.allSettled([
    fetchJsonWithTimeout<Array<Record<string, unknown> | string[]>>(
      'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json',
      5500
    ),
    fetchJsonWithTimeout<unknown>(
      'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json',
      5500
    ),
    fetchJsonWithTimeout<Array<Record<string, unknown>> | Record<string, unknown>>(
      'https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json',
      5500
    ),
    fetchJsonWithTimeout<Array<Record<string, unknown>> | Record<string, unknown>>(
      'https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json',
      5500
    ),
    fetchJsonWithTimeout<Array<Record<string, unknown>>>(
      'https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json',
      5500
    ),
    fetchJsonWithTimeout<Record<string, Record<string, Record<string, string>>>>(
      'https://services.swpc.noaa.gov/products/noaa-scales.json',
      5500
    ),
    fetchJsonWithTimeout<Record<string, unknown> | Array<Record<string, unknown>>>(
      'https://services.swpc.noaa.gov/products/summary/10cm-flux.json',
      5500
    ),
    fetchJsonWithTimeout<Array<Record<string, unknown>>>(
      'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json',
      5500
    ),
    fetchJsonWithTimeout<unknown>('https://services.swpc.noaa.gov/products/alerts.json', 5500),
    fetchJsonWithTimeout<Array<Record<string, unknown>>>(
      'https://services.swpc.noaa.gov/json/goes/primary/integral-protons-1-day.json',
      5000
    ),
    fetchJsonWithTimeout<Array<Record<string, unknown>>>(
      'https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json',
      5000
    ),
    fetchJsonWithTimeout<Record<string, unknown>>(
      'https://ssd-api.jpl.nasa.gov/sentry.api',
      5500
    ),
  ]);

  let kpIndex: number | null = null;
  let observedAt: string | null = null;
  if (kpRes.status === 'fulfilled' && Array.isArray(kpRes.value) && kpRes.value.length > 0) {
    const last = kpRes.value[kpRes.value.length - 1];
    if (Array.isArray(last)) {
      observedAt = typeof last[0] === 'string' ? last[0] : null;
      const parsed = Number(last[1]);
      if (!Number.isNaN(parsed)) kpIndex = parsed;
    } else if (last && typeof last === 'object') {
      observedAt = typeof last.time_tag === 'string' ? last.time_tag : null;
      const parsed = Number(last.Kp ?? last.kp_index ?? last.kp);
      if (!Number.isNaN(parsed)) kpIndex = parsed;
    }
  }

  const kpForecast =
    kpForecastRes.status === 'fulfilled' ? parseSpaceWeatherKpForecast(kpForecastRes.value).slice(-28) : [];

  let solarWindSpeedKms: number | null = null;
  let solarWindDensity: number | null = null;
  if (windSummaryRes.status === 'fulfilled' && windSummaryRes.value) {
    const item = Array.isArray(windSummaryRes.value) ? windSummaryRes.value[0] : windSummaryRes.value;
    const spd = Number(item?.WindSpeed ?? item?.proton_speed);
    if (!Number.isNaN(spd) && spd > 0) {
      solarWindSpeedKms = Math.round(spd);
    }
    if (!observedAt && typeof item?.time_tag === 'string') {
      observedAt = item.time_tag;
    }
  }
  if (rtswWindRes.status === 'fulfilled' && Array.isArray(rtswWindRes.value)) {
    const activeRow = rtswWindRes.value.find(
      (r) => typeof r.proton_speed === 'number' && r.proton_speed > 0
    );
    if (activeRow) {
      if (solarWindSpeedKms === null) {
        solarWindSpeedKms = Math.round(Number(activeRow.proton_speed));
      }
      if (typeof activeRow.proton_density === 'number' && activeRow.proton_density >= 0) {
        solarWindDensity = Number(activeRow.proton_density.toFixed(1));
      }
    }
  }

  let bzGsmNt: number | null = null;
  let btNt: number | null = null;
  if (magSummaryRes.status === 'fulfilled' && magSummaryRes.value) {
    const item = Array.isArray(magSummaryRes.value) ? magSummaryRes.value[0] : magSummaryRes.value;
    const bz = Number(item?.Bz ?? item?.bz_gsm);
    if (!Number.isNaN(bz)) {
      bzGsmNt = Number(bz.toFixed(1));
    }
    const bt = Number(item?.Bt ?? item?.bt);
    if (!Number.isNaN(bt)) {
      btNt = Number(bt.toFixed(1));
    }
  }

  let f107Flux: number | null = null;
  if (flux10cmRes.status === 'fulfilled' && flux10cmRes.value) {
    const item = Array.isArray(flux10cmRes.value) ? flux10cmRes.value[0] : flux10cmRes.value;
    const flux = Number(item?.Flux ?? item?.flux);
    if (!Number.isNaN(flux) && flux > 0) {
      f107Flux = Math.round(flux);
    }
  }

  let geomagneticScale = 'G0';
  let radioBlackoutScale = 'R0';
  let solarRadiationScale = 'S0';
  const dayScales: NonNullable<SpaceWeatherData['dayScales']> = [];
  if (scalesRes.status === 'fulfilled' && scalesRes.value) {
    const cur = scalesRes.value['0'];
    if (cur) {
      geomagneticScale = `G${cur.G?.Scale ?? '0'}`;
      radioBlackoutScale = `R${cur.R?.Scale ?? '0'}`;
      solarRadiationScale = `S${cur.S?.Scale ?? '0'}`;
    }
    for (const key of ['0', '1', '2', '3']) {
      const entry = scalesRes.value[key] as Record<string, unknown> | undefined;
      if (!entry || typeof entry.DateStamp !== 'string') continue;
      const g = entry.G as Record<string, string> | undefined;
      const r = entry.R as Record<string, string> | undefined;
      const s = entry.S as Record<string, string> | undefined;
      dayScales.push({
        dateStamp: entry.DateStamp,
        gScale: `G${g?.Scale ?? '0'}`,
        gText: g?.Text ?? 'none',
        rMinorProb: r?.MinorProb !== undefined ? Number(r.MinorProb) : null,
        rMajorProb: r?.MajorProb !== undefined ? Number(r.MajorProb) : null,
        sProb: s?.Prob !== undefined ? Number(s.Prob) : null,
      });
    }
  }

  const latestFlares: NonNullable<SpaceWeatherData['latestFlares']> = [];
  if (flaresRes.status === 'fulfilled' && Array.isArray(flaresRes.value)) {
    for (const fl of flaresRes.value.slice(0, 6)) {
      const cls = String(fl.max_class ?? fl.current_class ?? fl.class_type ?? '').trim();
      if (!cls) continue;
      latestFlares.push({
        classType: cls,
        beginTime: String(fl.begin_time ?? fl.time_tag ?? ''),
        peakTime: String(fl.max_time ?? fl.time_tag ?? ''),
        endTime: fl.end_time ? String(fl.end_time) : null,
        sourceLocation: fl.source_location ? String(fl.source_location) : null,
      });
    }
  }

  const recentAlerts =
    alertsRes.status === 'fulfilled' ? parseSpaceWeatherAlerts(alertsRes.value) : [];

  let kpStatus = 'Calme';
  if (kpIndex !== null) {
    if (kpIndex >= 8) kpStatus = 'Tempête extrême (G4–G5)';
    else if (kpIndex >= 7) kpStatus = 'Tempête forte (G3)';
    else if (kpIndex >= 6) kpStatus = 'Tempête modérée (G2)';
    else if (kpIndex >= 5) kpStatus = 'Tempête mineure (G1)';
    else if (kpIndex >= 4) kpStatus = 'Actif';
    else kpStatus = 'Calme';
  }

  let protonFlux10MeV: number | null = null;
  if (protonsRes.status === 'fulfilled' && Array.isArray(protonsRes.value)) {
    for (let i = protonsRes.value.length - 1; i >= 0; i--) {
      const row = protonsRes.value[i];
      if (row && String(row.energy ?? '').trim() === '>=10 MeV') {
        const val = Number(row.flux);
        if (Number.isFinite(val) && val >= 0) {
          protonFlux10MeV = Number(val.toFixed(2));
          break;
        }
      }
    }
  }

  let sunspotNumber: number | null = null;
  if (sunspotsRes.status === 'fulfilled' && Array.isArray(sunspotsRes.value)) {
    for (let i = sunspotsRes.value.length - 1; i >= 0; i--) {
      const row = sunspotsRes.value[i];
      const ssn = Number(row?.ssn);
      if (Number.isFinite(ssn) && ssn >= 0) {
        sunspotNumber = Math.round(ssn);
        break;
      }
    }
  }

  let sentryMonitoredCount: number | null = null;
  if (sentryRes.status === 'fulfilled' && sentryRes.value) {
    const cnt = Number(sentryRes.value.count);
    if (Number.isFinite(cnt) && cnt > 0) {
      sentryMonitoredCount = Math.round(cnt);
    } else if (Array.isArray(sentryRes.value.data) && sentryRes.value.data.length > 0) {
      sentryMonitoredCount = sentryRes.value.data.length;
    }
  }

  const spaceCatalog = await fetchSpaceCatalog(recentAlerts);

  const result: SpaceWeatherData = {
    available:
      kpIndex !== null ||
      solarWindSpeedKms !== null ||
      kpForecast.length > 0 ||
      spaceCatalog.nearEarthAsteroids.length > 0,
    observedAt,
    kpIndex,
    kpStatus,
    solarWindSpeedKms,
    solarWindDensity,
    bzGsmNt,
    btNt,
    f107Flux,
    protonFlux10MeV,
    sunspotNumber,
    sentryMonitoredCount,
    auroraOvalLatitudeDeg: computeAuroraOvalMinLatitude(kpIndex),
    geomagneticScale,
    radioBlackoutScale,
    solarRadiationScale,
    kpForecast,
    latestFlares,
    dayScales,
    recentAlerts,
    ...spaceCatalog,
  };

  spaceCache = { expiresAt: Date.now() + SPACE_CACHE_TTL_MS, data: result };
  return result;
  })().finally(() => {
    spaceInFlight = null;
  });

  return spaceInFlight;
}

interface MetNorwayParsed {
  summary: MetNorwaySummary;
  hourlyByUtcHour: Map<string, { temp: number | null; precip: number | null; windKmh: number | null }>;
  rawPayload: MetNorwayCompletePayload | null;
}

async function fetchMetNorway(lat: number, lon: number): Promise<MetNorwayParsed> {
  const empty: MetNorwayParsed = {
    summary: {
      available: false,
      updatedAt: null,
      temperature: null,
      humidity: null,
      pressureMsl: null,
      windSpeedKmh: null,
      windDirection: null,
      cloudCover: null,
      next1hPrecip: null,
      next6hPrecip: null,
    },
    hourlyByUtcHour: new Map(),
    rawPayload: null,
  };

  try {
    const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
    const raw = await fetchJsonWithTimeout<MetNorwayCompletePayload>(url, 7500, {
      'User-Agent': 'MeteoScope/3.1 (https://meteoscope.app; contact@meteoscope.app)',
    });

    const series = raw.properties?.timeseries ?? [];
    if (series.length === 0) return empty;

    const first = series[0];
    const det = first.data?.instant?.details ?? {};
    const hourlyByUtcHour = new Map<string, { temp: number | null; precip: number | null; windKmh: number | null }>();

    for (const entry of series.slice(0, 96)) {
      const key = entry.time.slice(0, 13); // YYYY-MM-DDTHH (UTC)
      const d = entry.data?.instant?.details ?? {};
      const p1 = entry.data?.next_1_hours?.details?.precipitation_amount;
      hourlyByUtcHour.set(key, {
        temp: typeof d.air_temperature === 'number' ? d.air_temperature : null,
        precip: typeof p1 === 'number' ? p1 : null,
        windKmh: typeof d.wind_speed === 'number' ? Number((d.wind_speed * 3.6).toFixed(1)) : null,
      });
    }

    return {
      summary: {
        available: true,
        updatedAt: raw.properties?.meta?.updated_at ?? first.time,
        temperature: typeof det.air_temperature === 'number' ? det.air_temperature : null,
        humidity: typeof det.relative_humidity === 'number' ? det.relative_humidity : null,
        pressureMsl: typeof det.air_pressure_at_sea_level === 'number' ? det.air_pressure_at_sea_level : null,
        windSpeedKmh: typeof det.wind_speed === 'number' ? Number((det.wind_speed * 3.6).toFixed(1)) : null,
        windDirection: typeof det.wind_from_direction === 'number' ? det.wind_from_direction : null,
        cloudCover: typeof det.cloud_area_fraction === 'number' ? det.cloud_area_fraction : null,
        next1hPrecip:
          typeof first.data?.next_1_hours?.details?.precipitation_amount === 'number'
            ? first.data.next_1_hours.details.precipitation_amount
            : null,
        next6hPrecip:
          typeof first.data?.next_6_hours?.details?.precipitation_amount === 'number'
            ? first.data.next_6_hours.details.precipitation_amount
            : null,
      },
      hourlyByUtcHour,
      rawPayload: raw,
    };
  } catch {
    return empty;
  }
}

function buildFallbackBundle(loc: GeoLocation): CompleteWeatherBundle {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const latFactor = Math.max(-10, Math.min(25, 22 - Math.abs(loc.latitude - 25) * 0.45));
  const elevOffset = ((loc.elevation ?? 50) / 1000) * 6.5;
  const baseTemp = Number((latFactor - elevOffset).toFixed(1));

  const hourly: HourlyPoint[] = [];
  for (let i = 0; i < 168; i++) {
    const t = new Date(now.getTime() + i * 3600000);
    const hour = t.getHours();
    const diurnal = Math.sin(((hour - 9) / 24) * Math.PI * 2) * 4.5;
    const temp = Number((baseTemp + diurnal).toFixed(1));
    const isDay = hour >= 7 && hour <= 18;
    const wind10 = Number((12 + Math.abs(Math.sin(i / 10)) * 16).toFixed(1));
    hourly.push({
      time: t.toISOString().slice(0, 16),
      temperature: temp,
      apparentTemperature: Number((temp - 1.2).toFixed(1)),
      relativeHumidity: 62,
      dewPoint: Number((temp - 5.2).toFixed(1)),
      precipitationProbability: 20,
      precipitation: 0,
      rain: 0,
      showers: 0,
      snowfall: 0,
      snowDepth: 0,
      weatherCode: 2,
      pressureMsl: 1015,
      surfacePressure: 1010,
      cloudCover: 40,
      cloudCoverLow: 20,
      cloudCoverMid: 20,
      cloudCoverHigh: 15,
      visibility: 20000,
      evapotranspiration: 0.1,
      et0Fao: 0.15,
      vapourPressureDeficit: 0.5,
      windSpeed10m: wind10,
      windSpeed80m: Number((wind10 * 1.35).toFixed(1)),
      windSpeed120m: Number((wind10 * 1.5).toFixed(1)),
      windSpeed180m: Number((wind10 * 1.65).toFixed(1)),
      windDirection10m: 220,
      windDirection80m: 225,
      windGusts10m: Number((wind10 * 1.6).toFixed(1)),
      soilTemp0cm: Number((temp - 1).toFixed(1)),
      soilTemp6cm: baseTemp,
      soilTemp18cm: baseTemp,
      soilTemp54cm: Number((baseTemp + 0.5).toFixed(1)),
      soilMoisture0to1cm: 0.28,
      soilMoisture3to9cm: 0.3,
      soilMoisture9to27cm: 0.32,
      uvIndex: isDay ? 3.2 : 0,
      uvIndexClearSky: isDay ? 4.0 : 0,
      isDay,
      sunshineDuration: isDay ? 2400 : 0,
      shortwaveRadiation: isDay ? 320 : 0,
      directRadiation: isDay ? 210 : 0,
      diffuseRadiation: isDay ? 110 : 0,
      directNormalIrradiance: isDay ? 280 : 0,
      cape: 60,
      liftedIndex: 2.1,
      convectiveInhibition: 15,
      freezingLevelHeight: 2100,
      boundaryLayerHeight: 950,
      temp850hPa: Number((temp - 7.5).toFixed(1)),
      temp500hPa: Number((temp - 31).toFixed(1)),
      wind200hPa: 115,
    });
  }

  const daily: DailyPoint[] = Array.from({ length: 16 }, (_, d) => {
    const dt = new Date(now.getTime() + d * 86400000);
    const dateStr = dt.toISOString().slice(0, 10);
    return {
      date: dateStr,
      weatherCode: 2,
      temperatureMax: Number((baseTemp + 4.5).toFixed(1)),
      temperatureMin: Number((baseTemp - 3.5).toFixed(1)),
      apparentTemperatureMax: Number((baseTemp + 3.8).toFixed(1)),
      apparentTemperatureMin: Number((baseTemp - 4.5).toFixed(1)),
      sunrise: `${dateStr}T07:45`,
      sunset: `${dateStr}T17:15`,
      daylightDuration: 34200,
      sunshineDuration: 21000,
      uvIndexMax: 3.5,
      uvIndexClearSkyMax: 4.2,
      precipitationSum: 0,
      rainSum: 0,
      showersSum: 0,
      snowfallSum: 0,
      precipitationHours: 0,
      precipitationProbabilityMax: 20,
      windSpeedMax: 22,
      windGustsMax: 38,
      windDirectionDominant: 220,
      shortwaveRadiationSum: 10.5,
      et0FaoSum: 1.6,
    };
  });

  const h0 = hourly[0];
  return {
    location: loc,
    utcOffsetSeconds: 0,
    timezone: loc.timezone ?? 'UTC',
    timezoneAbbreviation: 'UTC',
    fetchedAt: new Date().toISOString(),
    source: 'fallback',
    activeSources: ['Mode secours hors-ligne'],
    current: {
      time: h0.time,
      temperature: h0.temperature,
      apparentTemperature: h0.apparentTemperature,
      relativeHumidity: h0.relativeHumidity,
      isDay: h0.isDay,
      precipitation: 0,
      rain: 0,
      showers: 0,
      snowfall: 0,
      weatherCode: 2,
      cloudCover: 40,
      pressureMsl: 1015,
      surfacePressure: 1010,
      windSpeed10m: h0.windSpeed10m,
      windDirection10m: 220,
      windGusts10m: h0.windGusts10m,
    },
    minutely15: [],
    sounding: [],
    hourly,
    daily,
    airQuality: { available: false, current: null, hourly: [] },
    marine: { available: false, current: null, hourly: [] },
    hydrology: { available: false, daily: [] },
    models: { available: false, sourcesActive: [], hourly: [] },
    ensemble: { available: false, memberCount: 0, hourly: [] },
    metNorway: {
      available: false,
      updatedAt: null,
      temperature: null,
      humidity: null,
      pressureMsl: null,
      windSpeedKmh: null,
      windDirection: null,
      cloudCover: null,
      next1hPrecip: null,
      next6hPrecip: null,
    },
    spaceWeather: {
      available: false,
      observedAt: null,
      kpIndex: null,
      kpStatus: 'Indisponible',
      solarWindSpeedKms: null,
      solarWindDensity: null,
      bzGsmNt: null,
      geomagneticScale: 'G0',
      radioBlackoutScale: 'R0',
      solarRadiationScale: 'S0',
    },
  };
}

export async function fetchCompleteWeather(loc: GeoLocation): Promise<CompleteWeatherBundle> {
  const key = `${loc.latitude.toFixed(3)},${loc.longitude.toFixed(3)}`;
  const cached = bundleCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    // Refresh LRU position
    setBoundedCache(bundleCache, key, cached, MAX_BUNDLE_CACHE);
    return {
      ...cached.data,
      location: { ...cached.data.location, name: loc.name || cached.data.location.name },
    };
  }

  const existing = bundleInFlight.get(key);
  if (existing) {
    const data = await existing;
    return {
      ...data,
      location: { ...data.location, name: loc.name || data.location.name },
    };
  }

  const job = (async (): Promise<CompleteWeatherBundle> => {
  const lat = loc.latitude.toFixed(4);
  const lon = loc.longitude.toFixed(4);

  const currentVars = [
    'temperature_2m',
    'relative_humidity_2m',
    'apparent_temperature',
    'is_day',
    'precipitation',
    'rain',
    'showers',
    'snowfall',
    'weather_code',
    'cloud_cover',
    'pressure_msl',
    'surface_pressure',
    'wind_speed_10m',
    'wind_direction_10m',
    'wind_gusts_10m',
  ].join(',');

  const minutely15Vars = [
    'temperature_2m',
    'apparent_temperature',
    'precipitation',
    'rain',
    'snowfall',
    'weather_code',
    'wind_speed_10m',
    'wind_gusts_10m',
    'wind_direction_10m',
    'visibility',
    'shortwave_radiation',
    'lightning_potential',
    'is_day',
  ].join(',');

  const pressureLevels = [1000, 925, 850, 700, 500, 300, 200];
  const pressureLevelVars = pressureLevels.flatMap((lvl) => [
    `temperature_${lvl}hPa`,
    `relative_humidity_${lvl}hPa`,
    `wind_speed_${lvl}hPa`,
    `wind_direction_${lvl}hPa`,
    `geopotential_height_${lvl}hPa`,
  ]);

  const hourlyVars = [
    'temperature_2m',
    'relative_humidity_2m',
    'dew_point_2m',
    'apparent_temperature',
    'precipitation_probability',
    'precipitation',
    'rain',
    'showers',
    'snowfall',
    'snow_depth',
    'weather_code',
    'pressure_msl',
    'surface_pressure',
    'cloud_cover',
    'cloud_cover_low',
    'cloud_cover_mid',
    'cloud_cover_high',
    'visibility',
    'evapotranspiration',
    'et0_fao_evapotranspiration',
    'vapour_pressure_deficit',
    'wind_speed_10m',
    'wind_speed_80m',
    'wind_speed_120m',
    'wind_speed_180m',
    'wind_direction_10m',
    'wind_direction_80m',
    'wind_gusts_10m',
    'soil_temperature_0cm',
    'soil_temperature_6cm',
    'soil_temperature_18cm',
    'soil_temperature_54cm',
    'soil_moisture_0_to_1cm',
    'soil_moisture_3_to_9cm',
    'soil_moisture_9_to_27cm',
    'uv_index',
    'uv_index_clear_sky',
    'is_day',
    'sunshine_duration',
    'shortwave_radiation',
    'direct_radiation',
    'diffuse_radiation',
    'direct_normal_irradiance',
    'cape',
    'lifted_index',
    'convective_inhibition',
    'freezing_level_height',
    'boundary_layer_height',
    ...pressureLevelVars,
  ].join(',');

  const dailyVars = [
    'weather_code',
    'temperature_2m_max',
    'temperature_2m_min',
    'apparent_temperature_max',
    'apparent_temperature_min',
    'sunrise',
    'sunset',
    'daylight_duration',
    'sunshine_duration',
    'uv_index_max',
    'uv_index_clear_sky_max',
    'precipitation_sum',
    'rain_sum',
    'showers_sum',
    'snowfall_sum',
    'precipitation_hours',
    'precipitation_probability_max',
    'wind_speed_10m_max',
    'wind_gusts_10m_max',
    'wind_direction_10m_dominant',
    'shortwave_radiation_sum',
    'et0_fao_evapotranspiration',
  ].join(',');

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${currentVars}&minutely_15=${minutely15Vars}&forecast_minutely_15=48&hourly=${hourlyVars}&daily=${dailyVars}&forecast_days=16&timezone=auto`;

  const aqVars = [
    'european_aqi',
    'us_aqi',
    'pm10',
    'pm2_5',
    'carbon_monoxide',
    'nitrogen_dioxide',
    'sulphur_dioxide',
    'ozone',
    'aerosol_optical_depth',
    'dust',
    'uv_index',
    'alder_pollen',
    'birch_pollen',
    'grass_pollen',
    'mugwort_pollen',
    'olive_pollen',
    'ragweed_pollen',
  ].join(',');
  const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=${aqVars}&hourly=${aqVars}&forecast_days=5&timezone=auto`;

  const marineVars = [
    'wave_height',
    'wave_direction',
    'wave_period',
    'wind_wave_height',
    'swell_wave_height',
    'swell_wave_direction',
    'swell_wave_period',
    'secondary_swell_wave_height',
    'ocean_current_velocity',
    'ocean_current_direction',
    'sea_surface_temperature',
    'sea_level_height_msl',
    'wave_peak_period',
  ].join(',');
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&hourly=${marineVars}&forecast_days=5&timezone=auto`;

  const floodUrl = `https://flood-api.open-meteo.com/v1/flood?latitude=${lat}&longitude=${lon}&daily=river_discharge,river_discharge_mean,river_discharge_max&forecast_days=14`;

  const modelsUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation,wind_speed_10m&models=ecmwf_ifs025,gfs_seamless,icon_seamless,meteofrance_seamless,gem_seamless,ukmo_seamless,jma_seamless,bom_access_global,cma_grapes_global&forecast_days=7&timezone=auto`;

  const ensembleUrl = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation&models=ecmwf_ifs025&forecast_days=7&timezone=auto`;

  const [
    forecastRes,
    aqRes,
    marineRes,
    floodRes,
    modelsRes,
    ensembleRes,
    metNorwayRes,
    spaceRes,
  ] = await Promise.allSettled([
    fetchJsonWithTimeout<Record<string, unknown>>(forecastUrl, 9500),
    fetchJsonWithTimeout<Record<string, unknown>>(aqUrl, 7500),
    fetchJsonWithTimeout<Record<string, unknown>>(marineUrl, 7000),
    fetchJsonWithTimeout<Record<string, unknown>>(floodUrl, 7000),
    fetchJsonWithTimeout<Record<string, unknown>>(modelsUrl, 8500),
    fetchJsonWithTimeout<Record<string, unknown>>(ensembleUrl, 8500),
    fetchMetNorway(loc.latitude, loc.longitude),
    fetchSpaceWeather(),
  ]);

  if (forecastRes.status !== 'fulfilled' || !forecastRes.value?.current || !forecastRes.value?.hourly) {
    // Primary live failover: MET Norway Locationforecast 2.0 `complete` (real-time ECMWF / MEPS — zero quota cap!)
    let metForFailover: MetNorwayParsed =
      metNorwayRes.status === 'fulfilled'
        ? metNorwayRes.value
        : {
            summary: {
              available: false,
              updatedAt: null,
              temperature: null,
              humidity: null,
              pressureMsl: null,
              windSpeedKmh: null,
              windDirection: null,
              cloudCover: null,
              next1hPrecip: null,
              next6hPrecip: null,
            },
            hourlyByUtcHour: new Map(),
            rawPayload: null,
          };

    if (!metForFailover.rawPayload) {
      metForFailover = await fetchMetNorway(loc.latitude, loc.longitude);
    }

    const spaceForFailover: SpaceWeatherData =
      spaceRes.status === 'fulfilled'
        ? spaceRes.value
        : {
            available: false,
            observedAt: null,
            kpIndex: null,
            kpStatus: 'Indisponible',
            solarWindSpeedKms: null,
            solarWindDensity: null,
            bzGsmNt: null,
            geomagneticScale: 'G0',
            radioBlackoutScale: 'R0',
            solarRadiationScale: 'S0',
          };

    if (metForFailover.rawPayload) {
      const liveMetBundle = buildCompleteBundleFromMetNorway(
        loc,
        metForFailover.rawPayload,
        metForFailover.summary,
        spaceForFailover
      );
      if (liveMetBundle) {
        bundleCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data: liveMetBundle });
        return liveMetBundle;
      }
    }

    return buildFallbackBundle(loc);
  }

  const activeSources: string[] = ['Open-Meteo HR (15 min + Sondage)'];

  const f = forecastRes.value as Record<string, Record<string, unknown> & unknown>;
  const c = f.current as Record<string, unknown>;
  const h = f.hourly as Record<string, unknown[]>;
  const m15 = (f.minutely_15 ?? {}) as Record<string, unknown[]>;
  const d = f.daily as Record<string, unknown[]>;
  const utcOffsetSeconds = typeof f.utc_offset_seconds === 'number' ? f.utc_offset_seconds : 0;

  const hourlyTimes = (h.time as string[]) ?? [];
  const currentIso = String(c.time ?? hourlyTimes[0] ?? new Date().toISOString());
  const startIdx = Math.max(0, hourlyTimes.findIndex((t) => t >= currentIso.slice(0, 13)));
  const maxHours = Math.min(hourlyTimes.length, startIdx + 168);

  // Parse Minutely 15 (next 12h = 48 intervals)
  const m15Times = (m15.time as string[]) ?? [];
  const m15Start = Math.max(0, m15Times.findIndex((t) => t >= currentIso.slice(0, 16)));
  const minutely15: Minutely15Point[] = [];
  for (let i = m15Start; i < Math.min(m15Times.length, m15Start + 48); i++) {
    minutely15.push({
      time: String(m15Times[i]),
      temperature: num(m15.temperature_2m, i),
      apparentTemperature: num(m15.apparent_temperature, i),
      precipitation: num(m15.precipitation, i),
      rain: num(m15.rain, i),
      snowfall: num(m15.snowfall, i),
      weatherCode: num(m15.weather_code, i),
      windSpeed10m: num(m15.wind_speed_10m, i),
      windGusts10m: num(m15.wind_gusts_10m, i),
      windDirection10m: num(m15.wind_direction_10m, i),
      visibility: num(m15.visibility, i, 15000),
      shortwaveRadiation: num(m15.shortwave_radiation, i),
      lightningPotential: nullableNum(m15.lightning_potential, i),
      isDay: num(m15.is_day, i, 1) === 1,
    });
  }

  // Parse Current Vertical Sounding (1000 -> 200 hPa)
  const approxAlts: Record<number, number> = {
    1000: 110,
    925: 800,
    850: 1500,
    700: 3000,
    500: 5500,
    300: 9200,
    200: 11800,
  };
  const sounding: PressureLevelPoint[] = pressureLevels.map((lvl) => ({
    levelHpa: lvl,
    approxAltMeters: approxAlts[lvl],
    geopotentialHeight: nullableNum(h[`geopotential_height_${lvl}hPa`], startIdx),
    temperature: nullableNum(h[`temperature_${lvl}hPa`], startIdx),
    relativeHumidity: nullableNum(h[`relative_humidity_${lvl}hPa`], startIdx),
    windSpeed: nullableNum(h[`wind_speed_${lvl}hPa`], startIdx),
    windDirection: nullableNum(h[`wind_direction_${lvl}hPa`], startIdx),
  }));

  const hourly: HourlyPoint[] = [];
  for (let i = startIdx; i < maxHours; i++) {
    hourly.push({
      time: String(hourlyTimes[i]),
      temperature: num(h.temperature_2m, i),
      apparentTemperature: num(h.apparent_temperature, i),
      relativeHumidity: num(h.relative_humidity_2m, i),
      dewPoint: num(h.dew_point_2m, i),
      precipitationProbability: num(h.precipitation_probability, i),
      precipitation: num(h.precipitation, i),
      rain: num(h.rain, i),
      showers: num(h.showers, i),
      snowfall: num(h.snowfall, i),
      snowDepth: num(h.snow_depth, i),
      weatherCode: num(h.weather_code, i),
      pressureMsl: num(h.pressure_msl, i, 1013),
      surfacePressure: num(h.surface_pressure, i, 1010),
      cloudCover: num(h.cloud_cover, i),
      cloudCoverLow: num(h.cloud_cover_low, i),
      cloudCoverMid: num(h.cloud_cover_mid, i),
      cloudCoverHigh: num(h.cloud_cover_high, i),
      visibility: num(h.visibility, i, 15000),
      evapotranspiration: num(h.evapotranspiration, i),
      et0Fao: num(h.et0_fao_evapotranspiration, i),
      vapourPressureDeficit: num(h.vapour_pressure_deficit, i),
      windSpeed10m: num(h.wind_speed_10m, i),
      windSpeed80m: num(h.wind_speed_80m, i),
      windSpeed120m: num(h.wind_speed_120m, i),
      windSpeed180m: num(h.wind_speed_180m, i),
      windDirection10m: num(h.wind_direction_10m, i),
      windDirection80m: num(h.wind_direction_80m, i),
      windGusts10m: num(h.wind_gusts_10m, i),
      soilTemp0cm: num(h.soil_temperature_0cm, i),
      soilTemp6cm: num(h.soil_temperature_6cm, i),
      soilTemp18cm: num(h.soil_temperature_18cm, i),
      soilTemp54cm: num(h.soil_temperature_54cm, i),
      soilMoisture0to1cm: num(h.soil_moisture_0_to_1cm, i),
      soilMoisture3to9cm: num(h.soil_moisture_3_to_9cm, i),
      soilMoisture9to27cm: num(h.soil_moisture_9_to_27cm, i),
      uvIndex: num(h.uv_index, i),
      uvIndexClearSky: num(h.uv_index_clear_sky, i),
      isDay: num(h.is_day, i, 1) === 1,
      sunshineDuration: num(h.sunshine_duration, i),
      shortwaveRadiation: num(h.shortwave_radiation, i),
      directRadiation: num(h.direct_radiation, i),
      diffuseRadiation: num(h.diffuse_radiation, i),
      directNormalIrradiance: num(h.direct_normal_irradiance, i),
      cape: num(h.cape, i),
      liftedIndex: num(h.lifted_index, i),
      convectiveInhibition: num(h.convective_inhibition, i),
      freezingLevelHeight: num(h.freezing_level_height, i),
      boundaryLayerHeight: num(h.boundary_layer_height, i),
      temp850hPa: nullableNum(h.temperature_850hPa, i),
      temp500hPa: nullableNum(h.temperature_500hPa, i),
      wind200hPa: nullableNum(h.wind_speed_200hPa, i),
    });
  }

  const dailyTimes = (d?.time as string[]) ?? [];
  const daily: DailyPoint[] = dailyTimes.map((dateStr, i) => ({
    date: String(dateStr),
    weatherCode: num(d.weather_code, i),
    temperatureMax: num(d.temperature_2m_max, i),
    temperatureMin: num(d.temperature_2m_min, i),
    apparentTemperatureMax: num(d.apparent_temperature_max, i),
    apparentTemperatureMin: num(d.apparent_temperature_min, i),
    sunrise: String(d.sunrise?.[i] ?? ''),
    sunset: String(d.sunset?.[i] ?? ''),
    daylightDuration: num(d.daylight_duration, i),
    sunshineDuration: num(d.sunshine_duration, i),
    uvIndexMax: num(d.uv_index_max, i),
    uvIndexClearSkyMax: num(d.uv_index_clear_sky_max, i),
    precipitationSum: num(d.precipitation_sum, i),
    rainSum: num(d.rain_sum, i),
    showersSum: num(d.showers_sum, i),
    snowfallSum: num(d.snowfall_sum, i),
    precipitationHours: num(d.precipitation_hours, i),
    precipitationProbabilityMax: num(d.precipitation_probability_max, i),
    windSpeedMax: num(d.wind_speed_10m_max, i),
    windGustsMax: num(d.wind_gusts_10m_max, i),
    windDirectionDominant: num(d.wind_direction_10m_dominant, i),
    shortwaveRadiationSum: num(d.shortwave_radiation_sum, i),
    et0FaoSum: num(d.et0_fao_evapotranspiration, i),
  }));

  // Parse Air Quality
  let airQuality: AirQualityData = { available: false, current: null, hourly: [] };
  if (aqRes.status === 'fulfilled' && aqRes.value?.hourly) {
    activeSources.push('CAMS Europe Air & Pollens');
    const aqData = aqRes.value as Record<string, Record<string, unknown>>;
    const aqH = aqData.hourly as Record<string, unknown[]>;
    const aqC = aqData.current as Record<string, unknown> | undefined;
    const aqTimes = (aqH.time as string[]) ?? [];
    const aqStart = Math.max(0, aqTimes.findIndex((t) => t >= currentIso.slice(0, 13)));
    const aqHourly: AirQualityPoint[] = [];

    for (let i = aqStart; i < Math.min(aqTimes.length, aqStart + 96); i++) {
      aqHourly.push({
        time: String(aqTimes[i]),
        europeanAqi: nullableNum(aqH.european_aqi, i),
        usAqi: nullableNum(aqH.us_aqi, i),
        pm10: nullableNum(aqH.pm10, i),
        pm25: nullableNum(aqH.pm2_5, i),
        carbonMonoxide: nullableNum(aqH.carbon_monoxide, i),
        nitrogenDioxide: nullableNum(aqH.nitrogen_dioxide, i),
        sulphurDioxide: nullableNum(aqH.sulphur_dioxide, i),
        ozone: nullableNum(aqH.ozone, i),
        aerosolOpticalDepth: nullableNum(aqH.aerosol_optical_depth, i),
        dust: nullableNum(aqH.dust, i),
        uvIndex: nullableNum(aqH.uv_index, i),
        alderPollen: nullableNum(aqH.alder_pollen, i),
        birchPollen: nullableNum(aqH.birch_pollen, i),
        grassPollen: nullableNum(aqH.grass_pollen, i),
        mugwortPollen: nullableNum(aqH.mugwort_pollen, i),
        olivePollen: nullableNum(aqH.olive_pollen, i),
        ragweedPollen: nullableNum(aqH.ragweed_pollen, i),
      });
    }

    const currentAq: AirQualityPoint | null = aqC
      ? {
          time: String(aqC.time ?? currentIso),
          europeanAqi: typeof aqC.european_aqi === 'number' ? aqC.european_aqi : aqHourly[0]?.europeanAqi ?? null,
          usAqi: typeof aqC.us_aqi === 'number' ? aqC.us_aqi : aqHourly[0]?.usAqi ?? null,
          pm10: typeof aqC.pm10 === 'number' ? aqC.pm10 : aqHourly[0]?.pm10 ?? null,
          pm25: typeof aqC.pm2_5 === 'number' ? aqC.pm2_5 : aqHourly[0]?.pm25 ?? null,
          carbonMonoxide: typeof aqC.carbon_monoxide === 'number' ? aqC.carbon_monoxide : aqHourly[0]?.carbonMonoxide ?? null,
          nitrogenDioxide: typeof aqC.nitrogen_dioxide === 'number' ? aqC.nitrogen_dioxide : aqHourly[0]?.nitrogenDioxide ?? null,
          sulphurDioxide: typeof aqC.sulphur_dioxide === 'number' ? aqC.sulphur_dioxide : aqHourly[0]?.sulphurDioxide ?? null,
          ozone: typeof aqC.ozone === 'number' ? aqC.ozone : aqHourly[0]?.ozone ?? null,
          aerosolOpticalDepth: typeof aqC.aerosol_optical_depth === 'number' ? aqC.aerosol_optical_depth : aqHourly[0]?.aerosolOpticalDepth ?? null,
          dust: typeof aqC.dust === 'number' ? aqC.dust : aqHourly[0]?.dust ?? null,
          uvIndex: typeof aqC.uv_index === 'number' ? aqC.uv_index : aqHourly[0]?.uvIndex ?? null,
          alderPollen: typeof aqC.alder_pollen === 'number' ? aqC.alder_pollen : aqHourly[0]?.alderPollen ?? null,
          birchPollen: typeof aqC.birch_pollen === 'number' ? aqC.birch_pollen : aqHourly[0]?.birchPollen ?? null,
          grassPollen: typeof aqC.grass_pollen === 'number' ? aqC.grass_pollen : aqHourly[0]?.grassPollen ?? null,
          mugwortPollen: typeof aqC.mugwort_pollen === 'number' ? aqC.mugwort_pollen : aqHourly[0]?.mugwortPollen ?? null,
          olivePollen: typeof aqC.olive_pollen === 'number' ? aqC.olive_pollen : aqHourly[0]?.olivePollen ?? null,
          ragweedPollen: typeof aqC.ragweed_pollen === 'number' ? aqC.ragweed_pollen : aqHourly[0]?.ragweedPollen ?? null,
        }
      : aqHourly[0] ?? null;

    airQuality = {
      available: currentAq !== null || aqHourly.length > 0,
      current: currentAq,
      hourly: aqHourly,
    };
  }

  // Parse Marine & Ocean Currents
  let marine: MarineData = { available: false, current: null, hourly: [] };
  if (marineRes.status === 'fulfilled' && marineRes.value?.hourly) {
    const mH = marineRes.value.hourly as Record<string, unknown[]>;
    const mTimes = (mH.time as string[]) ?? [];
    const mStart = Math.max(0, mTimes.findIndex((t) => t >= currentIso.slice(0, 13)));
    const mHourly = [];
    let hasAnyMarineValue = false;

    for (let i = mStart; i < Math.min(mTimes.length, mStart + 96); i++) {
      const waveHeight = nullableNum(mH.wave_height, i);
      const sst = nullableNum(mH.sea_surface_temperature, i);
      if (waveHeight !== null || sst !== null) hasAnyMarineValue = true;
      mHourly.push({
        time: String(mTimes[i]),
        waveHeight,
        waveDirection: nullableNum(mH.wave_direction, i),
        wavePeriod: nullableNum(mH.wave_period, i),
        windWaveHeight: nullableNum(mH.wind_wave_height, i),
        swellWaveHeight: nullableNum(mH.swell_wave_height, i),
        swellWaveDirection: nullableNum(mH.swell_wave_direction, i),
        swellWavePeriod: nullableNum(mH.swell_wave_period, i),
        secondarySwellHeight: nullableNum(mH.secondary_swell_wave_height, i),
        oceanCurrentVelocity: nullableNum(mH.ocean_current_velocity, i),
        oceanCurrentDirection: nullableNum(mH.ocean_current_direction, i),
        seaSurfaceTemperature: sst,
        seaLevelHeightMsl: nullableNum(mH.sea_level_height_msl, i),
        wavePeakPeriod: nullableNum(mH.wave_peak_period, i),
      });
    }

    if (hasAnyMarineValue) {
      activeSources.push('Open-Meteo Marine & Courants');
      marine = { available: true, current: mHourly[0] ?? null, hourly: mHourly };
    }
  }

  // Parse Hydrology
  let hydrology: HydrologyData = { available: false, daily: [] };
  if (floodRes.status === 'fulfilled' && floodRes.value?.daily) {
    const flD = floodRes.value.daily as Record<string, unknown[]>;
    const flTimes = (flD.time as string[]) ?? [];
    const flDaily = flTimes.map((dt, i) => ({
      date: String(dt),
      riverDischarge: nullableNum(flD.river_discharge, i),
      riverDischargeMean: nullableNum(flD.river_discharge_mean, i),
      riverDischargeMax: nullableNum(flD.river_discharge_max, i),
    }));
    if (flDaily.some((p) => p.riverDischarge !== null)) {
      activeSources.push('GloFAS Hydrologie');
      hydrology = { available: true, daily: flDaily };
    }
  }

  // Parse MET Norway independent source
  const metParsed: MetNorwayParsed =
    metNorwayRes.status === 'fulfilled'
      ? metNorwayRes.value
      : {
          summary: {
            available: false,
            updatedAt: null,
            temperature: null,
            humidity: null,
            pressureMsl: null,
            windSpeedKmh: null,
            windDirection: null,
            cloudCover: null,
            next1hPrecip: null,
            next6hPrecip: null,
          },
          hourlyByUtcHour: new Map(),
          rawPayload: null,
        };
  if (metParsed.summary.available) {
    activeSources.push('MET Norway (Yr.no)');
  }

  // Parse Multi-Model 9 Open-Meteo Global Agencies + MET Norway fusion (10 agencies total)
  let models: ModelComparisonData = { available: false, sourcesActive: [], hourly: [] };
  if (modelsRes.status === 'fulfilled' && modelsRes.value?.hourly) {
    const modH = modelsRes.value.hourly as Record<string, unknown[]>;
    const modTimes = (modH.time as string[]) ?? [];
    const modStart = Math.max(0, modTimes.findIndex((t) => t >= currentIso.slice(0, 13)));
    const modHourly: ModelSeriesPoint[] = [];
    const sourceSet = new Set<string>();

    for (let i = modStart; i < Math.min(modTimes.length, modStart + 168); i++) {
      const localIso = String(modTimes[i]);
      // Convert local ISO (YYYY-MM-DDTHH:MM) to UTC hour key for MET Norway lookup
      const localMs = Date.parse(`${localIso}:00Z`);
      const utcKey = !Number.isNaN(localMs)
        ? new Date(localMs - utcOffsetSeconds * 1000).toISOString().slice(0, 13)
        : '';
      const metPt = utcKey ? metParsed.hourlyByUtcHour.get(utcKey) : undefined;

      const ecmwfTemp = nullableNum(modH.temperature_2m_ecmwf_ifs025, i);
      const gfsTemp = nullableNum(modH.temperature_2m_gfs_seamless, i);
      const iconTemp = nullableNum(modH.temperature_2m_icon_seamless, i);
      const meteofranceTemp = nullableNum(modH.temperature_2m_meteofrance_seamless, i);
      const gemTemp = nullableNum(modH.temperature_2m_gem_seamless, i);
      const ukmoTemp = nullableNum(modH.temperature_2m_ukmo_seamless, i);
      const jmaTemp = nullableNum(modH.temperature_2m_jma_seamless, i);
      const bomTemp = nullableNum(modH.temperature_2m_bom_access_global, i);
      const cmaTemp = nullableNum(modH.temperature_2m_cma_grapes_global, i);
      const metNorwayTemp = metPt?.temp ?? null;

      if (ecmwfTemp !== null) sourceSet.add('ECMWF IFS');
      if (gfsTemp !== null) sourceSet.add('NOAA GFS');
      if (iconTemp !== null) sourceSet.add('DWD ICON');
      if (meteofranceTemp !== null) sourceSet.add('Météo-France');
      if (gemTemp !== null) sourceSet.add('GEM Canada');
      if (ukmoTemp !== null) sourceSet.add('UK Met Office');
      if (jmaTemp !== null) sourceSet.add('JMA Japon');
      if (bomTemp !== null) sourceSet.add('BOM Australie');
      if (cmaTemp !== null) sourceSet.add('CMA Chine');
      if (metNorwayTemp !== null) sourceSet.add('MET Norway');

      modHourly.push({
        time: localIso,
        ecmwfTemp,
        gfsTemp,
        iconTemp,
        meteofranceTemp,
        gemTemp,
        ukmoTemp,
        jmaTemp,
        bomTemp,
        cmaTemp,
        metNorwayTemp,
        ecmwfPrecip: nullableNum(modH.precipitation_ecmwf_ifs025, i),
        gfsPrecip: nullableNum(modH.precipitation_gfs_seamless, i),
        iconPrecip: nullableNum(modH.precipitation_icon_seamless, i),
        meteofrancePrecip: nullableNum(modH.precipitation_meteofrance_seamless, i),
        gemPrecip: nullableNum(modH.precipitation_gem_seamless, i),
        ukmoPrecip: nullableNum(modH.precipitation_ukmo_seamless, i),
        jmaPrecip: nullableNum(modH.precipitation_jma_seamless, i),
        bomPrecip: nullableNum(modH.precipitation_bom_access_global, i),
        cmaPrecip: nullableNum(modH.precipitation_cma_grapes_global, i),
        metNorwayPrecip: metPt?.precip ?? null,
        ecmwfWind: nullableNum(modH.wind_speed_10m_ecmwf_ifs025, i),
        gfsWind: nullableNum(modH.wind_speed_10m_gfs_seamless, i),
        iconWind: nullableNum(modH.wind_speed_10m_icon_seamless, i),
        meteofranceWind: nullableNum(modH.wind_speed_10m_meteofrance_seamless, i),
        jmaWind: nullableNum(modH.wind_speed_10m_jma_seamless, i),
        metNorwayWind: metPt?.windKmh ?? null,
      });
    }

    if (modHourly.length > 0) {
      const list = Array.from(sourceSet);
      activeSources.push(`Multi-Modèles (${list.length} agences)`);
      models = { available: true, sourcesActive: list, hourly: modHourly };
    }
  }

  // Parse Ensemble Probabilistic P10 / P50 / P90 (ECMWF 51 members)
  let ensemble: EnsembleData = { available: false, memberCount: 0, hourly: [] };
  if (ensembleRes.status === 'fulfilled' && ensembleRes.value?.hourly) {
    const ensH = ensembleRes.value.hourly as Record<string, unknown[]>;
    const ensTimes = (ensH.time as string[]) ?? [];
    const tempMemberKeys = Object.keys(ensH).filter((k) => k.startsWith('temperature_2m_member'));
    const precipMemberKeys = Object.keys(ensH).filter((k) => k.startsWith('precipitation_member'));
    const ensStart = Math.max(0, ensTimes.findIndex((t) => t >= currentIso.slice(0, 13)));

    if (tempMemberKeys.length >= 5) {
      const ensHourly: EnsemblePoint[] = [];
      for (let i = ensStart; i < Math.min(ensTimes.length, ensStart + 120); i += 1) {
        const temps: number[] = [];
        for (const k of tempMemberKeys) {
          const v = nullableNum(ensH[k], i);
          if (v !== null) temps.push(v);
        }
        temps.sort((a, b) => a - b);

        const precips: number[] = [];
        for (const k of precipMemberKeys) {
          const v = nullableNum(ensH[k], i);
          if (v !== null) precips.push(v);
        }
        precips.sort((a, b) => a - b);

        ensHourly.push({
          time: String(ensTimes[i]),
          tempP10: quantile(temps, 0.1),
          tempP50: quantile(temps, 0.5),
          tempP90: quantile(temps, 0.9),
          precipP10: quantile(precips, 0.1),
          precipP50: quantile(precips, 0.5),
          precipP90: quantile(precips, 0.9),
        });
      }
      if (ensHourly.length > 0) {
        activeSources.push(`Ensemble ECMWF (${tempMemberKeys.length} membres)`);
        ensemble = {
          available: true,
          memberCount: tempMemberKeys.length,
          hourly: ensHourly,
        };
      }
    }
  }

  // Parse NOAA Space Weather
  const spaceWeather: SpaceWeatherData =
    spaceRes.status === 'fulfilled'
      ? spaceRes.value
      : {
          available: false,
          observedAt: null,
          kpIndex: null,
          kpStatus: 'Indisponible',
          solarWindSpeedKms: null,
          solarWindDensity: null,
          bzGsmNt: null,
          geomagneticScale: 'G0',
          radioBlackoutScale: 'R0',
          solarRadiationScale: 'S0',
        };
  if (spaceWeather.available) {
    activeSources.push('NOAA SWPC Météo Spatiale');
  }

  const resolvedElevation =
    typeof f.elevation === 'number' ? Math.round(f.elevation) : loc.elevation;

  const bundle: CompleteWeatherBundle = {
    location: {
      ...loc,
      elevation: resolvedElevation,
      timezone: typeof f.timezone === 'string' ? f.timezone : loc.timezone,
    },
    utcOffsetSeconds,
    timezone: typeof f.timezone === 'string' ? f.timezone : 'UTC',
    timezoneAbbreviation: typeof f.timezone_abbreviation === 'string' ? f.timezone_abbreviation : 'UTC',
    fetchedAt: new Date().toISOString(),
    source: 'live',
    activeSources,
    current: {
      time: currentIso,
      temperature: typeof c.temperature_2m === 'number' ? c.temperature_2m : hourly[0]?.temperature ?? 0,
      apparentTemperature: typeof c.apparent_temperature === 'number' ? c.apparent_temperature : hourly[0]?.apparentTemperature ?? 0,
      relativeHumidity: typeof c.relative_humidity_2m === 'number' ? c.relative_humidity_2m : hourly[0]?.relativeHumidity ?? 0,
      isDay: typeof c.is_day === 'number' ? c.is_day === 1 : true,
      precipitation: typeof c.precipitation === 'number' ? c.precipitation : 0,
      rain: typeof c.rain === 'number' ? c.rain : 0,
      showers: typeof c.showers === 'number' ? c.showers : 0,
      snowfall: typeof c.snowfall === 'number' ? c.snowfall : 0,
      weatherCode: typeof c.weather_code === 'number' ? c.weather_code : 0,
      cloudCover: typeof c.cloud_cover === 'number' ? c.cloud_cover : 0,
      pressureMsl: typeof c.pressure_msl === 'number' ? c.pressure_msl : 1013,
      surfacePressure: typeof c.surface_pressure === 'number' ? c.surface_pressure : 1010,
      windSpeed10m: typeof c.wind_speed_10m === 'number' ? c.wind_speed_10m : 0,
      windDirection10m: typeof c.wind_direction_10m === 'number' ? c.wind_direction_10m : 0,
      windGusts10m: typeof c.wind_gusts_10m === 'number' ? c.wind_gusts_10m : 0,
    },
    minutely15,
    sounding,
    hourly,
    daily,
    airQuality,
    marine,
    hydrology,
    models,
    ensemble,
    metNorway: metParsed.summary,
    spaceWeather,
  };

  setBoundedCache(bundleCache, key, { expiresAt: Date.now() + CACHE_TTL_MS, data: bundle }, MAX_BUNDLE_CACHE);
  return bundle;
  })().finally(() => {
    bundleInFlight.delete(key);
  });

  bundleInFlight.set(key, job);
  return job;
}

/**
 * Fetches a high-precision 13x13 = 169-point regional/micro-local multi-timestep (5-day / 41 frames)
 * forecast grid spanning from continental (28°) down to hyper-local micro-scale (0.04°, ~750 m spacing!).
 * Powered by MET Norway Locationforecast 2.0 (ECMWF 9km + MEPS 2.5km) with optional AQI enrichment.
 */
export async function fetchRegionalForecastGrid(
  centerLat: number,
  centerLon: number,
  spanDeg = 3.6
): Promise<RegionalForecastGridResponse> {
  const safeSpan = Math.max(0.04, Math.min(28, spanDeg));
  const key = `${centerLat.toFixed(3)},${centerLon.toFixed(3)},${safeSpan.toFixed(3)}`;
  const cached = gridCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const existingJob = gridInFlight.get(key);
  if (existingJob) {
    return existingJob;
  }

  const job = (async (): Promise<RegionalForecastGridResponse> => {
    const gridSize = 13;
    const half = (gridSize - 1) / 2;
    const lats: number[] = [];
    const lons: number[] = [];
    const lonScale = 1 / Math.max(0.35, Math.cos((centerLat * Math.PI) / 180));

    // Ordered south -> north (row), west -> east (col) for bicubic/sparse heatmap interpolation
    for (let row = 0; row < gridSize; row++) {
      const dy = (row - half) / half; // -1 .. +1
      for (let col = 0; col < gridSize; col++) {
        const dx = (col - half) / half; // -1 .. +1
        const lat = Math.max(-80, Math.min(80, centerLat + dy * safeSpan));
        const lon = Math.max(-179.5, Math.min(179.5, centerLon + dx * safeSpan * lonScale));
        lats.push(Number(lat.toFixed(4)));
        lons.push(Number(lon.toFixed(4)));
      }
    }

    const bounds = {
      south: Math.min(...lats),
      north: Math.max(...lats),
      west: Math.min(...lons),
      east: Math.max(...lons),
    };

    const times = buildTargetTimelineUtc(Date.now(), 73);

    // Optional AQI enrichment sampled on a lightweight 5x5 sub-grid (never blocks if Open-Meteo is rate-limited)
    const aqSubLats: number[] = [];
    const aqSubLons: number[] = [];
    for (let r = 0; r < gridSize; r += 3) {
      for (let c = 0; c < gridSize; c += 3) {
        const idx = r * gridSize + c;
        aqSubLats.push(lats[idx]);
        aqSubLons.push(lons[idx]);
      }
    }
    const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${aqSubLats.join(',')}&longitude=${aqSubLons.join(',')}&hourly=european_aqi&forecast_days=3&timezone=UTC`;

    const [metResult, aqRes] = await Promise.all([
      fetchMetNorwayPointGrid(lats, lons, times, 32),
      fetchJsonWithTimeout<Array<Record<string, unknown>> | Record<string, unknown>>(aqUrl, 4500).catch(
        () => null
      ),
    ]);

    if (metResult.successCount >= 30) {
      const points = metResult.points;

      // Attach optional AQI values when available by nearest sub-grid sample
      if (aqRes) {
        const aqItems = Array.isArray(aqRes) ? aqRes : [aqRes];
        const aqMaps = aqItems.map((it) => {
          const aqHr = (it?.hourly ?? {}) as Record<string, unknown[]>;
          const aqTimes = (aqHr.time as string[]) ?? [];
          const map = new Map<string, number | null>();
          for (let k = 0; k < aqTimes.length; k++) {
            map.set(String(aqTimes[k]), nullableNum(aqHr.european_aqi, k));
          }
          return map;
        });

        for (let r = 0; r < gridSize; r++) {
          const ar = Math.min(4, Math.round(r / 3));
          for (let c = 0; c < gridSize; c++) {
            const ac = Math.min(4, Math.round(c / 3));
            const aqMap = aqMaps[ar * 5 + ac];
            if (aqMap) {
              points[r * gridSize + c].eaqis = times.map((tm) => aqMap.get(tm) ?? null);
            }
          }
        }
      }

      const response: RegionalForecastGridResponse = {
        centerLat,
        centerLon,
        spanDeg: safeSpan,
        gridSize,
        rows: gridSize,
        cols: gridSize,
        scope: 'regional',
        times,
        bounds,
        points,
      };

      if (gridCache.size >= MAX_REGIONAL_GRID_CACHE) {
        const oldestKey = gridCache.keys().next().value;
        if (oldestKey) gridCache.delete(oldestKey);
      }
      gridCache.set(key, { expiresAt: Date.now() + REGIONAL_GRID_TTL_MS, data: response });
      return response;
    }

    // Deterministic offline fallback only if upstream is completely offline
    const fallbackPoints: RegionalForecastGridPoint[] = lats.map((lat, idx) => {
      const lon = lons[idx];
      const dLat = lat - centerLat;
      const dLon = lon - centerLon;
      return {
        latitude: lat,
        longitude: lon,
        temperatures: times.map((_, t) => Number((12 - dLat * 0.65 + Math.sin(t * 0.5 + dLon) * 3).toFixed(1))),
        windSpeeds: times.map((_, t) => Number((14 + Math.abs(dLat * 3) + Math.sin(t * 0.4) * 5).toFixed(1))),
        windDirections: times.map((_, t) => Math.round((220 + dLon * 10 + t * 5 + 360) % 360)),
        windGusts: times.map((_, t) => Number((24 + Math.abs(dLat * 4) + Math.sin(t * 0.4) * 7).toFixed(1))),
        precipitations: times.map((_, t) => Math.max(0, Number((Math.sin(t * 0.6 + dLat + dLon) * 1.4 - 0.9).toFixed(2)))),
        snowfalls: times.map(() => 0),
        pressures: times.map((_, t) => Number((1014 + dLat * 1.1 + Math.cos(t * 0.3) * 3).toFixed(1))),
        cloudCovers: times.map((_, t) => Math.round(50 + Math.sin(t * 0.5 + dLon) * 35)),
        uvIndices: times.map((_, t) => Number((Math.max(0, Math.sin(t * 0.8)) * 4).toFixed(1))),
        capes: times.map((_, t) => Math.round(Math.max(0, Math.sin(t * 0.7 + dLat)) * 350)),
        eaqis: times.map(() => 28),
      };
    });

    return {
      centerLat,
      centerLon,
      spanDeg: safeSpan,
      gridSize,
      rows: gridSize,
      cols: gridSize,
      scope: 'regional',
      times,
      bounds,
      points: fallbackPoints,
    };
  })().finally(() => {
    gridInFlight.delete(key);
  });

  gridInFlight.set(key, job);
  return job;
}

export async function fetchRadarTimeline(): Promise<RadarTimelineData> {
  if (radarCache && radarCache.expiresAt > Date.now()) {
    return radarCache.data;
  }
  if (radarInFlight) {
    return radarInFlight;
  }

  radarInFlight = (async (): Promise<RadarTimelineData> => {
    try {
      const raw = await fetchJsonWithTimeout<{
        host?: string;
        generated?: number;
        radar?: {
          past?: Array<{ time: number; path: string }>;
          nowcast?: Array<{ time: number; path: string }>;
        };
        satellite?: {
          infrared?: Array<{ time: number; path: string }>;
        };
      }>('https://api.rainviewer.com/public/weather-maps.json', 6000);

      const radarFrames: RadarFrame[] = [
        ...(raw.radar?.past ?? []).map((f) => ({ time: f.time, path: f.path, kind: 'past' as const })),
        ...(raw.radar?.nowcast ?? []).map((f) => ({ time: f.time, path: f.path, kind: 'nowcast' as const })),
      ];

      const satelliteFrames: RadarFrame[] = (raw.satellite?.infrared ?? []).map((f) => ({
        time: f.time,
        path: f.path,
        kind: 'satellite' as const,
      }));

      const data: RadarTimelineData = {
        host: raw.host ?? 'https://tilecache.rainviewer.com',
        radarFrames,
        satelliteFrames,
        generated: raw.generated ?? Math.floor(Date.now() / 1000),
      };
      radarCache = { expiresAt: Date.now() + CACHE_TTL_MS, data };
      return data;
    } catch {
      return {
        host: 'https://tilecache.rainviewer.com',
        radarFrames: [],
        satelliteFrames: [],
        generated: Math.floor(Date.now() / 1000),
      };
    }
  })().finally(() => {
    radarInFlight = null;
  });

  return radarInFlight;
}
