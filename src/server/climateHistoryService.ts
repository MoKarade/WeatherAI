import type {
  GeoLocation,
  GlobalClimateHistory,
  LocationClimateHistory,
} from '../types/weather.ts';
import {
  analyzeLocationHistory,
  assembleGlobalClimateHistory,
  parseGistempCsv,
  parseHadcrut5Csv,
  parseNasaPowerDailyJson,
  parseNoaaCo2Txt,
  type Era5DailyArrays,
} from '../utils/climateHistoryMath.ts';
import {
  aggregateRegionDailyArrays,
  findClimateTerritory,
} from '../utils/climateRegions.ts';
import { setBoundedCache } from './securityGuard.ts';
import { safeParseJson } from '../utils/safeJson.ts';

const HISTORY_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours cache
const MAX_LOCATION_HISTORY_CACHE = 150;
const MAX_REGION_HISTORY_CACHE = 60;

let globalHistoryCache: { expiresAt: number; data: GlobalClimateHistory } | null = null;
let globalInFlight: Promise<GlobalClimateHistory> | null = null;

const locationHistoryCache = new Map<string, { expiresAt: number; data: LocationClimateHistory }>();
const locationInFlight = new Map<string, Promise<LocationClimateHistory>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchTextWithTimeout(url: string, timeoutMs = 12000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'MeteoScope/2.0 (climate-history)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithRetry<T>(url: string, timeoutMs = 26000, maxRetries = 2): Promise<T> {
  let lastError: Error = new Error('Erreur réseau');
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'MeteoScope/2.0 (climate-history)' },
      });
      if (res.status === 429 && attempt < maxRetries) {
        clearTimeout(timer);
        await sleep(1400 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        throw new Error(
          res.status === 429
            ? 'Limite temporaire de requêtes des archives ERA5 atteinte — réessayez dans quelques secondes.'
            : `HTTP ${res.status}`
        );
      }
      return await safeParseJson<T>(res);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries && !lastError.message.includes('HTTP 400')) {
        await sleep(900 * (attempt + 1));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

/**
 * Fetches live official planetary instrumental climate history since 1850:
 * - Met Office HadCRUT5 (1850 -> present)
 * - NASA GISS GISTEMP v4 (1880 -> present)
 * - NOAA Global Monitoring Lab Mauna Loa CO2 (1959 -> present)
 */
export async function fetchGlobalClimateHistory(): Promise<GlobalClimateHistory> {
  if (globalHistoryCache && globalHistoryCache.expiresAt > Date.now()) {
    return globalHistoryCache.data;
  }
  if (globalInFlight) {
    return globalInFlight;
  }

  globalInFlight = (async () => {
    const [hadRes, gisRes, co2Res] = await Promise.allSettled([
      fetchTextWithTimeout(
        'https://www.metoffice.gov.uk/hadobs/hadcrut5/data/HadCRUT.5.0.2.0/analysis/diagnostics/HadCRUT.5.0.2.0.analysis.summary_series.global.annual.csv',
        9000
      ),
      fetchTextWithTimeout(
        'https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv',
        9000
      ),
      fetchTextWithTimeout(
        'https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_annmean_mlo.txt',
        9000
      ),
    ]);

    const hadRows = hadRes.status === 'fulfilled' ? parseHadcrut5Csv(hadRes.value) : [];
    const gisRows = gisRes.status === 'fulfilled' ? parseGistempCsv(gisRes.value) : [];
    const co2Rows = co2Res.status === 'fulfilled' ? parseNoaaCo2Txt(co2Res.value) : [];

    const data = assembleGlobalClimateHistory(hadRows, gisRows, co2Rows);
    globalHistoryCache = { expiresAt: Date.now() + HISTORY_TTL_MS, data };
    return data;
  })().finally(() => {
    globalInFlight = null;
  });

  return globalInFlight;
}

function normalizeEra5Daily(raw?: Partial<Era5DailyArrays>): Era5DailyArrays {
  const merged: Era5DailyArrays = {
    time: [],
    temperature_2m_max: [],
    temperature_2m_min: [],
    temperature_2m_mean: [],
    precipitation_sum: [],
    snowfall_sum: [],
    wind_speed_10m_max: [],
    wind_gusts_10m_max: [],
    shortwave_radiation_sum: [],
    et0_fao_evapotranspiration: [],
  };

  if (!raw || !Array.isArray(raw.time)) return merged;
  const len = raw.time.length;
  const keys: Array<keyof Era5DailyArrays> = [
    'time',
    'temperature_2m_max',
    'temperature_2m_min',
    'temperature_2m_mean',
    'precipitation_sum',
    'snowfall_sum',
    'wind_speed_10m_max',
    'wind_gusts_10m_max',
    'shortwave_radiation_sum',
    'et0_fao_evapotranspiration',
  ];

  for (const k of keys) {
    const arr = raw[k];
    if (Array.isArray(arr)) {
      for (let i = 0; i < len; i++) {
        (merged[k] as unknown[]).push(arr[i] ?? null);
      }
    } else {
      for (let i = 0; i < len; i++) {
        (merged[k] as unknown[]).push(null);
      }
    }
  }
  return merged;
}

/**
 * Fetches full daily Copernicus ERA5 reanalysis from 1940-01-01 to latest available day
 * in a single efficient HTTP request with 0.25°-cell caching (ERA5 native grid resolution)
 * and in-flight deduplication to avoid Open-Meteo rate limits.
 */
const regionHistoryCache = new Map<string, { expiresAt: number; data: LocationClimateHistory }>();
const regionInFlight = new Map<string, Promise<LocationClimateHistory>>();

async function fetchRawEra5Point(lat: number, lon: number, endDate: string): Promise<Era5DailyArrays> {
  const dailyVars = [
    'temperature_2m_max',
    'temperature_2m_min',
    'temperature_2m_mean',
    'precipitation_sum',
    'snowfall_sum',
    'wind_speed_10m_max',
    'wind_gusts_10m_max',
    'shortwave_radiation_sum',
    'et0_fao_evapotranspiration',
  ].join(',');

  const era5Url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&start_date=1940-01-01&end_date=${endDate}&daily=${dailyVars}&timezone=UTC`;
  try {
    const payload = await fetchJsonWithRetry<{ daily?: Partial<Era5DailyArrays> }>(era5Url, 22000, 1);
    const normalized = normalizeEra5Daily(payload.daily);
    if (normalized.time.length >= 365) return normalized;
  } catch {
    // Fallback to NASA POWER MERRA-2
  }
  const nasaEnd = endDate.replace(/-/g, '');
  const nasaUrl = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M,T2M_MAX,T2M_MIN,PRECTOTCORR,WS10M_MAX,ALLSKY_SFC_SW_DWN&community=AG&longitude=${lon.toFixed(3)}&latitude=${lat.toFixed(3)}&start=19810101&end=${nasaEnd}&format=JSON`;
  const nasaJson = await fetchJsonWithRetry<{
    properties?: { parameter?: Record<string, Record<string, number>> };
  }>(nasaUrl, 24000, 1);
  return parseNasaPowerDailyJson(nasaJson);
}

/**
 * Fetches full daily historical climate archive (1940 -> present) for an entire
 * continent or country by aggregating multiple spatially distributed ERA5 stations.
 */
export async function fetchRegionClimateHistory(
  regionId: string
): Promise<LocationClimateHistory> {
  const territory = findClimateTerritory(regionId);
  if (!territory) {
    throw new Error(`Territoire climatique inconnu : ${regionId}`);
  }

  const cached = regionHistoryCache.get(territory.id);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const pending = regionInFlight.get(territory.id);
  if (pending) return pending;

  const task = (async () => {
    const endDate = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);

    // Fetch up to 4 representative points in parallel with gentle fault tolerance
    const pointsToFetch = territory.points.slice(0, 4);
    const settled = await Promise.allSettled(
      pointsToFetch.map((pt) => fetchRawEra5Point(pt.lat, pt.lon, endDate))
    );

    const validSeries: Era5DailyArrays[] = [];
    const usedLabels: string[] = [];
    settled.forEach((res, idx) => {
      if (res.status === 'fulfilled' && res.value.time.length >= 365) {
        validSeries.push(res.value);
        usedLabels.push(pointsToFetch[idx].label);
      }
    });

    if (validSeries.length === 0) {
      throw new Error(`Impossible de charger les archives climatiques pour ${territory.name}.`);
    }

    const composite = aggregateRegionDailyArrays(validSeries);
    const locObj: GeoLocation = {
      name: territory.name,
      country: territory.kind === 'continent' ? 'Continent' : 'Pays / Territoire',
      admin1: `${usedLabels.length} pôles (${usedLabels.join(', ')})`,
      latitude: territory.centerLat,
      longitude: territory.centerLon,
    };

    const sourceLabel = `Composite ERA5 multi-stations (${usedLabels.join(' · ')})`;
    const analysis = analyzeLocationHistory(locObj, composite, sourceLabel);
    setBoundedCache(
      regionHistoryCache,
      territory.id,
      { expiresAt: Date.now() + HISTORY_TTL_MS, data: analysis },
      MAX_REGION_HISTORY_CACHE
    );
    return analysis;
  })().finally(() => {
    regionInFlight.delete(territory.id);
  });

  regionInFlight.set(territory.id, task);
  return task;
}

export async function fetchLocationClimateHistory(
  location: GeoLocation
): Promise<LocationClimateHistory> {
  // ERA5 reanalysis grid resolution is 0.25° (~25 km), so cache at 0.25° resolution
  const gridLat = (Math.round(location.latitude * 4) / 4).toFixed(2);
  const gridLon = (Math.round(location.longitude * 4) / 4).toFixed(2);
  const key = `${gridLat},${gridLon}`;

  const cached = locationHistoryCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, location };
  }

  const pending = locationInFlight.get(key);
  if (pending) {
    const res = await pending;
    return { ...res, location };
  }

  const task = (async () => {
    // ERA5 reanalysis lags real-time by ~5 days
    const endDate = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
    const dailyVars = [
      'temperature_2m_max',
      'temperature_2m_min',
      'temperature_2m_mean',
      'precipitation_sum',
      'snowfall_sum',
      'wind_speed_10m_max',
      'wind_gusts_10m_max',
      'shortwave_radiation_sum',
      'et0_fao_evapotranspiration',
    ].join(',');

    const era5Url = `https://archive-api.open-meteo.com/v1/archive?latitude=${location.latitude.toFixed(3)}&longitude=${location.longitude.toFixed(3)}&start_date=1940-01-01&end_date=${endDate}&daily=${dailyVars}&timezone=UTC`;

    let analysis: LocationClimateHistory;
    try {
      const payload = await fetchJsonWithRetry<{ daily?: Partial<Era5DailyArrays> }>(era5Url, 22000, 1);
      const normalized = normalizeEra5Daily(payload.daily);
      if (normalized.time.length < 365) {
        throw new Error('Archive ERA5 incomplète');
      }
      analysis = analyzeLocationHistory(
        location,
        normalized,
        'Copernicus ERA5 Reanalysis (Open-Meteo Archive 1940–présent)'
      );
    } catch {
      // Seamless automatic fallback to NASA POWER MERRA-2 (1981 -> present, separate NASA servers)
      const nasaEnd = endDate.replace(/-/g, '');
      const nasaUrl = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M,T2M_MAX,T2M_MIN,PRECTOTCORR,WS10M_MAX,ALLSKY_SFC_SW_DWN&community=AG&longitude=${location.longitude.toFixed(3)}&latitude=${location.latitude.toFixed(3)}&start=19810101&end=${nasaEnd}&format=JSON`;
      const nasaJson = await fetchJsonWithRetry<{
        properties?: { parameter?: Record<string, Record<string, number>> };
      }>(nasaUrl, 24000, 1);
      const normalized = parseNasaPowerDailyJson(nasaJson);
      if (normalized.time.length < 365) {
        throw new Error('Archives climatiques temporairement indisponibles — réessayez dans un instant.');
      }
      analysis = analyzeLocationHistory(
        location,
        normalized,
        'NASA POWER / MERRA-2 Reanalysis (1981–présent)'
      );
    }

    setBoundedCache(
      locationHistoryCache,
      key,
      { expiresAt: Date.now() + HISTORY_TTL_MS, data: analysis },
      MAX_LOCATION_HISTORY_CACHE
    );
    return analysis;
  })().finally(() => {
    locationInFlight.delete(key);
  });

  locationInFlight.set(key, task);
  return task;
}
