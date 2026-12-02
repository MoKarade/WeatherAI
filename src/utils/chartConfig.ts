import type { CompleteWeatherBundle, UnitSystem } from '../types/weather';
import { convertPrecip, convertPressure, convertTemp, convertWind, formatTimeFr } from './weatherMath';

export type ChartAxis = 'left' | 'right';
export type ChartSeriesKind = 'line' | 'area' | 'bar';
export type ChartTimeframe = '3h' | '24h' | '48h' | '7d' | '16d';

export type ChartUnitGroup =
  | 'temp'
  | 'precip'
  | 'snow'
  | 'wind'
  | 'percent'
  | 'pressure'
  | 'energy'
  | 'altitude'
  | 'radiation'
  | 'uv'
  | 'aqi'
  | 'ugm3'
  | 'pollen'
  | 'soilMoisture';

export interface ChartVariableDef {
  id: string;
  label: string;
  category:
    | 'Température'
    | 'Précipitations'
    | 'Vent & Altitude'
    | 'Atmosphère'
    | 'Solaire & UV'
    | 'Air & Pollens'
    | 'Sol'
    | 'Modèles & Ensemble';
  color: string;
  defaultAxis: ChartAxis;
  unitGroup: ChartUnitGroup;
  defaultKind: ChartSeriesKind;
  unit: (u: UnitSystem) => string;
  availableInDaily: boolean;
  availableIn15Min?: boolean;
}

export const CHART_VARIABLES: ChartVariableDef[] = [
  { id: 'temperature', label: 'Température', category: 'Température', color: '#0284C7', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'area', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: true, availableIn15Min: true },
  { id: 'apparentTemperature', label: 'Ressenti', category: 'Température', color: '#0EA5E9', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: true, availableIn15Min: true },
  { id: 'dewPoint', label: 'Point de rosée', category: 'Température', color: '#14B8A6', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'temp850hPa', label: 'Temp. 850 hPa (~1500m)', category: 'Température', color: '#6366F1', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'temp500hPa', label: 'Temp. 500 hPa (~5500m)', category: 'Température', color: '#312E81', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'precipitation', label: 'Précipitations', category: 'Précipitations', color: '#2563EB', defaultAxis: 'right', unitGroup: 'precip', defaultKind: 'bar', unit: (u) => (u === 'imperial' ? 'in' : 'mm'), availableInDaily: true, availableIn15Min: true },
  { id: 'precipitationProbability', label: 'Prob. pluie', category: 'Précipitations', color: '#6366F1', defaultAxis: 'right', unitGroup: 'percent', defaultKind: 'line', unit: () => '%', availableInDaily: true },
  { id: 'snowfall', label: 'Neige', category: 'Précipitations', color: '#94A3B8', defaultAxis: 'right', unitGroup: 'snow', defaultKind: 'bar', unit: () => 'cm', availableInDaily: true, availableIn15Min: true },
  { id: 'windSpeed10m', label: 'Vent 10 m', category: 'Vent & Altitude', color: '#0D9488', defaultAxis: 'left', unitGroup: 'wind', defaultKind: 'line', unit: (u) => (u === 'imperial' ? 'mph' : 'km/h'), availableInDaily: true, availableIn15Min: true },
  { id: 'windGusts10m', label: 'Rafales 10 m', category: 'Vent & Altitude', color: '#DC2626', defaultAxis: 'left', unitGroup: 'wind', defaultKind: 'line', unit: (u) => (u === 'imperial' ? 'mph' : 'km/h'), availableInDaily: true, availableIn15Min: true },
  { id: 'windSpeed80m', label: 'Vent 80 m', category: 'Vent & Altitude', color: '#0F766E', defaultAxis: 'left', unitGroup: 'wind', defaultKind: 'line', unit: (u) => (u === 'imperial' ? 'mph' : 'km/h'), availableInDaily: false },
  { id: 'windSpeed180m', label: 'Vent 180 m', category: 'Vent & Altitude', color: '#1E3A8A', defaultAxis: 'left', unitGroup: 'wind', defaultKind: 'line', unit: (u) => (u === 'imperial' ? 'mph' : 'km/h'), availableInDaily: false },
  { id: 'wind200hPa', label: 'Jet Stream 200 hPa', category: 'Vent & Altitude', color: '#7C3AED', defaultAxis: 'right', unitGroup: 'wind', defaultKind: 'line', unit: (u) => (u === 'imperial' ? 'mph' : 'km/h'), availableInDaily: false },
  { id: 'relativeHumidity', label: 'Humidité', category: 'Atmosphère', color: '#0891B2', defaultAxis: 'right', unitGroup: 'percent', defaultKind: 'line', unit: () => '%', availableInDaily: false },
  { id: 'pressureMsl', label: 'Pression MSL', category: 'Atmosphère', color: '#475569', defaultAxis: 'right', unitGroup: 'pressure', defaultKind: 'line', unit: (u) => (u === 'imperial' ? 'inHg' : 'hPa'), availableInDaily: false },
  { id: 'cloudCover', label: 'Nébulosité', category: 'Atmosphère', color: '#64748B', defaultAxis: 'right', unitGroup: 'percent', defaultKind: 'area', unit: () => '%', availableInDaily: false },
  { id: 'cape', label: 'CAPE (Orages)', category: 'Atmosphère', color: '#EA580C', defaultAxis: 'left', unitGroup: 'energy', defaultKind: 'bar', unit: () => 'J/kg', availableInDaily: false },
  { id: 'freezingLevelHeight', label: 'Isotherme 0°C', category: 'Atmosphère', color: '#0284C7', defaultAxis: 'right', unitGroup: 'altitude', defaultKind: 'line', unit: () => 'm', availableInDaily: false },
  { id: 'shortwaveRadiation', label: 'Rayonnement solaire', category: 'Solaire & UV', color: '#D97706', defaultAxis: 'left', unitGroup: 'radiation', defaultKind: 'area', unit: () => 'W/m²', availableInDaily: true, availableIn15Min: true },
  { id: 'uvIndex', label: 'Indice UV', category: 'Solaire & UV', color: '#DC2626', defaultAxis: 'right', unitGroup: 'uv', defaultKind: 'line', unit: () => 'UV', availableInDaily: true },
  { id: 'europeanAqi', label: 'Indice Air EAQI', category: 'Air & Pollens', color: '#16A34A', defaultAxis: 'left', unitGroup: 'aqi', defaultKind: 'line', unit: () => 'EAQI', availableInDaily: false },
  { id: 'pm25', label: 'PM2.5', category: 'Air & Pollens', color: '#D97706', defaultAxis: 'right', unitGroup: 'ugm3', defaultKind: 'bar', unit: () => 'µg/m³', availableInDaily: false },
  { id: 'ozone', label: 'Ozone O₃', category: 'Air & Pollens', color: '#7C3AED', defaultAxis: 'right', unitGroup: 'ugm3', defaultKind: 'line', unit: () => 'µg/m³', availableInDaily: false },
  { id: 'grassPollen', label: 'Pollens graminées', category: 'Air & Pollens', color: '#65A30D', defaultAxis: 'right', unitGroup: 'pollen', defaultKind: 'bar', unit: () => 'gr/m³', availableInDaily: false },
  { id: 'soilTemp0cm', label: 'Temp. sol 0 cm', category: 'Sol', color: '#92400E', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'soilMoisture0to1cm', label: 'Humidité sol', category: 'Sol', color: '#0369A1', defaultAxis: 'right', unitGroup: 'soilMoisture', defaultKind: 'area', unit: () => 'm³/m³', availableInDaily: false },
  { id: 'ecmwfTemp', label: 'ECMWF IFS', category: 'Modèles & Ensemble', color: '#0284C7', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'gfsTemp', label: 'NOAA GFS', category: 'Modèles & Ensemble', color: '#D97706', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'iconTemp', label: 'DWD ICON', category: 'Modèles & Ensemble', color: '#16A34A', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'meteofranceTemp', label: 'Météo-France', category: 'Modèles & Ensemble', color: '#DC2626', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'gemTemp', label: 'GEM Canada', category: 'Modèles & Ensemble', color: '#7C3AED', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'ukmoTemp', label: 'UK Met Office', category: 'Modèles & Ensemble', color: '#0D9488', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'metNorwayTemp', label: 'MET Norway', category: 'Modèles & Ensemble', color: '#0F172A', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'ensTempP10', label: 'Ensemble P10 (bas)', category: 'Modèles & Ensemble', color: '#38BDF8', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'ensTempP50', label: 'Ensemble P50 (médiane)', category: 'Modèles & Ensemble', color: '#0284C7', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'area', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
  { id: 'ensTempP90', label: 'Ensemble P90 (haut)', category: 'Modèles & Ensemble', color: '#EA580C', defaultAxis: 'left', unitGroup: 'temp', defaultKind: 'line', unit: (u) => (u === 'imperial' ? '°F' : '°C'), availableInDaily: false },
];

export interface ChartPreset {
  id: string;
  label: string;
  timeframe: ChartTimeframe;
  variables: string[];
}

export const CHART_PRESETS: ChartPreset[] = [
  { id: 'temp-rain', label: 'Température & Pluie', timeframe: '48h', variables: ['temperature', 'apparentTemperature', 'precipitation'] },
  { id: 'combo-all', label: 'Complet (Temp, Pluie, Vent, Pression)', timeframe: '48h', variables: ['temperature', 'precipitation', 'windGusts10m', 'pressureMsl'] },
  { id: 'nowcast15', label: 'Précision 15 min (3 h)', timeframe: '3h', variables: ['temperature', 'precipitation', 'windGusts10m'] },
  { id: 'models', label: 'Comparaison 6 Modèles + MET.no', timeframe: '7d', variables: ['ecmwfTemp', 'gfsTemp', 'iconTemp', 'meteofranceTemp', 'ukmoTemp', 'metNorwayTemp'] },
  { id: 'ensemble', label: 'Incertitude Ensemble P10–P90', timeframe: '7d', variables: ['ensTempP10', 'ensTempP50', 'ensTempP90'] },
  { id: 'wind', label: 'Vent & Jet Stream', timeframe: '48h', variables: ['windSpeed10m', 'windGusts10m', 'windSpeed80m', 'wind200hPa'] },
  { id: 'altitude', label: 'Altitude (850 / 500 hPa)', timeframe: '7d', variables: ['temperature', 'temp850hPa', 'temp500hPa', 'freezingLevelHeight'] },
  { id: 'air', label: 'Air & Pollens', timeframe: '48h', variables: ['europeanAqi', 'pm25', 'ozone'] },
  { id: 'solar', label: 'Solaire & UV', timeframe: '48h', variables: ['shortwaveRadiation', 'uvIndex'] },
  { id: 'storms', label: 'Atmosphère & Orages', timeframe: '48h', variables: ['cape', 'pressureMsl', 'cloudCover'] },
];

export type ChartDataRow = Record<string, string | number | boolean | null>;

export interface PlannedAxisSpec {
  id: string;
  unitGroup: ChartUnitGroup;
  orientation: ChartAxis;
  unitLabel: string;
  color: string;
  domain: [number, number];
  variableIds: string[];
  width: number;
}

export interface ChartAxisPlan {
  axes: PlannedAxisSpec[];
  axisByVarId: Record<string, string>;
}

const ZERO_FLOOR_GROUPS = new Set<ChartUnitGroup>([
  'precip',
  'snow',
  'wind',
  'energy',
  'radiation',
  'uv',
  'aqi',
  'ugm3',
  'pollen',
  'soilMoisture',
  'altitude',
]);

function niceStep(range: number): number {
  if (range <= 0 || !Number.isFinite(range)) return 1;
  const rough = range / 4.5;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow;
  if (frac <= 1) return pow;
  if (frac <= 2) return 2 * pow;
  if (frac <= 2.5) return 2.5 * pow;
  if (frac <= 5) return 5 * pow;
  return 10 * pow;
}

/**
 * Computes a meteorologically sensible, auto-fitted [min, max] Y-axis domain
 * tailored to the physical unit group and actual plotted values.
 */
export function computeNiceAxisDomain(
  unitGroup: ChartUnitGroup,
  values: number[],
  unit: UnitSystem
): [number, number] {
  if (unitGroup === 'percent') {
    return [0, 100];
  }

  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    if (unitGroup === 'pressure') return unit === 'imperial' ? [29.2, 30.6] : [990, 1035];
    if (unitGroup === 'temp') return unit === 'imperial' ? [20, 80] : [-5, 25];
    if (unitGroup === 'uv') return [0, 10];
    return [0, 10];
  }

  const minVal = Math.min(...valid);
  const maxVal = Math.max(...valid);

  if (unitGroup === 'pressure') {
    if (unit === 'imperial') {
      const lo = Math.floor((minVal - 0.15) * 10) / 10;
      const hi = Math.ceil((maxVal + 0.15) * 10) / 10;
      return [Number(lo.toFixed(2)), Number(Math.max(lo + 0.4, hi).toFixed(2))];
    }
    const pad = Math.max(3, (maxVal - minVal) * 0.2);
    const lo = Math.floor((minVal - pad) / 2) * 2;
    const hi = Math.ceil((maxVal + pad) / 2) * 2;
    return [lo, Math.max(lo + 8, hi)];
  }

  if (unitGroup === 'temp') {
    const spread = Math.max(4, maxVal - minVal);
    const step = niceStep(spread);
    const pad = Math.max(1.5, spread * 0.14);
    const lo = Math.floor((minVal - pad) / step) * step;
    const hi = Math.ceil((maxVal + pad) / step) * step;
    return [Number(lo.toFixed(1)), Number(Math.max(lo + step, hi).toFixed(1))];
  }

  if (unitGroup === 'soilMoisture') {
    const hi = Math.max(0.5, Math.ceil(maxVal * 10) / 10);
    return [0, Number(hi.toFixed(2))];
  }

  if (ZERO_FLOOR_GROUPS.has(unitGroup)) {
    const defaultCeiling =
      unitGroup === 'precip'
        ? unit === 'imperial'
          ? 0.4
          : 5
        : unitGroup === 'snow'
          ? 5
          : unitGroup === 'uv'
            ? 8
            : unitGroup === 'wind'
              ? 30
              : unitGroup === 'energy'
                ? 400
                : unitGroup === 'radiation'
                  ? 400
                  : unitGroup === 'altitude'
                    ? 2000
                    : 50;

    if (maxVal <= 0) {
      return [0, defaultCeiling];
    }

    const paddedMax = maxVal * 1.18;
    const step = niceStep(paddedMax);
    const hi = Math.ceil(paddedMax / step) * step;
    return [0, Number(hi.toFixed(2))];
  }

  const spread = Math.max(1, maxVal - minVal);
  const step = niceStep(spread);
  return [Math.floor(minVal / step) * step, Math.ceil(maxVal / step) * step];
}

/**
 * Dynamically groups any combination of up to 7 selected variables by physical unit
 * so every distinct physical quantity gets its own perfectly scaled Y-axis (never squashed!).
 * Also splits wind into two axes when combining surface wind (< 100 km/h) with Jet Stream 200 hPa (> 120 km/h).
 */
export function planChartAxes(
  effectiveVars: ChartVariableDef[],
  data: ChartDataRow[],
  unit: UnitSystem
): ChartAxisPlan {
  const groups = new Map<string, { unitGroup: ChartUnitGroup; vars: ChartVariableDef[] }>();

  for (const v of effectiveVars) {
    // Give Jet Stream 200 hPa its own scale if paired with surface winds so 10m wind isn't squashed by 220 km/h jet stream
    const hasSurfaceWind = effectiveVars.some(
      (other) => other.unitGroup === 'wind' && other.id !== 'wind200hPa'
    );
    const groupKey =
      v.id === 'wind200hPa' && hasSurfaceWind ? 'wind_jet' : v.unitGroup;

    const existing = groups.get(groupKey);
    if (existing) {
      existing.vars.push(v);
    } else {
      groups.set(groupKey, { unitGroup: v.unitGroup, vars: [v] });
    }
  }

  const groupEntries = Array.from(groups.entries());
  const axes: PlannedAxisSpec[] = [];
  const axisByVarId: Record<string, string> = {};

  groupEntries.forEach(([groupKey, group], index) => {
    // Alternate left / right nicely: 0 -> left, 1 -> right, 2 -> left, 3 -> right...
    const orientation: ChartAxis = index % 2 === 0 ? 'left' : 'right';
    const primary = group.vars[0];
    const values: number[] = [];

    for (const row of data) {
      for (const v of group.vars) {
        const raw = row[v.id];
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          values.push(raw);
        }
      }
    }

    const domain = computeNiceAxisDomain(group.unitGroup, values, unit);
    const unitLabel = primary.unit(unit);
    const axisId = `axis-${groupKey}`;
    const width =
      group.unitGroup === 'pressure' || group.unitGroup === 'altitude' || group.unitGroup === 'energy'
        ? 62
        : 54;

    axes.push({
      id: axisId,
      unitGroup: group.unitGroup,
      orientation,
      unitLabel,
      color: primary.color,
      domain,
      variableIds: group.vars.map((v) => v.id),
      width,
    });

    for (const v of group.vars) {
      axisByVarId[v.id] = axisId;
    }
  });

  return { axes, axisByVarId };
}

/**
 * Produces a normalized [0..100] copy of the dataset so 3-7 heterogeneous variables
 * can optionally be compared on a single correlation scale while keeping exact real values in tooltips.
 */
export function buildNormalizedDataset(
  data: ChartDataRow[],
  effectiveVars: ChartVariableDef[]
): ChartDataRow[] {
  const ranges = new Map<string, { min: number; max: number }>();

  for (const v of effectiveVars) {
    const vals = data
      .map((r) => r[v.id])
      .filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    if (vals.length === 0) {
      ranges.set(v.id, { min: 0, max: 1 });
    } else {
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      ranges.set(v.id, { min, max: max === min ? min + 1 : max });
    }
  }

  return data.map((row) => {
    const next: ChartDataRow = { ...row };
    for (const v of effectiveVars) {
      const raw = row[v.id];
      const rng = ranges.get(v.id)!;
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        next[`__raw_${v.id}`] = raw;
        next[v.id] = Number((((raw - rng.min) / (rng.max - rng.min)) * 100).toFixed(1));
      } else {
        next[`__raw_${v.id}`] = null;
        next[v.id] = null;
      }
    }
    return next;
  });
}

function formatDayShortFr(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const str = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatFullTooltipTimeFr(iso: string, isDaily: boolean): string {
  const datePart = iso.slice(0, 10);
  const dt = new Date(`${datePart}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  const dayFull = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(dt);
  const cap = dayFull.charAt(0).toUpperCase() + dayFull.slice(1);
  if (isDaily) return cap;
  const hm = iso.length >= 16 ? iso.slice(11, 16) : '';
  return hm ? `${cap} · ${hm}` : cap;
}

export function buildChartDataset(
  bundle: CompleteWeatherBundle,
  timeframe: ChartTimeframe,
  unit: UnitSystem
): ChartDataRow[] {
  if (timeframe === '3h') {
    const slice = bundle.minutely15.slice(0, 16);
    if (slice.length > 0) {
      let prevDay = '';
      return slice.map((m, idx) => {
        const dayKey = m.time.slice(0, 10);
        const isNewDay = idx === 0 || dayKey !== prevDay;
        prevDay = dayKey;
        return {
          xKey: m.time,
          label: formatTimeFr(m.time),
          tickHour: formatTimeFr(m.time),
          dayKey,
          dayLabel: formatDayShortFr(dayKey),
          isNewDay,
          isMidnight: m.time.slice(11, 16) === '00:00',
          isDay: m.isDay,
          tooltipTime: formatFullTooltipTimeFr(m.time, false),
          fullTime: m.time,
          temperature: Number(convertTemp(m.temperature, unit).toFixed(1)),
          apparentTemperature: Number(convertTemp(m.apparentTemperature, unit).toFixed(1)),
          precipitation: Number(convertPrecip(m.precipitation, unit).toFixed(2)),
          snowfall: Number(m.snowfall.toFixed(2)),
          windSpeed10m: Number(convertWind(m.windSpeed10m, unit).toFixed(1)),
          windGusts10m: Number(convertWind(m.windGusts10m, unit).toFixed(1)),
          shortwaveRadiation: Math.round(m.shortwaveRadiation),
        };
      });
    }
  }

  if (timeframe === '16d') {
    return bundle.daily.map((d) => ({
      xKey: d.date,
      label: formatDayShortFr(d.date),
      tickHour: formatDayShortFr(d.date),
      dayKey: d.date,
      dayLabel: formatDayShortFr(d.date),
      isNewDay: true,
      isMidnight: false,
      isDay: true,
      tooltipTime: formatFullTooltipTimeFr(d.date, true),
      fullTime: d.date,
      temperature: Number(convertTemp(d.temperatureMax, unit).toFixed(1)),
      apparentTemperature: Number(convertTemp(d.temperatureMin, unit).toFixed(1)),
      precipitation: Number(convertPrecip(d.precipitationSum, unit).toFixed(2)),
      precipitationProbability: Math.round(d.precipitationProbabilityMax),
      snowfall: Number(d.snowfallSum.toFixed(1)),
      windSpeed10m: Number(convertWind(d.windSpeedMax, unit).toFixed(1)),
      windGusts10m: Number(convertWind(d.windGustsMax, unit).toFixed(1)),
      shortwaveRadiation: Number(d.shortwaveRadiationSum.toFixed(1)),
      uvIndex: Number(d.uvIndexMax.toFixed(1)),
    }));
  }

  const limit = timeframe === '24h' ? 24 : timeframe === '48h' ? 48 : 168;
  const step = timeframe === '7d' ? 3 : 1;

  const aqByTime = new Map(bundle.airQuality.hourly.map((p) => [p.time, p]));
  const modByTime = new Map(bundle.models.hourly.map((p) => [p.time, p]));
  const ensByTime = new Map(bundle.ensemble.hourly.map((p) => [p.time, p]));

  const rows: ChartDataRow[] = [];
  let prevDay = '';

  for (let i = 0; i < Math.min(limit, bundle.hourly.length); i += step) {
    const h = bundle.hourly[i];
    const aq = aqByTime.get(h.time);
    const mod = modByTime.get(h.time);
    const ens = ensByTime.get(h.time);
    const dayKey = h.time.slice(0, 10);
    const hourPart = h.time.slice(11, 13);
    const isNewDay = rows.length === 0 || dayKey !== prevDay;
    const isMidnight = hourPart === '00';
    prevDay = dayKey;
    const dayShort = formatDayShortFr(dayKey);

    rows.push({
      xKey: h.time,
      label: isNewDay ? `${dayShort} ${hourPart}h` : `${hourPart}h`,
      tickHour: `${hourPart}h`,
      dayKey,
      dayLabel: dayShort,
      isNewDay,
      isMidnight,
      isDay: h.isDay,
      tooltipTime: formatFullTooltipTimeFr(h.time, false),
      fullTime: h.time,
      temperature: Number(convertTemp(h.temperature, unit).toFixed(1)),
      apparentTemperature: Number(convertTemp(h.apparentTemperature, unit).toFixed(1)),
      dewPoint: Number(convertTemp(h.dewPoint, unit).toFixed(1)),
      temp850hPa: h.temp850hPa !== null ? Number(convertTemp(h.temp850hPa, unit).toFixed(1)) : null,
      temp500hPa: h.temp500hPa !== null ? Number(convertTemp(h.temp500hPa, unit).toFixed(1)) : null,
      precipitation: Number(convertPrecip(h.precipitation, unit).toFixed(2)),
      precipitationProbability: Math.round(h.precipitationProbability),
      snowfall: Number(h.snowfall.toFixed(2)),
      windSpeed10m: Number(convertWind(h.windSpeed10m, unit).toFixed(1)),
      windGusts10m: Number(convertWind(h.windGusts10m, unit).toFixed(1)),
      windSpeed80m: Number(convertWind(h.windSpeed80m, unit).toFixed(1)),
      windSpeed180m: Number(convertWind(h.windSpeed180m, unit).toFixed(1)),
      wind200hPa: h.wind200hPa !== null ? Number(convertWind(h.wind200hPa, unit).toFixed(0)) : null,
      relativeHumidity: Math.round(h.relativeHumidity),
      pressureMsl: Number(convertPressure(h.pressureMsl, unit).toFixed(unit === 'imperial' ? 2 : 1)),
      cloudCover: Math.round(h.cloudCover),
      cape: Math.round(h.cape),
      freezingLevelHeight: Math.round(h.freezingLevelHeight),
      shortwaveRadiation: Math.round(h.shortwaveRadiation),
      uvIndex: Number(h.uvIndex.toFixed(1)),
      europeanAqi: aq?.europeanAqi !== null && aq?.europeanAqi !== undefined ? Math.round(aq.europeanAqi) : null,
      pm25: aq?.pm25 !== null && aq?.pm25 !== undefined ? Number(aq.pm25.toFixed(1)) : null,
      ozone: aq?.ozone !== null && aq?.ozone !== undefined ? Math.round(aq.ozone) : null,
      grassPollen: aq?.grassPollen !== null && aq?.grassPollen !== undefined ? Math.round(aq.grassPollen) : null,
      soilTemp0cm: Number(convertTemp(h.soilTemp0cm, unit).toFixed(1)),
      soilMoisture0to1cm: Number(h.soilMoisture0to1cm.toFixed(3)),
      ecmwfTemp: mod?.ecmwfTemp !== null && mod?.ecmwfTemp !== undefined ? Number(convertTemp(mod.ecmwfTemp, unit).toFixed(1)) : null,
      gfsTemp: mod?.gfsTemp !== null && mod?.gfsTemp !== undefined ? Number(convertTemp(mod.gfsTemp, unit).toFixed(1)) : null,
      iconTemp: mod?.iconTemp !== null && mod?.iconTemp !== undefined ? Number(convertTemp(mod.iconTemp, unit).toFixed(1)) : null,
      meteofranceTemp: mod?.meteofranceTemp !== null && mod?.meteofranceTemp !== undefined ? Number(convertTemp(mod.meteofranceTemp, unit).toFixed(1)) : null,
      gemTemp: mod?.gemTemp !== null && mod?.gemTemp !== undefined ? Number(convertTemp(mod.gemTemp, unit).toFixed(1)) : null,
      ukmoTemp: mod?.ukmoTemp !== null && mod?.ukmoTemp !== undefined ? Number(convertTemp(mod.ukmoTemp, unit).toFixed(1)) : null,
      metNorwayTemp: mod?.metNorwayTemp !== null && mod?.metNorwayTemp !== undefined ? Number(convertTemp(mod.metNorwayTemp, unit).toFixed(1)) : null,
      ensTempP10: ens?.tempP10 !== null && ens?.tempP10 !== undefined ? Number(convertTemp(ens.tempP10, unit).toFixed(1)) : null,
      ensTempP50: ens?.tempP50 !== null && ens?.tempP50 !== undefined ? Number(convertTemp(ens.tempP50, unit).toFixed(1)) : null,
      ensTempP90: ens?.tempP90 !== null && ens?.tempP90 !== undefined ? Number(convertTemp(ens.tempP90, unit).toFixed(1)) : null,
    });
  }

  return rows;
}
