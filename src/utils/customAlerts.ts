import type { CompleteWeatherBundle, GeoLocation, UnitSystem } from '../types/weather';
import { computeAutoAuroraKpForLatitude } from './spaceThresholds';

export type AlertHorizon = 'current' | '24h';

export interface SeasonalNormalBaseline {
  monthLabel: string;
  meanTempC: number;
  meanHighC: number;
  meanLowC: number;
  meanWindKmh: number;
  meanPrecipMm: number;
  localMeanTempC: number | null;
}

export interface CustomAlertThresholds {
  autoMode: true;
  tempMaxEnabled: boolean;
  tempMaxC: number;
  tempMinEnabled: boolean;
  tempMinC: number;
  windMaxEnabled: boolean;
  windMaxKmh: number;
  precipMaxEnabled: boolean;
  precipMaxMm: number;
  spaceKpEnabled?: boolean;
  spaceKpThreshold?: number;
  horizon: AlertHorizon;
  seasonalBaseline?: SeasonalNormalBaseline;
}

export type CustomAlertId = 'temp-max' | 'temp-min' | 'wind-max' | 'precip-max' | 'space-kp';

export interface TriggeredCustomAlert {
  id: CustomAlertId;
  metric: 'temperature' | 'wind' | 'precipitation' | 'space';
  severity: 'warning' | 'critical';
  timing: 'now' | 'upcoming';
  peakTimeIso: string | null;
  measuredValue: number;
  thresholdValue: number;
  title: string;
  summary: string;
}

export interface LiveMetricSnapshot {
  currentTempC: number;
  next24hMaxTempC: number;
  next24hMinTempC: number;
  currentWindKmh: number;
  next24hMaxWindKmh: number;
  currentPrecipMm: number;
  next24hMaxPrecipMm: number;
}

const STORAGE_KEY = 'meteoscope_custom_alerts_v2_auto';

const MONTHS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/**
 * Computes the climatological seasonal normal for a latitude, elevation, and calendar date,
 * blended gently with the current 7-day local regime when available so coastal/continental
 * microclimates remain physically accurate.
 */
export function computeSeasonalNormalBaseline(
  latitudeDeg: number,
  dateMs: number = Date.now(),
  elevationM: number = 0,
  bundle?: CompleteWeatherBundle | null
): SeasonalNormalBaseline {
  const dt = new Date(dateMs);
  const startOfYear = Date.UTC(dt.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.max(1, Math.min(366, Math.floor((dateMs - startOfYear) / 86_400_000) + 1));
  const monthLabel = MONTHS_FR[dt.getUTCMonth()] ?? 'saison';

  const absLat = Math.min(85, Math.abs(latitudeDeg));
  const isNorth = latitudeDeg >= 0;

  // Annual mean temperature by latitude (~27°C at equator, ~12°C at 48°, ~-8°C at 72°)
  const annualMeanLat = 27.5 - 38.0 * Math.pow(Math.sin((absLat * Math.PI) / 180), 1.45);
  // Seasonal half-amplitude grows with latitude (~1.5°C near equator, ~10.5°C at mid-latitudes)
  const seasonalAmp = 1.5 + 14.0 * Math.sin((absLat * Math.PI) / 180) * Math.cos(((absLat - 45) * Math.PI) / 180) * 0.72;
  // Warmest phase around day 202 (July 21) in NH, day 20 (Jan 20) in SH
  const warmPeakDay = isNorth ? 202 : 20;
  const seasonalPhase = Math.cos((2 * Math.PI * (dayOfYear - warmPeakDay)) / 365.25);

  // Standard tropospheric lapse rate (-6.5°C per 1000 m)
  const altitudePenalty = Math.max(0, elevationM) * 0.0065;
  const astroNormalMean = annualMeanLat + seasonalAmp * seasonalPhase - altitudePenalty;

  // Compute local current multi-day mean from forecast if available
  let localMeanTempC: number | null = null;
  let localMeanWindKmh: number | null = null;
  if (bundle) {
    const sampleTemps = [
      bundle.current.temperature,
      ...bundle.hourly.slice(0, 72).map((h) => h.temperature),
    ].filter((v) => Number.isFinite(v));
    if (sampleTemps.length > 0) {
      localMeanTempC = sampleTemps.reduce((acc, v) => acc + v, 0) / sampleTemps.length;
    }
    const sampleWinds = [
      bundle.current.windSpeed10m,
      ...bundle.hourly.slice(0, 72).map((h) => h.windSpeed10m),
    ].filter((v) => Number.isFinite(v));
    if (sampleWinds.length > 0) {
      localMeanWindKmh = sampleWinds.reduce((acc, v) => acc + v, 0) / sampleWinds.length;
    }
  }

  // Blend 70% climatological seasonal normal + 30% local synoptic baseline
  const meanTempC = Number(
    (localMeanTempC !== null ? astroNormalMean * 0.7 + localMeanTempC * 0.3 : astroNormalMean).toFixed(1)
  );
  // Typical diurnal swing (~4.5°C in winter/tropics to ~6.5°C in mid-latitude summer)
  const diurnalHalf = 4.2 + Math.max(0, seasonalPhase) * 1.8;
  const meanHighC = Number((meanTempC + diurnalHalf).toFixed(1));
  const meanLowC = Number((meanTempC - diurnalHalf).toFixed(1));

  // Typical wind baseline: 18-32 km/h depending on latitude & local synoptic mean
  const latWindBase = 16 + 14 * Math.sin(((absLat * 1.35) * Math.PI) / 180);
  const meanWindKmh = Math.round(
    localMeanWindKmh !== null ? latWindBase * 0.65 + localMeanWindKmh * 0.35 : latWindBase
  );

  // Typical hourly rain baseline (mm/h) for convective/frontal precipitation by latitude
  const meanPrecipMm = Number((absLat < 25 ? 2.4 : absLat < 55 ? 1.5 : 1.1).toFixed(1));

  return {
    monthLabel,
    meanTempC,
    meanHighC,
    meanLowC,
    meanWindKmh,
    meanPrecipMm,
    localMeanTempC: localMeanTempC !== null ? Number(localMeanTempC.toFixed(1)) : null,
  };
}

export function getDefaultAlertThresholds(
  latitudeDeg: number = 48.85,
  dateMs: number = Date.now()
): CustomAlertThresholds {
  const baseline = computeSeasonalNormalBaseline(latitudeDeg, dateMs);
  const autoKp = computeAutoAuroraKpForLatitude(latitudeDeg);
  return {
    autoMode: true,
    tempMaxEnabled: true,
    tempMaxC: Math.round(Math.max(12, Math.min(44, baseline.meanHighC + 6))),
    tempMinEnabled: true,
    tempMinC: Math.round(Math.max(-28, Math.min(18, baseline.meanLowC - 6))),
    windMaxEnabled: true,
    windMaxKmh: Math.round(Math.max(45, Math.min(85, baseline.meanWindKmh * 2.2)) / 5) * 5,
    precipMaxEnabled: true,
    precipMaxMm: Number(Math.max(2.0, Math.min(8.0, baseline.meanPrecipMm * 2.2)).toFixed(1)),
    spaceKpEnabled: true,
    spaceKpThreshold: autoKp,
    horizon: '24h',
    seasonalBaseline: baseline,
  };
}

/**
 * Automatically calibrates non-adjustable alert thresholds strictly from the seasonal
 * climatological average at the current date, elevation, local synoptic baseline, and latitude.
 */
export function computeAutomaticWeatherThresholds(
  bundle: CompleteWeatherBundle | null,
  location: Pick<GeoLocation, 'latitude'> & { elevation?: number } | null,
  existingPrefs?: Partial<
    Pick<
      CustomAlertThresholds,
      'tempMaxEnabled' | 'tempMinEnabled' | 'windMaxEnabled' | 'precipMaxEnabled' | 'spaceKpEnabled' | 'horizon'
    >
  >,
  dateMs: number = Date.now()
): CustomAlertThresholds {
  const lat = location?.latitude ?? bundle?.location.latitude ?? 48.85;
  const elev = location?.elevation ?? bundle?.location.elevation ?? 0;
  const refMs = bundle?.current.time ? Date.parse(bundle.current.time) || dateMs : dateMs;

  const baseline = computeSeasonalNormalBaseline(lat, refMs, elev, bundle);
  const autoKp = computeAutoAuroraKpForLatitude(lat);

  // Automatic anomaly thresholds relative to seasonal average at this exact moment:
  // Hot anomaly: +6°C above seasonal mean daily high
  const tempMaxC = Math.round(Math.max(12, Math.min(44, baseline.meanHighC + 6)));
  // Cold anomaly: -6°C below seasonal mean daily low (or 0°C frost vigilance if near freezing)
  const rawMin = baseline.meanLowC - 6;
  const tempMinC = Math.round(
    Math.max(-28, Math.min(18, baseline.meanLowC <= 5 && baseline.meanLowC >= -2 ? Math.min(0, rawMin) : rawMin))
  );
  // Wind gust anomaly: ~2.2x local seasonal wind baseline (min 45 km/h, max 85 km/h)
  const windMaxKmh = Math.round(Math.max(45, Math.min(85, baseline.meanWindKmh * 2.2)) / 5) * 5;
  // Precipitation intensity anomaly: ~2.2x seasonal hourly rain reference
  const precipMaxMm = Number(Math.max(2.0, Math.min(8.0, baseline.meanPrecipMm * 2.2)).toFixed(1));

  return {
    autoMode: true,
    tempMaxEnabled: existingPrefs?.tempMaxEnabled ?? true,
    tempMaxC,
    tempMinEnabled: existingPrefs?.tempMinEnabled ?? true,
    tempMinC,
    windMaxEnabled: existingPrefs?.windMaxEnabled ?? true,
    windMaxKmh,
    precipMaxEnabled: existingPrefs?.precipMaxEnabled ?? true,
    precipMaxMm,
    spaceKpEnabled: existingPrefs?.spaceKpEnabled ?? true,
    spaceKpThreshold: autoKp,
    horizon: existingPrefs?.horizon === 'current' ? 'current' : '24h',
    seasonalBaseline: baseline,
  };
}

export function getLocationAlertStorageKey(loc: Pick<GeoLocation, 'latitude' | 'longitude'>): string {
  return `${loc.latitude.toFixed(3)},${loc.longitude.toFixed(3)}`;
}

type StoredAlertPrefs = Pick<
  CustomAlertThresholds,
  'tempMaxEnabled' | 'tempMinEnabled' | 'windMaxEnabled' | 'precipMaxEnabled' | 'spaceKpEnabled' | 'horizon'
>;

function readAllStoredPrefs(): Record<string, StoredAlertPrefs> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<StoredAlertPrefs>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, StoredAlertPrefs> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object') {
        out[k] = {
          tempMaxEnabled: typeof v.tempMaxEnabled === 'boolean' ? v.tempMaxEnabled : true,
          tempMinEnabled: typeof v.tempMinEnabled === 'boolean' ? v.tempMinEnabled : true,
          windMaxEnabled: typeof v.windMaxEnabled === 'boolean' ? v.windMaxEnabled : true,
          precipMaxEnabled: typeof v.precipMaxEnabled === 'boolean' ? v.precipMaxEnabled : true,
          spaceKpEnabled: typeof v.spaceKpEnabled === 'boolean' ? v.spaceKpEnabled : true,
          horizon: v.horizon === 'current' ? 'current' : '24h',
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadThresholdsForLocation(
  loc: (Pick<GeoLocation, 'latitude' | 'longitude'> & { elevation?: number }) | null
): CustomAlertThresholds {
  if (!loc) return getDefaultAlertThresholds();
  const all = readAllStoredPrefs();
  const savedPrefs = all[getLocationAlertStorageKey(loc)];
  return computeAutomaticWeatherThresholds(null, loc, savedPrefs);
}

export function saveThresholdsForLocation(
  loc: Pick<GeoLocation, 'latitude' | 'longitude'>,
  thresholds: CustomAlertThresholds
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const all = readAllStoredPrefs();
    all[getLocationAlertStorageKey(loc)] = {
      tempMaxEnabled: thresholds.tempMaxEnabled,
      tempMinEnabled: thresholds.tempMinEnabled,
      windMaxEnabled: thresholds.windMaxEnabled,
      precipMaxEnabled: thresholds.precipMaxEnabled,
      spaceKpEnabled: thresholds.spaceKpEnabled ?? true,
      horizon: thresholds.horizon,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore quota errors
  }
}

function formatTempVal(c: number, unit: UnitSystem): string {
  const val = unit === 'imperial' ? (c * 9) / 5 + 32 : c;
  return `${Math.round(val * 10) / 10}°${unit === 'imperial' ? 'F' : 'C'}`;
}

function formatWindVal(kmh: number, unit: UnitSystem): string {
  const val = unit === 'imperial' ? kmh * 0.621371 : kmh;
  return `${Math.round(val)} ${unit === 'imperial' ? 'mph' : 'km/h'}`;
}

function formatPrecipVal(mm: number, unit: UnitSystem): string {
  if (unit === 'imperial') {
    const inches = mm / 25.4;
    return `${inches.toFixed(2)} in/h`;
  }
  return `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm/h`;
}

function formatHourFr(iso: string | null): string {
  if (!iso) return 'dans les 24 h';
  const match = iso.match(/T(\d{2}):(\d{2})/);
  if (match) {
    return `vers ${match[1]}h${match[2]}`;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'dans les 24 h';
  return `vers ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

function getNext24Hours(bundle: CompleteWeatherBundle) {
  const nowTime = bundle.current.time;
  const idx = bundle.hourly.findIndex((h) => h.time >= nowTime);
  const start = idx >= 0 ? idx : 0;
  return bundle.hourly.slice(start, start + 24);
}

export function getLiveMetricSnapshot(bundle: CompleteWeatherBundle): LiveMetricSnapshot {
  const next24 = getNext24Hours(bundle);
  const currentTempC = bundle.current.temperature;
  const currentWindKmh = Math.max(bundle.current.windSpeed10m, bundle.current.windGusts10m);
  const currentPrecipMm = bundle.current.precipitation;

  let next24hMaxTempC = currentTempC;
  let next24hMinTempC = currentTempC;
  let next24hMaxWindKmh = currentWindKmh;
  let next24hMaxPrecipMm = currentPrecipMm;

  for (const h of next24) {
    if (h.temperature > next24hMaxTempC) next24hMaxTempC = h.temperature;
    if (h.temperature < next24hMinTempC) next24hMinTempC = h.temperature;
    const hWind = Math.max(h.windSpeed10m, h.windGusts10m);
    if (hWind > next24hMaxWindKmh) next24hMaxWindKmh = hWind;
    if (h.precipitation > next24hMaxPrecipMm) next24hMaxPrecipMm = h.precipitation;
  }

  return {
    currentTempC,
    next24hMaxTempC,
    next24hMinTempC,
    currentWindKmh,
    next24hMaxWindKmh,
    currentPrecipMm,
    next24hMaxPrecipMm,
  };
}

/**
 * Evaluates user-defined custom alert thresholds against the active location's live weather bundle.
 * Checks current conditions first, and when horizon === '24h', also scans the upcoming 24 hours.
 */
export function evaluateCustomAlerts(
  bundle: CompleteWeatherBundle,
  thresholds: CustomAlertThresholds,
  unit: UnitSystem = 'metric'
): TriggeredCustomAlert[] {
  const alerts: TriggeredCustomAlert[] = [];
  const next24 = thresholds.horizon === '24h' ? getNext24Hours(bundle) : [];

  // 1. Maximum temperature threshold
  if (thresholds.tempMaxEnabled) {
    const cur = bundle.current.temperature;
    if (cur >= thresholds.tempMaxC) {
      const margin = cur - thresholds.tempMaxC;
      alerts.push({
        id: 'temp-max',
        metric: 'temperature',
        severity: margin >= 4 ? 'critical' : 'warning',
        timing: 'now',
        peakTimeIso: bundle.current.time,
        measuredValue: cur,
        thresholdValue: thresholds.tempMaxC,
        title: 'Seuil de température max dépassé',
        summary: `${formatTempVal(cur, unit)} relevés maintenant (seuil : ${formatTempVal(thresholds.tempMaxC, unit)})`,
      });
    } else if (next24.length > 0) {
      let bestVal = -Infinity;
      let bestIso: string | null = null;
      for (const h of next24) {
        if (h.temperature >= thresholds.tempMaxC && h.temperature > bestVal) {
          bestVal = h.temperature;
          bestIso = h.time;
        }
      }
      if (bestIso !== null) {
        alerts.push({
          id: 'temp-max',
          metric: 'temperature',
          severity: bestVal - thresholds.tempMaxC >= 5 ? 'critical' : 'warning',
          timing: 'upcoming',
          peakTimeIso: bestIso,
          measuredValue: bestVal,
          thresholdValue: thresholds.tempMaxC,
          title: 'Pic de température prévu',
          summary: `${formatTempVal(bestVal, unit)} prévus ${formatHourFr(bestIso)} (seuil : ${formatTempVal(thresholds.tempMaxC, unit)})`,
        });
      }
    }
  }

  // 2. Minimum temperature / frost threshold
  if (thresholds.tempMinEnabled) {
    const cur = bundle.current.temperature;
    if (cur <= thresholds.tempMinC) {
      const margin = thresholds.tempMinC - cur;
      alerts.push({
        id: 'temp-min',
        metric: 'temperature',
        severity: margin >= 4 ? 'critical' : 'warning',
        timing: 'now',
        peakTimeIso: bundle.current.time,
        measuredValue: cur,
        thresholdValue: thresholds.tempMinC,
        title: 'Seuil de température min atteint',
        summary: `${formatTempVal(cur, unit)} relevés maintenant (seuil : ${formatTempVal(thresholds.tempMinC, unit)})`,
      });
    } else if (next24.length > 0) {
      let bestVal = Infinity;
      let bestIso: string | null = null;
      for (const h of next24) {
        if (h.temperature <= thresholds.tempMinC && h.temperature < bestVal) {
          bestVal = h.temperature;
          bestIso = h.time;
        }
      }
      if (bestIso !== null) {
        alerts.push({
          id: 'temp-min',
          metric: 'temperature',
          severity: thresholds.tempMinC - bestVal >= 5 ? 'critical' : 'warning',
          timing: 'upcoming',
          peakTimeIso: bestIso,
          measuredValue: bestVal,
          thresholdValue: thresholds.tempMinC,
          title: 'Refroidissement sous votre seuil',
          summary: `${formatTempVal(bestVal, unit)} prévus ${formatHourFr(bestIso)} (seuil : ${formatTempVal(thresholds.tempMinC, unit)})`,
        });
      }
    }
  }

  // 3. Wind / Gusts threshold
  if (thresholds.windMaxEnabled) {
    const curWind = Math.max(bundle.current.windSpeed10m, bundle.current.windGusts10m);
    if (curWind >= thresholds.windMaxKmh) {
      alerts.push({
        id: 'wind-max',
        metric: 'wind',
        severity: curWind >= thresholds.windMaxKmh * 1.3 ? 'critical' : 'warning',
        timing: 'now',
        peakTimeIso: bundle.current.time,
        measuredValue: curWind,
        thresholdValue: thresholds.windMaxKmh,
        title: 'Seuil de vent / rafales dépassé',
        summary: `${formatWindVal(curWind, unit)} en rafales maintenant (seuil : ${formatWindVal(thresholds.windMaxKmh, unit)})`,
      });
    } else if (next24.length > 0) {
      let bestVal = -Infinity;
      let bestIso: string | null = null;
      for (const h of next24) {
        const w = Math.max(h.windSpeed10m, h.windGusts10m);
        if (w >= thresholds.windMaxKmh && w > bestVal) {
          bestVal = w;
          bestIso = h.time;
        }
      }
      if (bestIso !== null) {
        alerts.push({
          id: 'wind-max',
          metric: 'wind',
          severity: bestVal >= thresholds.windMaxKmh * 1.35 ? 'critical' : 'warning',
          timing: 'upcoming',
          peakTimeIso: bestIso,
          measuredValue: bestVal,
          thresholdValue: thresholds.windMaxKmh,
          title: 'Rafales fortes prévues',
          summary: `${formatWindVal(bestVal, unit)} prévus ${formatHourFr(bestIso)} (seuil : ${formatWindVal(thresholds.windMaxKmh, unit)})`,
        });
      }
    }
  }

  // 4. Precipitation intensity threshold
  if (thresholds.precipMaxEnabled) {
    const curPrecip = bundle.current.precipitation;
    if (curPrecip >= thresholds.precipMaxMm && thresholds.precipMaxMm > 0) {
      alerts.push({
        id: 'precip-max',
        metric: 'precipitation',
        severity: curPrecip >= thresholds.precipMaxMm * 2 ? 'critical' : 'warning',
        timing: 'now',
        peakTimeIso: bundle.current.time,
        measuredValue: curPrecip,
        thresholdValue: thresholds.precipMaxMm,
        title: 'Seuil de précipitations dépassé',
        summary: `${formatPrecipVal(curPrecip, unit)} mesurés maintenant (seuil : ${formatPrecipVal(thresholds.precipMaxMm, unit)})`,
      });
    } else if (next24.length > 0 && thresholds.precipMaxMm > 0) {
      let bestVal = -Infinity;
      let bestIso: string | null = null;
      for (const h of next24) {
        if (h.precipitation >= thresholds.precipMaxMm && h.precipitation > bestVal) {
          bestVal = h.precipitation;
          bestIso = h.time;
        }
      }
      if (bestIso !== null) {
        alerts.push({
          id: 'precip-max',
          metric: 'precipitation',
          severity: bestVal >= thresholds.precipMaxMm * 2 ? 'critical' : 'warning',
          timing: 'upcoming',
          peakTimeIso: bestIso,
          measuredValue: bestVal,
          thresholdValue: thresholds.precipMaxMm,
          title: 'Épisode pluvieux prévu',
          summary: `${formatPrecipVal(bestVal, unit)} prévus ${formatHourFr(bestIso)} (seuil : ${formatPrecipVal(thresholds.precipMaxMm, unit)})`,
        });
      }
    }
  }

  // 5. Space Weather Geomagnetic Kp threshold (auto-calibrated or manual)
  if (thresholds.spaceKpEnabled && bundle.spaceWeather?.available) {
    const kpLimit = thresholds.spaceKpThreshold ?? 5.0;
    const curKp = bundle.spaceWeather.kpIndex;
    if (curKp !== null && curKp >= kpLimit) {
      alerts.push({
        id: 'space-kp',
        metric: 'space',
        severity: curKp >= Math.max(6, kpLimit + 1) ? 'critical' : 'warning',
        timing: 'now',
        peakTimeIso: bundle.spaceWeather.observedAt,
        measuredValue: curKp,
        thresholdValue: kpLimit,
        title: 'Seuil météo spatiale (Kp) atteint',
        summary: `Kp ${curKp.toFixed(1)} (${bundle.spaceWeather.geomagneticScale}) observé maintenant (seuil : Kp ${kpLimit.toFixed(1)})`,
      });
    } else if (thresholds.horizon === '24h' && bundle.spaceWeather.kpForecast?.length) {
      let bestKp = -Infinity;
      let bestIso: string | null = null;
      for (const pt of bundle.spaceWeather.kpForecast.slice(0, 8)) {
        if (pt.kp >= kpLimit && pt.kp > bestKp) {
          bestKp = pt.kp;
          bestIso = pt.time;
        }
      }
      if (bestIso !== null) {
        alerts.push({
          id: 'space-kp',
          metric: 'space',
          severity: bestKp >= Math.max(6, kpLimit + 1) ? 'critical' : 'warning',
          timing: 'upcoming',
          peakTimeIso: bestIso,
          measuredValue: bestKp,
          thresholdValue: kpLimit,
          title: 'Activité géomagnétique prévue (Kp)',
          summary: `Pic Kp ${bestKp.toFixed(1)} prévu prochainement (seuil : Kp ${kpLimit.toFixed(1)})`,
        });
      }
    }
  }

  // Sort: current exceedances first, then critical before warning
  alerts.sort((a, b) => {
    if (a.timing !== b.timing) return a.timing === 'now' ? -1 : 1;
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return 0;
  });

  return alerts;
}
