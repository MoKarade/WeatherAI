import type {
  GlobalAnalysisResponse,
  GlobalEventCategory,
  GlobalEventTrackPoint,
  GlobalStationReading,
  GlobalWeatherEvent,
  RegionalForecastGridPoint,
  RegionalForecastGridResponse,
} from '../types/weather.ts';
import {
  computeGlobalClimateSummary,
  detectSynopticAnomalies,
  parseGdacsRssXml,
  parseNwsSevereAlerts,
  parseUsgsEarthquakes,
  type NwsAlertFeatureRaw,
  type UsgsFeatureRaw,
} from '../utils/globalMath.ts';
import { fetchSpaceWeather } from './weatherService.ts';
import {
  buildTargetTimelineUtc,
  fetchMetNorwayPointGrid,
  readDiskGridCache,
  writeDiskGridCache,
} from './metNorwayGrid.ts';
import { safeParseJson } from '../utils/safeJson.ts';

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

let globalGridCache: CacheEntry<RegionalForecastGridResponse> | null = null;
let globalGridInFlight: Promise<RegionalForecastGridResponse> | null = null;
let globalAnalysisCache: CacheEntry<GlobalAnalysisResponse> | null = null;
let globalAnalysisInFlight: Promise<GlobalAnalysisResponse> | null = null;

const GLOBAL_GRID_TTL_MS = 30 * 60 * 1000;
const GLOBAL_GRID_DISK_PATH = '/tmp/meteoscope-global-grid-800-v3-1h.json';
const GLOBAL_ANALYSIS_TTL_MS = 6 * 60 * 1000;

async function fetchWithTimeout(url: string, timeoutMs = 9500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json, application/xml, text/xml',
        'User-Agent': 'MeteoScope/3.0 (https://meteoscope.app)',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function num(arr: unknown, idx: number, fallback = 0): number {
  if (!Array.isArray(arr)) return fallback;
  const v = arr[idx];
  return typeof v === 'number' && !Number.isNaN(v) ? v : fallback;
}

/**
 * Curated global reference network of 56 WMO synoptic climate observatories
 * covering all continents, oceans, deserts, monsoons, and polar zones.
 * Used strictly for the Global Climate Analysis dashboard (never added to user's saved cities).
 */
interface ReferenceObservatory {
  id: string;
  name: string;
  country: string;
  region: string;
  lat: number;
  lon: number;
}

const GLOBAL_OBSERVATORIES: ReferenceObservatory[] = [
  // Europe
  { id: 'eu-par', name: 'Paris', country: 'France', region: 'Europe', lat: 48.86, lon: 2.35 },
  { id: 'eu-lon', name: 'Londres', country: 'Royaume-Uni', region: 'Europe', lat: 51.51, lon: -0.13 },
  { id: 'eu-mad', name: 'Madrid', country: 'Espagne', region: 'Europe', lat: 40.42, lon: -3.70 },
  { id: 'eu-rom', name: 'Rome', country: 'Italie', region: 'Europe', lat: 41.90, lon: 12.50 },
  { id: 'eu-ber', name: 'Berlin', country: 'Allemagne', region: 'Europe', lat: 52.52, lon: 13.40 },
  { id: 'eu-ath', name: 'Athènes', country: 'Grèce', region: 'Europe', lat: 37.98, lon: 23.73 },
  { id: 'eu-sto', name: 'Stockholm', country: 'Suède', region: 'Europe', lat: 59.33, lon: 18.07 },
  { id: 'eu-rek', name: 'Reykjavik', country: 'Islande', region: 'Europe', lat: 64.15, lon: -21.94 },
  { id: 'eu-mos', name: 'Moscou', country: 'Russie', region: 'Europe', lat: 55.76, lon: 37.62 },
  // Amérique du Nord
  { id: 'na-nyc', name: 'New York', country: 'États-Unis', region: 'Amérique du Nord', lat: 40.71, lon: -74.01 },
  { id: 'na-mia', name: 'Miami', country: 'États-Unis', region: 'Amérique du Nord', lat: 25.76, lon: -80.19 },
  { id: 'na-phx', name: 'Phoenix', country: 'États-Unis', region: 'Amérique du Nord', lat: 33.45, lon: -112.07 },
  { id: 'na-chi', name: 'Chicago', country: 'États-Unis', region: 'Amérique du Nord', lat: 41.88, lon: -87.63 },
  { id: 'na-sea', name: 'Seattle', country: 'États-Unis', region: 'Amérique du Nord', lat: 47.61, lon: -122.33 },
  { id: 'na-anc', name: 'Anchorage', country: 'États-Unis', region: 'Amérique du Nord', lat: 61.22, lon: -149.90 },
  { id: 'na-mon', name: 'Montréal', country: 'Canada', region: 'Amérique du Nord', lat: 45.50, lon: -73.57 },
  { id: 'na-yel', name: 'Yellowknife', country: 'Canada', region: 'Amérique du Nord', lat: 62.45, lon: -114.37 },
  { id: 'na-mex', name: 'Mexico', country: 'Mexique', region: 'Amérique du Nord', lat: 19.43, lon: -99.13 },
  { id: 'na-hav', name: 'La Havane', country: 'Cuba', region: 'Amérique du Nord', lat: 23.11, lon: -82.37 },
  // Amérique du Sud
  { id: 'sa-bog', name: 'Bogotá', country: 'Colombie', region: 'Amérique du Sud', lat: 4.71, lon: -74.07 },
  { id: 'sa-man', name: 'Manaus', country: 'Brésil', region: 'Amérique du Sud', lat: -3.12, lon: -60.02 },
  { id: 'sa-rio', name: 'Rio de Janeiro', country: 'Brésil', region: 'Amérique du Sud', lat: -22.91, lon: -43.17 },
  { id: 'sa-lim', name: 'Lima', country: 'Pérou', region: 'Amérique du Sud', lat: -12.05, lon: -77.04 },
  { id: 'sa-san', name: 'Santiago', country: 'Chili', region: 'Amérique du Sud', lat: -33.45, lon: -70.67 },
  { id: 'sa-bue', name: 'Buenos Aires', country: 'Argentine', region: 'Amérique du Sud', lat: -34.60, lon: -58.38 },
  { id: 'sa-ush', name: 'Ushuaïa', country: 'Argentine', region: 'Amérique du Sud', lat: -54.80, lon: -68.30 },
  // Afrique
  { id: 'af-cai', name: 'Le Caire', country: 'Égypte', region: 'Afrique', lat: 30.04, lon: 31.24 },
  { id: 'af-cas', name: 'Casablanca', country: 'Maroc', region: 'Afrique', lat: 33.57, lon: -7.59 },
  { id: 'af-tim', name: 'Tombouctou', country: 'Mali', region: 'Afrique', lat: 16.77, lon: -3.01 },
  { id: 'af-lag', name: 'Lagos', country: 'Nigeria', region: 'Afrique', lat: 6.52, lon: 3.38 },
  { id: 'af-kha', name: 'Khartoum', country: 'Soudan', region: 'Afrique', lat: 15.50, lon: 32.56 },
  { id: 'af-nai', name: 'Nairobi', country: 'Kenya', region: 'Afrique', lat: -1.29, lon: 36.82 },
  { id: 'af-kin', name: 'Kinshasa', country: 'RDC', region: 'Afrique', lat: -4.44, lon: 15.27 },
  { id: 'af-cpt', name: 'Le Cap', country: 'Afrique du Sud', region: 'Afrique', lat: -33.92, lon: 18.42 },
  { id: 'af-tan', name: 'Antananarivo', country: 'Madagascar', region: 'Afrique', lat: -18.88, lon: 47.51 },
  // Asie
  { id: 'as-dub', name: 'Dubaï', country: 'Émirats arabes unis', region: 'Asie', lat: 25.20, lon: 55.27 },
  { id: 'as-riy', name: 'Riyad', country: 'Arabie saoudite', region: 'Asie', lat: 24.71, lon: 46.68 },
  { id: 'as-del', name: 'New Delhi', country: 'Inde', region: 'Asie', lat: 28.61, lon: 77.21 },
  { id: 'as-mum', name: 'Mumbai', country: 'Inde', region: 'Asie', lat: 19.08, lon: 72.88 },
  { id: 'as-ban', name: 'Bangkok', country: 'Thaïlande', region: 'Asie', lat: 13.76, lon: 100.50 },
  { id: 'as-sin', name: 'Singapour', country: 'Singapour', region: 'Asie', lat: 1.35, lon: 103.82 },
  { id: 'as-jak', name: 'Jakarta', country: 'Indonésie', region: 'Asie', lat: -6.21, lon: 106.85 },
  { id: 'as-man', name: 'Manille', country: 'Philippines', region: 'Asie', lat: 14.60, lon: 120.98 },
  { id: 'as-pek', name: 'Pékin', country: 'Chine', region: 'Asie', lat: 39.90, lon: 116.41 },
  { id: 'as-tok', name: 'Tokyo', country: 'Japon', region: 'Asie', lat: 35.68, lon: 139.65 },
  { id: 'as-yak', name: 'Iakoutsk', country: 'Russie', region: 'Asie', lat: 62.04, lon: 129.68 },
  // Océanie
  { id: 'oc-per', name: 'Perth', country: 'Australie', region: 'Océanie', lat: -31.95, lon: 115.86 },
  { id: 'oc-ali', name: 'Alice Springs', country: 'Australie', region: 'Océanie', lat: -23.70, lon: 133.88 },
  { id: 'oc-syd', name: 'Sydney', country: 'Australie', region: 'Océanie', lat: -33.87, lon: 151.21 },
  { id: 'oc-dar', name: 'Darwin', country: 'Australie', region: 'Océanie', lat: -12.46, lon: 130.84 },
  { id: 'oc-auc', name: 'Auckland', country: 'Nouvelle-Zélande', region: 'Océanie', lat: -36.85, lon: 174.76 },
  { id: 'oc-suv', name: 'Suva', country: 'Fidji', region: 'Océanie', lat: -18.14, lon: 178.44 },
  // Zones Polaires
  { id: 'po-lon', name: 'Longyearbyen (Svalbard)', country: 'Norvège', region: 'Zones Polaires', lat: 78.22, lon: 15.63 },
  { id: 'po-nuu', name: 'Nuuk', country: 'Groenland', region: 'Zones Polaires', lat: 64.18, lon: -51.72 },
  { id: 'po-bar', name: 'Utqiaġvik (Alaska)', country: 'États-Unis', region: 'Zones Polaires', lat: 71.29, lon: -156.79 },
  { id: 'po-mcm', name: 'Base McMurdo', country: 'Antarctique', region: 'Zones Polaires', lat: -77.85, lon: 166.67 },
];

/**
 * Fetches a true WORLDWIDE HIGH-PRECISION 20 x 40 = 800-point 5-day (41 timesteps every 3h) forecast grid
 * spanning -68° to +78° latitude and -180° to +180° longitude (6.7x denser than 8x15!).
 * Powered by MET Norway Locationforecast 2.0 (ECMWF + MEPS) with RAM + disk cache and in-flight dedup.
 */
export async function fetchGlobalForecastGrid(): Promise<RegionalForecastGridResponse> {
  if (globalGridCache && globalGridCache.expiresAt > Date.now()) {
    return globalGridCache.data;
  }

  // Fast disk-cache recovery across dev-server restarts (valid for 30 min)
  const diskCached = await readDiskGridCache(GLOBAL_GRID_DISK_PATH, GLOBAL_GRID_TTL_MS);
  if (diskCached) {
    globalGridCache = { data: diskCached, expiresAt: Date.now() + GLOBAL_GRID_TTL_MS };
    return diskCached;
  }

  if (globalGridInFlight) {
    return globalGridInFlight;
  }

  const job = (async (): Promise<RegionalForecastGridResponse> => {
    const rows = 20;
    const cols = 40;
    const south = -68;
    const north = 78;
    const west = -180;
    const east = 180;

    const lats: number[] = [];
    const lons: number[] = [];

    for (let r = 0; r < rows; r++) {
      const lat = Number((south + (r / (rows - 1)) * (north - south)).toFixed(2));
      for (let c = 0; c < cols; c++) {
        // Evenly spaced around the full 360° globe so wrapLon connects seamlessly across ±180°
        const lon = Number((west + (c / cols) * 360).toFixed(2));
        lats.push(lat);
        lons.push(lon);
      }
    }

    const sampledTimes = buildTargetTimelineUtc(Date.now(), 73);
    const { points, successCount } = await fetchMetNorwayPointGrid(lats, lons, sampledTimes, 36);
    if (successCount < 100) {
      throw new Error('Grille mondiale haute précision temporairement indisponible.');
    }

    const payload: RegionalForecastGridResponse = {
      centerLat: 15,
      centerLon: 10,
      spanDeg: 180,
      gridSize: cols,
      rows,
      cols,
      scope: 'global',
      times: sampledTimes,
      bounds: { south, west, north, east },
      points,
    };

    globalGridCache = { data: payload, expiresAt: Date.now() + GLOBAL_GRID_TTL_MS };
    await writeDiskGridCache(GLOBAL_GRID_DISK_PATH, payload);
    return payload;
  })().finally(() => {
    globalGridInFlight = null;
  });

  globalGridInFlight = job;
  return job;
}

function mapEonetCategory(catId: string): GlobalEventCategory | null {
  switch (catId) {
    case 'severeStorms':
      return 'cyclone';
    case 'wildfires':
      return 'wildfire';
    case 'floods':
      return 'flood';
    case 'tempExtremes':
      return 'heatwave';
    case 'drought':
      return 'drought';
    case 'volcanoes':
      return 'volcano';
    case 'seaLakeIce':
      return 'ice';
    case 'dustHaze':
      return 'dust';
    case 'snow':
      return 'coldwave';
    case 'earthquakes':
      return 'earthquake';
    default:
      return null;
  }
}

interface EonetEventRaw {
  id: string;
  title: string;
  description?: string | null;
  link?: string;
  categories?: Array<{ id: string; title: string }>;
  sources?: Array<{ id: string; url?: string }>;
  geometry?: Array<{
    date: string;
    type: string;
    coordinates: number[] | number[][][];
    magnitudeValue?: number | null;
    magnitudeUnit?: string | null;
  }>;
}

function parseEonetEvents(rawEvents: EonetEventRaw[]): GlobalWeatherEvent[] {
  const out: GlobalWeatherEvent[] = [];
  for (const ev of rawEvents) {
    const catId = ev.categories?.[0]?.id ?? '';
    let category = mapEonetCategory(catId);
    if (!category) continue;

    // Refine tempExtremes into coldwave vs heatwave if title says cold/freeze
    if (category === 'heatwave' && /cold|freeze|frost|blizzard|winter/i.test(ev.title)) {
      category = 'coldwave';
    }

    const geoms = Array.isArray(ev.geometry) ? ev.geometry : [];
    const pointGeoms = geoms.filter(
      (g) => g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2
    );
    if (pointGeoms.length === 0) continue;

    const latest = pointGeoms[pointGeoms.length - 1];
    const coords = latest.coordinates as number[];
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue;

    const track: GlobalEventTrackPoint[] | undefined =
      pointGeoms.length > 1
        ? pointGeoms.map((g) => {
            const c = g.coordinates as number[];
            return {
              lat: Number(c[1]),
              lon: Number(c[0]),
              date: g.date,
              magnitude: typeof g.magnitudeValue === 'number' ? g.magnitudeValue : undefined,
            };
          })
        : undefined;

    let severity: GlobalWeatherEvent['severity'] = 'info';
    if (category === 'cyclone') {
      const kts = typeof latest.magnitudeValue === 'number' ? latest.magnitudeValue : 0;
      severity = kts >= 64 ? 'red' : 'orange';
    } else if (category === 'volcano' || category === 'flood' || category === 'heatwave') {
      severity = 'orange';
    } else if (category === 'wildfire' && typeof latest.magnitudeValue === 'number' && latest.magnitudeValue >= 5000) {
      severity = 'orange';
    }

    const magnitude =
      typeof latest.magnitudeValue === 'number'
        ? `${latest.magnitudeValue}${latest.magnitudeUnit ? ` ${latest.magnitudeUnit}` : ''}`
        : undefined;

    out.push({
      id: ev.id,
      title: ev.title,
      category,
      severity,
      source: 'NASA EONET',
      latitude: lat,
      longitude: lon,
      date: latest.date,
      description:
        ev.description ||
        `Suivi satellitaire temps réel NASA EONET${ev.sources?.[0]?.id ? ` (source ${ev.sources[0].id})` : ''}.`,
      magnitude,
      link: ev.sources?.[0]?.url || ev.link,
      track,
      details: {
        windKts: category === 'cyclone' && typeof latest.magnitudeValue === 'number' ? latest.magnitudeValue : undefined,
        sourceAgency: ev.sources?.[0]?.id ? `NASA EONET · ${ev.sources[0].id}` : 'NASA EONET v3',
      },
    });
  }
  return out;
}

async function fetchGlobalStationsFromGrid(): Promise<GlobalStationReading[]> {
  const grid = await fetchGlobalForecastGrid();
  const rows = grid.rows ?? 20;
  const cols = grid.cols ?? 40;
  const { south, north, west } = grid.bounds;

  return GLOBAL_OBSERVATORIES.map((obs) => {
    const rFloat = ((Math.max(south, Math.min(north, obs.lat)) - south) / Math.max(1, north - south)) * (rows - 1);
    const cFloat = ((((obs.lon - west) % 360) + 360) % 360) / 360 * cols;
    const r = Math.max(0, Math.min(rows - 1, Math.round(rFloat)));
    const c = ((Math.round(cFloat) % cols) + cols) % cols;
    const pt = grid.points[r * cols + c];

    const temp = pt?.temperatures?.[0] ?? 14;
    const wind = pt?.windSpeeds?.[0] ?? 12;
    const gusts = pt?.windGusts?.[0] ?? Math.round(wind * 1.45);
    const pressure = pt?.pressures?.[0] ?? 1013;
    const cape = pt?.capes?.[0] ?? 0;
    // Sum next 8 x 3h steps = 24h precipitation (precipitations are mm/h rate)
    let rain24h = 0;
    if (pt?.precipitations) {
      for (let i = 0; i < Math.min(8, pt.precipitations.length); i++) {
        rain24h += (pt.precipitations[i] ?? 0) * 3;
      }
    }
    const cloud = pt?.cloudCovers?.[0] ?? 40;
    const pNow = pt?.precipitations?.[0] ?? 0;
    const weatherCode =
      pNow >= 4 ? 65 : pNow >= 0.4 ? (temp <= 0.5 ? 73 : 61) : cloud >= 80 ? 3 : cloud >= 40 ? 2 : 0;

    return {
      id: obs.id,
      name: obs.name,
      country: obs.country,
      region: obs.region,
      latitude: obs.lat,
      longitude: obs.lon,
      temperature: Number(temp.toFixed(1)),
      apparentTemperature: Number((temp - (wind > 20 ? 2.2 : 0.4)).toFixed(1)),
      windSpeed: Number(wind.toFixed(1)),
      windGusts: Number(gusts.toFixed(1)),
      precipitation24h: Number(rain24h.toFixed(1)),
      pressureMsl: Number(pressure.toFixed(1)),
      cape: Math.round(cape),
      weatherCode,
    };
  });
}

async function fetchGlobalStations(): Promise<{ stations: GlobalStationReading[]; sourceLabel: string }> {
  try {
    const lats = GLOBAL_OBSERVATORIES.map((o) => o.lat.toFixed(2)).join(',');
    const lons = GLOBAL_OBSERVATORIES.map((o) => o.lon.toFixed(2)).join(',');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,pressure_msl,weather_code&hourly=cape&daily=precipitation_sum&forecast_days=1&timezone=UTC`;

    const res = await fetchWithTimeout(url, 8500);
    const raw = await safeParseJson<Array<Record<string, unknown>> | Record<string, unknown>>(res);
    const list = Array.isArray(raw) ? raw : [raw];

    const stations = GLOBAL_OBSERVATORIES.map((obs, i) => {
      const item = list[i] ?? {};
      const cur = (item.current ?? {}) as Record<string, unknown>;
      const daily = (item.daily ?? {}) as Record<string, unknown[]>;
      const hourly = (item.hourly ?? {}) as Record<string, unknown[]>;
      const capes = Array.isArray(hourly.cape)
        ? hourly.cape.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))
        : [];
      const maxCape = capes.length > 0 ? Math.max(...capes) : 0;

      return {
        id: obs.id,
        name: obs.name,
        country: obs.country,
        region: obs.region,
        latitude: obs.lat,
        longitude: obs.lon,
        temperature: Number(cur.temperature_2m ?? 15),
        apparentTemperature: Number(cur.apparent_temperature ?? cur.temperature_2m ?? 15),
        windSpeed: Number(cur.wind_speed_10m ?? 10),
        windGusts: Number(cur.wind_gusts_10m ?? cur.wind_speed_10m ?? 15),
        precipitation24h: num(daily.precipitation_sum, 0, 0),
        pressureMsl: Number(cur.pressure_msl ?? 1013),
        cape: Math.round(maxCape),
        weatherCode: Number(cur.weather_code ?? 0),
      };
    });
    return {
      stations,
      sourceLabel: `Réseau Synoptique Mondial (${stations.length} stations Open-Meteo)`,
    };
  } catch {
    const stations = await fetchGlobalStationsFromGrid();
    return {
      stations,
      sourceLabel: `Réseau Synoptique Mondial (${stations.length} stations MET Norway)`,
    };
  }
}

export async function fetchGlobalAnalysis(): Promise<GlobalAnalysisResponse> {
  if (globalAnalysisCache && globalAnalysisCache.expiresAt > Date.now()) {
    return globalAnalysisCache.data;
  }
  if (globalAnalysisInFlight) {
    return globalAnalysisInFlight;
  }

  globalAnalysisInFlight = (async (): Promise<GlobalAnalysisResponse> => {
  const [
    eonetNonFireRes,
    eonetFireRes,
    gdacsRes,
    nhcRes,
    usgsRes,
    nwsRes,
    stationsRes,
    spaceRes,
  ] = await Promise.allSettled([
    fetchWithTimeout(
      'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category=severeStorms,floods,tempExtremes,drought,volcanoes,seaLakeIce,dustHaze,snow&limit=60',
      7500
    ).then((r) => safeParseJson<{ events?: EonetEventRaw[] }>(r)),
    fetchWithTimeout(
      'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category=wildfires&limit=35',
      7500
    ).then((r) => safeParseJson<{ events?: EonetEventRaw[] }>(r)),
    fetchWithTimeout('https://www.gdacs.org/xml/rss.xml', 7000).then((r) => r.text()),
    fetchWithTimeout('https://www.nhc.noaa.gov/CurrentStorms.json', 5500).then(
      (r) => safeParseJson<{ activeStorms?: Array<Record<string, unknown>> }>(r)
    ),
    fetchWithTimeout(
      'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson',
      7000
    ).then((r) => safeParseJson<{ features?: UsgsFeatureRaw[] }>(r)),
    fetchWithTimeout(
      'https://api.weather.gov/alerts/active?event=Tornado%20Warning,Tornado%20Watch,Tsunami%20Warning,Tsunami%20Advisory,Tsunami%20Watch,Hurricane%20Warning,Tropical%20Storm%20Warning,Severe%20Thunderstorm%20Warning',
      6500
    ).then((r) => safeParseJson<{ features?: NwsAlertFeatureRaw[] }>(r)),
    fetchGlobalStations(),
    fetchSpaceWeather(),
  ]);

  const activeSources: string[] = [];
  const allEvents: GlobalWeatherEvent[] = [];

  if (eonetNonFireRes.status === 'fulfilled' && Array.isArray(eonetNonFireRes.value?.events)) {
    allEvents.push(...parseEonetEvents(eonetNonFireRes.value.events));
    activeSources.push('NASA EONET v3');
  }
  if (eonetFireRes.status === 'fulfilled' && Array.isArray(eonetFireRes.value?.events)) {
    allEvents.push(...parseEonetEvents(eonetFireRes.value.events));
    if (!activeSources.includes('NASA EONET v3')) activeSources.push('NASA EONET v3');
  }

  if (gdacsRes.status === 'fulfilled' && typeof gdacsRes.value === 'string') {
    const gdacsEvents = parseGdacsRssXml(gdacsRes.value);
    allEvents.push(...gdacsEvents);
    if (gdacsEvents.length > 0) activeSources.push('GDACS ONU / UE');
  }

  if (nhcRes.status === 'fulfilled' && Array.isArray(nhcRes.value?.activeStorms)) {
    for (const s of nhcRes.value.activeStorms) {
      const lat = Number(s.latitudeNumeric ?? s.lat);
      const lon = Number(s.longitudeNumeric ?? s.lon);
      if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
      const intensity = Number(s.intensity ?? 0);
      const pressureVal = Number(s.pressure);
      const movementTxt =
        s.movementDir !== undefined && s.movementSpeed !== undefined
          ? `${s.movementDir}° à ${s.movementSpeed} kt`
          : undefined;
      allEvents.push({
        id: `nhc-${String(s.id ?? s.name ?? Math.random())}`,
        title: `${String(s.classification ?? 'Système tropical')} ${String(s.name ?? '')}`.trim(),
        category: 'cyclone',
        severity: intensity >= 64 ? 'red' : 'orange',
        source: 'NOAA NHC',
        latitude: lat,
        longitude: lon,
        date: String(s.lastUpdate ?? new Date().toISOString()),
        magnitude: intensity > 0 ? `${intensity} kt` : undefined,
        description: `Bulletin officiel National Hurricane Center (NOAA) — pression ${s.pressure ?? '—'} hPa, déplacement ${movementTxt ?? '—'}.`,
        link: typeof s.publicAdvisory === 'object' && s.publicAdvisory && 'url' in s.publicAdvisory
          ? String((s.publicAdvisory as Record<string, unknown>).url)
          : 'https://www.nhc.noaa.gov/',
        details: {
          windKts: intensity > 0 ? intensity : undefined,
          pressureHpa: Number.isFinite(pressureVal) && pressureVal > 0 ? pressureVal : undefined,
          movement: movementTxt,
          sourceAgency: 'NOAA National Hurricane Center',
        },
      });
    }
    activeSources.push('NOAA NHC');
  }

  if (usgsRes.status === 'fulfilled' && Array.isArray(usgsRes.value?.features)) {
    const usgsEvents = parseUsgsEarthquakes(usgsRes.value.features);
    // Keep all tsunami-flagged events + top 24 strongest/most recent earthquakes >= M4.8
    const tsunamis = usgsEvents.filter((e) => e.category === 'tsunami');
    const quakes = usgsEvents
      .filter((e) => e.category === 'earthquake')
      .sort((a, b) => {
        const aTs = a.details?.tsunamiFlag ? 1 : 0;
        const bTs = b.details?.tsunamiFlag ? 1 : 0;
        if (aTs !== bTs) return bTs - aTs;
        const aMag = Number(a.magnitude?.match(/[\d.]+/)?.[0] ?? 0);
        const bMag = Number(b.magnitude?.match(/[\d.]+/)?.[0] ?? 0);
        if (Math.abs(bMag - aMag) >= 0.4) return bMag - aMag;
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      })
      .slice(0, 24);
    allEvents.push(...tsunamis, ...quakes);
    if (quakes.length > 0 || tsunamis.length > 0) activeSources.push('USGS Séismes & Tsunamis');
  }

  if (nwsRes.status === 'fulfilled' && Array.isArray(nwsRes.value?.features)) {
    const nwsEvents = parseNwsSevereAlerts(nwsRes.value.features).slice(0, 22);
    allEvents.push(...nwsEvents);
    if (nwsEvents.length > 0) activeSources.push('NOAA NWS Tornades & Alertes');
  }

  const stations: GlobalStationReading[] =
    stationsRes.status === 'fulfilled' ? stationsRes.value.stations : [];
  if (stations.length > 0 && stationsRes.status === 'fulfilled') {
    activeSources.push(stationsRes.value.sourceLabel);
    allEvents.push(...detectSynopticAnomalies(stations));
  }

  const spaceWeather =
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
  if (spaceWeather.available) activeSources.push('NOAA SWPC Spatial');

  // Sort events: tsunami/tornado/cyclone first by severity, then earthquakes/volcanoes/weather
  const sevRank = { red: 0, orange: 1, info: 2 };
  const catRank: Record<GlobalEventCategory, number> = {
    tsunami: 0,
    tornado: 1,
    cyclone: 2,
    earthquake: 3,
    volcano: 4,
    flood: 5,
    storm: 6,
    heatwave: 7,
    coldwave: 8,
    wildfire: 9,
    drought: 10,
    dust: 11,
    ice: 12,
  };
  allEvents.sort((a, b) => {
    const aCritical = a.category === 'tsunami' || a.category === 'tornado' || a.category === 'cyclone' ? 0 : 1;
    const bCritical = b.category === 'tsunami' || b.category === 'tornado' || b.category === 'cyclone' ? 0 : 1;
    if (aCritical !== bCritical) return aCritical - bCritical;
    const sDiff = sevRank[a.severity] - sevRank[b.severity];
    if (sDiff !== 0) return sDiff;
    return catRank[a.category] - catRank[b.category];
  });

  const summary = computeGlobalClimateSummary(stations);

  const payload: GlobalAnalysisResponse = {
    fetchedAt: new Date().toISOString(),
    activeSources,
    globalMeanTempC: summary.globalMeanTempC,
    northernHemisphereMeanC: summary.northernHemisphereMeanC,
    southernHemisphereMeanC: summary.southernHemisphereMeanC,
    regions: summary.regions,
    extremes: summary.extremes,
    events: allEvents,
    stations,
    spaceWeather,
  };

  globalAnalysisCache = { data: payload, expiresAt: Date.now() + GLOBAL_ANALYSIS_TTL_MS };
  return payload;
  })().finally(() => {
    globalAnalysisInFlight = null;
  });

  return globalAnalysisInFlight;
}
