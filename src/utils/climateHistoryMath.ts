import type {
  AnnualClimateSummary,
  ClimateRecordEntry,
  GeoLocation,
  GlobalClimateHistory,
  GlobalClimateYearPoint,
  GlobalDecadeSummary,
  LocationClimateHistory,
  RecentDayVsNormal,
  UnitSystem,
} from '../types/weather.ts';
import { formatPrecip, formatTemp, formatWind } from './weatherMath.ts';

export interface Era5DailyArrays {
  time: string[];
  temperature_2m_max: Array<number | null>;
  temperature_2m_min: Array<number | null>;
  temperature_2m_mean: Array<number | null>;
  precipitation_sum: Array<number | null>;
  snowfall_sum: Array<number | null>;
  wind_speed_10m_max: Array<number | null>;
  wind_gusts_10m_max: Array<number | null>;
  shortwave_radiation_sum: Array<number | null>;
  et0_fao_evapotranspiration: Array<number | null>;
}

export interface Hadcrut5Row {
  year: number;
  anomaly: number;
  lower: number;
  upper: number;
}

export interface GistempRow {
  year: number;
  annualAnomaly: number;
}

export interface Co2Row {
  year: number;
  ppm: number;
}

export function parseHadcrut5Csv(csv: string): Hadcrut5Row[] {
  if (!csv) return [];
  const lines = csv.split(/\r?\n/);
  const rows: Hadcrut5Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 4) continue;
    const year = Number(parts[0]);
    const anomaly = Number(parts[1]);
    const lower = Number(parts[2]);
    const upper = Number(parts[3]);
    if (!Number.isFinite(year) || !Number.isFinite(anomaly)) continue;
    rows.push({
      year,
      anomaly: Number(anomaly.toFixed(3)),
      lower: Number.isFinite(lower) ? Number(lower.toFixed(3)) : anomaly,
      upper: Number.isFinite(upper) ? Number(upper.toFixed(3)) : anomaly,
    });
  }
  return rows.sort((a, b) => a.year - b.year);
}

export function parseGistempCsv(csv: string): GistempRow[] {
  if (!csv) return [];
  const lines = csv.split(/\r?\n/);
  const rows: GistempRow[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!/^\d{4},/.test(line)) continue;
    const parts = line.split(',');
    const year = Number(parts[0]);
    // Column 13 is J-D (Jan-Dec annual mean); if incomplete (***), average valid months 1..12
    const jd = Number(parts[13]);
    let val: number | null = Number.isFinite(jd) ? jd : null;
    if (val === null) {
      const months = parts
        .slice(1, 13)
        .map(Number)
        .filter((n) => Number.isFinite(n));
      if (months.length >= 6) {
        val = months.reduce((a, b) => a + b, 0) / months.length;
      }
    }
    if (val !== null && Number.isFinite(year)) {
      rows.push({ year, annualAnomaly: Number(val.toFixed(2)) });
    }
  }
  return rows.sort((a, b) => a.year - b.year);
}

export function parseNoaaCo2Txt(txt: string): Co2Row[] {
  if (!txt) return [];
  const lines = txt.split(/\r?\n/);
  const rows: Co2Row[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const year = Number(parts[0]);
    const ppm = Number(parts[1]);
    if (Number.isFinite(year) && Number.isFinite(ppm) && ppm > 200) {
      rows.push({ year, ppm: Number(ppm.toFixed(2)) });
    }
  }
  return rows.sort((a, b) => a.year - b.year);
}

export function assembleGlobalClimateHistory(
  hadcrut5: Hadcrut5Row[],
  gistemp: GistempRow[],
  co2: Co2Row[]
): GlobalClimateHistory {
  const activeSources: string[] = [];
  if (hadcrut5.length > 0) activeSources.push('Met Office HadCRUT5 (1850–auj.)');
  if (gistemp.length > 0) activeSources.push('NASA GISS GISTEMP v4 (1880–auj.)');
  if (co2.length > 0) activeSources.push('NOAA Mauna Loa CO₂ (1959–auj.)');

  // Re-center HadCRUT5 (baseline 1961–1990) relative to pre-industrial 1850–1900 mean for intuitive +1.X°C global warming reading
  const preIndHad = hadcrut5.filter((r) => r.year >= 1850 && r.year <= 1900);
  const preIndOffset =
    preIndHad.length > 0
      ? preIndHad.reduce((s, r) => s + r.anomaly, 0) / preIndHad.length
      : -0.31;

  // Align GISTEMP (baseline 1951–1980) to same 1850–1900 reference using 1951–1980 HadCRUT5 overlap
  const overlapHad = hadcrut5.filter((r) => r.year >= 1951 && r.year <= 1980);
  const gistempToPreIndOffset =
    overlapHad.length > 0
      ? overlapHad.reduce((s, r) => s + (r.anomaly - preIndOffset), 0) / overlapHad.length
      : 0.31;

  const hadByYear = new Map<number, Hadcrut5Row>();
  for (const r of hadcrut5) hadByYear.set(r.year, r);
  const gisByYear = new Map<number, GistempRow>();
  for (const r of gistemp) gisByYear.set(r.year, r);
  const co2ByYear = new Map<number, Co2Row>();
  for (const r of co2) co2ByYear.set(r.year, r);

  const allYears = Array.from(
    new Set([...hadByYear.keys(), ...gisByYear.keys(), ...co2ByYear.keys()])
  ).sort((a, b) => a - b);

  const annualSeries: GlobalClimateYearPoint[] = allYears.map((year) => {
    const h = hadByYear.get(year);
    const g = gisByYear.get(year);
    const c = co2ByYear.get(year);
    return {
      year,
      hadcrut5AnomalyC: h ? Number((h.anomaly - preIndOffset).toFixed(2)) : null,
      hadcrut5LowerC: h ? Number((h.lower - preIndOffset).toFixed(2)) : null,
      hadcrut5UpperC: h ? Number((h.upper - preIndOffset).toFixed(2)) : null,
      gistempAnomalyC: g ? Number((g.annualAnomaly + gistempToPreIndOffset).toFixed(2)) : null,
      co2Ppm: c ? c.ppm : null,
      rolling10yAnomalyC: null,
    };
  });

  // 10-year centered/trailing moving average
  for (let i = 0; i < annualSeries.length; i++) {
    const win = annualSeries
      .slice(Math.max(0, i - 9), i + 1)
      .map((p) => p.hadcrut5AnomalyC ?? p.gistempAnomalyC)
      .filter((v): v is number => v !== null);
    if (win.length >= 5) {
      annualSeries[i].rolling10yAnomalyC = Number(
        (win.reduce((a, b) => a + b, 0) / win.length).toFixed(2)
      );
    }
  }

  // Decade summaries
  const byDecade = new Map<number, { temps: number[]; co2s: number[] }>();
  for (const pt of annualSeries) {
    const dec = Math.floor(pt.year / 10) * 10;
    const entry = byDecade.get(dec) ?? { temps: [], co2s: [] };
    const t = pt.hadcrut5AnomalyC ?? pt.gistempAnomalyC;
    if (t !== null) entry.temps.push(t);
    if (pt.co2Ppm !== null) entry.co2s.push(pt.co2Ppm);
    byDecade.set(dec, entry);
  }
  const decades: GlobalDecadeSummary[] = Array.from(byDecade.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([, d]) => d.temps.length > 0)
    .map(([dec, d]) => ({
      decade: `${dec}s`,
      meanAnomalyC: Number((d.temps.reduce((a, b) => a + b, 0) / d.temps.length).toFixed(2)),
      meanCo2Ppm:
        d.co2s.length > 0
          ? Number((d.co2s.reduce((a, b) => a + b, 0) / d.co2s.length).toFixed(1))
          : null,
    }));

  const ranked = annualSeries
    .map((p) => ({
      year: p.year,
      anomalyC: p.hadcrut5AnomalyC ?? p.gistempAnomalyC,
      source: p.hadcrut5AnomalyC !== null ? 'HadCRUT5' : 'NASA GISTEMP',
    }))
    .filter((x): x is { year: number; anomalyC: number; source: string } => x.anomalyC !== null);

  const topWarmestYears = [...ranked].sort((a, b) => b.anomalyC - a.anomalyC).slice(0, 10);
  const topColdestYears = [...ranked].sort((a, b) => a.anomalyC - b.anomalyC).slice(0, 5);

  const latest = ranked[ranked.length - 1];
  const latestCo2 = co2[co2.length - 1] ?? null;
  const firstCo2 = co2[0] ?? null;
  const recent10 = ranked.slice(-10);
  const warmingSince1850C =
    recent10.length > 0
      ? Number((recent10.reduce((a, b) => a + b.anomalyC, 0) / recent10.length).toFixed(2))
      : latest?.anomalyC ?? 1.2;

  return {
    fetchedAt: new Date().toISOString(),
    activeSources,
    startYear: allYears[0] ?? 1850,
    endYear: allYears[allYears.length - 1] ?? new Date().getUTCFullYear(),
    baselineLabel: 'Écart par rapport à la période pré-industrielle 1850–1900',
    latestYear: latest?.year ?? new Date().getUTCFullYear(),
    latestAnomalyC: latest?.anomalyC ?? 1.25,
    latestCo2Ppm: latestCo2?.ppm ?? null,
    co21959Ppm: firstCo2?.ppm ?? null,
    warmingSince1850C,
    annualSeries,
    decades,
    topWarmestYears,
    topColdestYears,
  };
}

function linearSlopePerDecade(points: Array<{ x: number; y: number }>): number {
  const n = points.length;
  if (n < 5) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumXX += p.x * p.x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-9) return 0;
  const slopePerYear = (n * sumXY - sumX * sumY) / denom;
  return Number((slopePerYear * 10).toFixed(2));
}

function topN<T>(items: T[], score: (item: T) => number, n: number, descending = true): T[] {
  return [...items]
    .sort((a, b) => (descending ? score(b) - score(a) : score(a) - score(b)))
    .slice(0, n);
}

/**
 * Converts NASA POWER MERRA-2 daily point JSON (1981 -> present, fill value -999)
 * into the normalized Era5DailyArrays format used by analyzeLocationHistory.
 */
export function parseNasaPowerDailyJson(payload: {
  properties?: {
    parameter?: Record<string, Record<string, number>>;
  };
}): Era5DailyArrays {
  const params = payload.properties?.parameter ?? {};
  const tMeanMap = params.T2M ?? {};
  const tMaxMap = params.T2M_MAX ?? {};
  const tMinMap = params.T2M_MIN ?? {};
  const precipMap = params.PRECTOTCORR ?? {};
  const windMap = params.WS10M_MAX ?? {};
  const radMap = params.ALLSKY_SFC_SW_DWN ?? {};

  const clean = (v: number | undefined): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v > -900 ? v : null;

  const dates = Object.keys(tMeanMap).sort();
  const out: Era5DailyArrays = {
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

  for (const ymd of dates) {
    if (ymd.length !== 8) continue;
    const tMean = clean(tMeanMap[ymd]);
    const tMax = clean(tMaxMap[ymd]);
    const tMin = clean(tMinMap[ymd]);
    if (tMean === null && tMax === null && tMin === null) continue;

    const iso = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
    const precip = clean(precipMap[ymd]);
    const wsMs = clean(windMap[ymd]);
    const wsKmh = wsMs !== null ? Number((wsMs * 3.6).toFixed(1)) : null;
    const rad = clean(radMap[ymd]);

    out.time.push(iso);
    out.temperature_2m_mean.push(tMean);
    out.temperature_2m_max.push(tMax);
    out.temperature_2m_min.push(tMin);
    out.precipitation_sum.push(precip);
    out.snowfall_sum.push(null);
    out.wind_speed_10m_max.push(wsKmh);
    out.wind_gusts_10m_max.push(wsKmh);
    out.shortwave_radiation_sum.push(rad);
    out.et0_fao_evapotranspiration.push(null);
  }

  return out;
}

/**
 * Analyzes multi-decade continuous daily observations (ERA5 1940->today or NASA POWER 1981->today)
 * for any location: normals (1991-2020 & 1961-1990), daily anomalies, all-time records across all variables,
 * warming trend, annual series, and last-365-day comparison vs historical corridor.
 */
export function analyzeLocationHistory(
  location: GeoLocation,
  raw: Era5DailyArrays,
  sourceLabel = 'Copernicus ERA5 Reanalysis (Open-Meteo Archive 1940–présent)'
): LocationClimateHistory {
  const total = raw.time.length;

  interface DayRow {
    date: string;
    year: number;
    mmdd: string;
    tMean: number | null;
    tMax: number | null;
    tMin: number | null;
    precip: number;
    snow: number;
    wind: number;
    gust: number;
    rad: number | null;
    et0: number | null;
  }

  const days: DayRow[] = [];
  for (let i = 0; i < total; i++) {
    const date = raw.time[i];
    if (!date || date.length < 10) continue;
    const year = Number(date.slice(0, 4));
    const mmdd = date.slice(5, 10);
    const tMean = raw.temperature_2m_mean[i];
    const tMax = raw.temperature_2m_max[i];
    const tMin = raw.temperature_2m_min[i];
    if (tMean === null && tMax === null && tMin === null) continue;

    days.push({
      date,
      year,
      mmdd,
      tMean: typeof tMean === 'number' ? tMean : null,
      tMax: typeof tMax === 'number' ? tMax : null,
      tMin: typeof tMin === 'number' ? tMin : null,
      precip: typeof raw.precipitation_sum[i] === 'number' ? (raw.precipitation_sum[i] as number) : 0,
      snow: typeof raw.snowfall_sum[i] === 'number' ? (raw.snowfall_sum[i] as number) : 0,
      wind: typeof raw.wind_speed_10m_max[i] === 'number' ? (raw.wind_speed_10m_max[i] as number) : 0,
      gust: typeof raw.wind_gusts_10m_max[i] === 'number' ? (raw.wind_gusts_10m_max[i] as number) : 0,
      rad: typeof raw.shortwave_radiation_sum[i] === 'number' ? (raw.shortwave_radiation_sum[i] as number) : null,
      et0: typeof raw.et0_fao_evapotranspiration[i] === 'number' ? (raw.et0_fao_evapotranspiration[i] as number) : null,
    });
  }

  // Group by year and by calendar day (MM-DD)
  const byYear = new Map<number, DayRow[]>();
  const byMmdd = new Map<string, DayRow[]>();

  for (const d of days) {
    const yList = byYear.get(d.year) ?? [];
    yList.push(d);
    byYear.set(d.year, yList);

    const mList = byMmdd.get(d.mmdd) ?? [];
    mList.push(d);
    byMmdd.set(d.mmdd, mList);
  }

  // Compute WMO 1991-2020 and 1961-1990 baselines using complete years (>= 330 days)
  const yearsSorted = Array.from(byYear.keys()).sort((a, b) => a - b);
  const startYear = yearsSorted[0] ?? 1940;
  const endYear = yearsSorted[yearsSorted.length - 1] ?? new Date().getUTCFullYear();

  const rawAnnual = yearsSorted
    .map((year) => {
      const list = byYear.get(year) ?? [];
      if (list.length < 30) return null;
      const tMeans = list.map((d) => d.tMean).filter((v): v is number => v !== null);
      const tMaxs = list.map((d) => d.tMax).filter((v): v is number => v !== null);
      const tMins = list.map((d) => d.tMin).filter((v): v is number => v !== null);
      const rads = list.map((d) => d.rad).filter((v): v is number => v !== null);
      const et0s = list.map((d) => d.et0).filter((v): v is number => v !== null);

      const meanTempC = tMeans.length > 0 ? tMeans.reduce((a, b) => a + b, 0) / tMeans.length : 0;
      const maxTempC = tMaxs.length > 0 ? Math.max(...tMaxs) : meanTempC;
      const minTempC = tMins.length > 0 ? Math.min(...tMins) : meanTempC;
      const precipMm = list.reduce((a, b) => a + b.precip, 0);
      const snowfallCm = list.reduce((a, b) => a + b.snow, 0);
      const maxGustKmh = Math.max(...list.map((d) => d.gust), 0);
      const maxWindKmh = Math.max(...list.map((d) => d.wind), 0);
      const radiationMj = rads.length >= 250 ? rads.reduce((a, b) => a + b, 0) / rads.length : null;
      const et0Mm = et0s.length >= 250 ? et0s.reduce((a, b) => a + b, 0) : null;
      const hotDays30 = tMaxs.filter((v) => v >= 30).length;
      const frostDays0 = tMins.filter((v) => v <= 0).length;
      const rainyDays10mm = list.filter((d) => d.precip >= 10).length;

      return {
        year,
        dayCount: list.length,
        meanTempC,
        maxTempC,
        minTempC,
        precipMm,
        snowfallCm,
        maxGustKmh,
        maxWindKmh,
        radiationMj,
        et0Mm,
        hotDays30,
        frostDays0,
        rainyDays10mm,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const completeYears = rawAnnual.filter((y) => y.dayCount >= 360);
  const ref9120 = completeYears.filter((y) => y.year >= 1991 && y.year <= 2020);
  const refBase = ref9120.length >= 10 ? ref9120 : completeYears;
  const ref6190 = completeYears.filter((y) => y.year >= 1961 && y.year <= 1990);

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;

  const baseMean9120 = avg(refBase.map((y) => y.meanTempC));
  const baseMax9120 = avg(refBase.map((y) => y.maxTempC));
  const baseMin9120 = avg(refBase.map((y) => y.minTempC));
  const basePrecip9120 = avg(refBase.map((y) => y.precipMm));
  const baseSnow9120 = avg(refBase.map((y) => y.snowfallCm));
  const baseGust9120 = avg(refBase.map((y) => y.maxGustKmh));

  const baseMean6190 = ref6190.length >= 5 ? avg(ref6190.map((y) => y.meanTempC)) : baseMean9120;
  const basePrecip6190 = ref6190.length >= 5 ? avg(ref6190.map((y) => y.precipMm)) : basePrecip9120;

  // Build annual series using complete calendar years (>= 360 days) so a partial current year
  // missing winter or summer months never distorts annual anomalies, slopes, or warmest-year rankings
  const annualSeries: AnnualClimateSummary[] = rawAnnual
    .filter((y) => y.dayCount >= 360)
    .map((y) => ({
      year: y.year,
      meanTempC: Number(y.meanTempC.toFixed(2)),
      maxTempC: Number(y.maxTempC.toFixed(1)),
      minTempC: Number(y.minTempC.toFixed(1)),
      tempAnomalyC: Number((y.meanTempC - baseMean9120).toFixed(2)),
      precipMm: Math.round(y.precipMm),
      precipAnomalyPct:
        basePrecip9120 > 1
          ? Math.round(((y.precipMm - basePrecip9120) / basePrecip9120) * 100)
          : 0,
      snowfallCm: Number(y.snowfallCm.toFixed(1)),
      maxGustKmh: Math.round(y.maxGustKmh),
      maxWindKmh: Math.round(y.maxWindKmh),
      radiationMj: y.radiationMj !== null ? Number(y.radiationMj.toFixed(1)) : null,
      et0Mm: y.et0Mm !== null ? Math.round(y.et0Mm) : null,
      hotDays30: y.hotDays30,
      frostDays0: y.frostDays0,
      rainyDays10mm: y.rainyDays10mm,
      rolling10yTempAnomaly: null,
    }));

  for (let i = 0; i < annualSeries.length; i++) {
    const slice = annualSeries.slice(Math.max(0, i - 9), i + 1);
    if (slice.length >= 5) {
      annualSeries[i].rolling10yTempAnomaly = Number(
        avg(slice.map((s) => s.tempAnomalyC)).toFixed(2)
      );
    }
  }

  const warmingPerDecadeC = linearSlopePerDecade(
    annualSeries.map((y) => ({ x: y.year, y: y.meanTempC }))
  );

  const last5 = annualSeries.slice(-5);
  const recent5yMeanTempC = Number(avg(last5.map((y) => y.meanTempC)).toFixed(2));
  const recent5yAnomalyC = Number((recent5yMeanTempC - baseMean9120).toFixed(2));

  // Calendar-day normals (1991-2020 when available, else all years) + all-time records per MM-DD
  const mmddStats = new Map<
    string,
    {
      normalMeanC: number;
      normalMaxC: number;
      normalMinC: number;
      normalPrecipMm: number;
      recordHigh: DayRow;
      recordLow: DayRow;
      allMeans: number[];
    }
  >();

  for (const [mmdd, list] of byMmdd.entries()) {
    const refList = list.filter((d) => d.year >= 1991 && d.year <= 2020);
    const useRef = refList.length >= 10 ? refList : list;
    const refMeans = useRef.map((d) => d.tMean).filter((v): v is number => v !== null);
    const refMaxs = useRef.map((d) => d.tMax).filter((v): v is number => v !== null);
    const refMins = useRef.map((d) => d.tMin).filter((v): v is number => v !== null);
    const allMeans = list.map((d) => d.tMean).filter((v): v is number => v !== null);

    let recHigh = list[0];
    let recLow = list[0];
    for (const d of list) {
      if ((d.tMax ?? -999) > (recHigh.tMax ?? -999)) recHigh = d;
      if ((d.tMin ?? 999) < (recLow.tMin ?? 999)) recLow = d;
    }

    mmddStats.set(mmdd, {
      normalMeanC: Number(avg(refMeans).toFixed(1)),
      normalMaxC: Number(avg(refMaxs).toFixed(1)),
      normalMinC: Number(avg(refMins).toFixed(1)),
      normalPrecipMm: Number(avg(useRef.map((d) => d.precip)).toFixed(1)),
      recordHigh: recHigh,
      recordLow: recLow,
      allMeans,
    });
  }

  // Last 365 days comparison vs daily normals & historical corridor
  const recentSlice = days.slice(-365);
  const recentVsNormal: RecentDayVsNormal[] = recentSlice.map((d) => {
    const st = mmddStats.get(d.mmdd);
    const normalMeanC = st?.normalMeanC ?? d.tMean ?? 0;
    const normalMaxC = st?.normalMaxC ?? d.tMax ?? 0;
    const normalMinC = st?.normalMinC ?? d.tMin ?? 0;
    const meanVal = d.tMean ?? normalMeanC;
    const dt = new Date(`${d.date}T12:00:00Z`);
    const label = new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(dt);
    return {
      date: d.date,
      label,
      meanTempC: Number(meanVal.toFixed(1)),
      maxTempC: Number((d.tMax ?? meanVal).toFixed(1)),
      minTempC: Number((d.tMin ?? meanVal).toFixed(1)),
      normalMeanC,
      normalMaxC,
      normalMinC,
      anomalyC: Number((meanVal - normalMeanC).toFixed(1)),
      recordHighC: Number((st?.recordHigh.tMax ?? d.tMax ?? meanVal).toFixed(1)),
      recordLowC: Number((st?.recordLow.tMin ?? d.tMin ?? meanVal).toFixed(1)),
      precipMm: Number(d.precip.toFixed(1)),
      normalPrecipMm: st?.normalPrecipMm ?? 0,
      maxGustKmh: Math.round(d.gust),
    };
  });

  // Latest day detailed comparison vs same calendar date since 1940
  const latestDay = days[days.length - 1];
  const latestStats = latestDay ? mmddStats.get(latestDay.mmdd) : undefined;
  const latestMean = latestDay?.tMean ?? 0;
  const latestNormalMean = latestStats?.normalMeanC ?? latestMean;
  const colderCount = (latestStats?.allMeans ?? []).filter((v) => v <= latestMean).length;
  const percentileRank =
    latestStats && latestStats.allMeans.length > 0
      ? Math.round((colderCount / latestStats.allMeans.length) * 100)
      : 50;

  const latestDayComparison = {
    date: latestDay?.date ?? new Date().toISOString().slice(0, 10),
    meanTempC: Number(latestMean.toFixed(1)),
    maxTempC: Number((latestDay?.tMax ?? latestMean).toFixed(1)),
    minTempC: Number((latestDay?.tMin ?? latestMean).toFixed(1)),
    normalMeanC: latestNormalMean,
    normalMaxC: latestStats?.normalMaxC ?? latestMean,
    normalMinC: latestStats?.normalMinC ?? latestMean,
    anomalyC: Number((latestMean - latestNormalMean).toFixed(1)),
    percentileRank,
    sameDayRecordHigh: {
      date: latestStats?.recordHigh.date ?? '',
      value: Number((latestStats?.recordHigh.tMax ?? latestMean).toFixed(1)),
    },
    sameDayRecordLow: {
      date: latestStats?.recordLow.date ?? '',
      value: Number((latestStats?.recordLow.tMin ?? latestMean).toFixed(1)),
    },
    precipMm: Number((latestDay?.precip ?? 0).toFixed(1)),
    normalPrecipMm: latestStats?.normalPrecipMm ?? 0,
  };

  // All-time daily Top-5 records across ALL variables (enforce >= 3-day spacing so consecutive heatwave days don't occupy all 5 slots? Keep exact distinct calendar dates!)
  const toRecord = (
    d: DayRow,
    val: number,
    normal?: number | null,
    extra?: string
  ): ClimateRecordEntry => ({
    date: d.date,
    value: Number(val.toFixed(1)),
    normal: normal !== undefined && normal !== null ? Number(normal.toFixed(1)) : null,
    anomaly:
      normal !== undefined && normal !== null ? Number((val - normal).toFixed(1)) : null,
    extra,
  });

  const validTMax = days.filter((d) => d.tMax !== null);
  const validTMin = days.filter((d) => d.tMin !== null);
  const validRad = days.filter((d) => d.rad !== null && d.rad > 0);

  const hottestDays = topN(validTMax, (d) => d.tMax as number, 5, true).map((d) =>
    toRecord(
      d,
      d.tMax as number,
      mmddStats.get(d.mmdd)?.normalMaxC ?? null,
      d.tMin !== null ? `Min ${d.tMin.toFixed(1)} °C` : undefined
    )
  );

  const coldestDays = topN(validTMin, (d) => d.tMin as number, 5, false).map((d) =>
    toRecord(
      d,
      d.tMin as number,
      mmddStats.get(d.mmdd)?.normalMinC ?? null,
      d.tMax !== null ? `Max ${d.tMax.toFixed(1)} °C` : undefined
    )
  );

  const wettestDays = topN(days, (d) => d.precip, 5, true).map((d) =>
    toRecord(
      d,
      d.precip,
      mmddStats.get(d.mmdd)?.normalPrecipMm ?? null,
      `Rafales ${Math.round(d.gust)} km/h`
    )
  );

  const windiestDays = topN(days, (d) => d.gust, 5, true).map((d) =>
    toRecord(d, d.gust, null, `Vent moyen max ${Math.round(d.wind)} km/h`)
  );

  const snowiestDays = topN(
    days.filter((d) => d.snow > 0),
    (d) => d.snow,
    5,
    true
  ).map((d) =>
    toRecord(
      d,
      d.snow,
      null,
      d.tMin !== null ? `Tmin ${d.tMin.toFixed(1)} °C` : undefined
    )
  );

  const sunniestDays = topN(validRad, (d) => d.rad as number, 5, true).map((d) =>
    toRecord(
      d,
      d.rad as number,
      null,
      d.tMax !== null ? `Tmax ${d.tMax.toFixed(1)} °C` : undefined
    )
  );

  const hottestYears = topN(annualSeries, (y) => y.meanTempC, 5, true).map((y) => ({
    date: String(y.year),
    value: y.meanTempC,
    normal: Number(baseMean9120.toFixed(2)),
    anomaly: y.tempAnomalyC,
    extra: `${y.hotDays30} j ≥ 30 °C`,
  }));

  const coldestYears = topN(annualSeries, (y) => y.meanTempC, 5, false).map((y) => ({
    date: String(y.year),
    value: y.meanTempC,
    normal: Number(baseMean9120.toFixed(2)),
    anomaly: y.tempAnomalyC,
    extra: `${y.frostDays0} j de gel`,
  }));

  const wettestYears = topN(annualSeries, (y) => y.precipMm, 5, true).map((y) => ({
    date: String(y.year),
    value: y.precipMm,
    normal: Math.round(basePrecip9120),
    anomaly: y.precipAnomalyPct,
    extra: `${y.rainyDays10mm} j ≥ 10 mm`,
  }));

  const driestYears = topN(annualSeries, (y) => y.precipMm, 5, false).map((y) => ({
    date: String(y.year),
    value: y.precipMm,
    normal: Math.round(basePrecip9120),
    anomaly: y.precipAnomalyPct,
    extra: `${y.hotDays30} j ≥ 30 °C`,
  }));

  const windiestYears = topN(annualSeries, (y) => y.maxGustKmh, 5, true).map((y) => ({
    date: String(y.year),
    value: y.maxGustKmh,
    normal: Math.round(baseGust9120),
    extra: `Vent max ${y.maxWindKmh} km/h`,
  }));

  return {
    location,
    fetchedAt: new Date().toISOString(),
    source: sourceLabel,
    startYear,
    endYear,
    totalDaysAnalyzed: days.length,
    referencePeriod: '1991–2020',
    baseline1991_2020: {
      meanTempC: Number(baseMean9120.toFixed(2)),
      maxTempC: Number(baseMax9120.toFixed(1)),
      minTempC: Number(baseMin9120.toFixed(1)),
      annualPrecipMm: Math.round(basePrecip9120),
      annualSnowfallCm: Number(baseSnow9120.toFixed(1)),
      annualMaxGustKmh: Math.round(baseGust9120),
    },
    baseline1961_1990: {
      meanTempC: Number(baseMean6190.toFixed(2)),
      annualPrecipMm: Math.round(basePrecip6190),
    },
    warmingPerDecadeC,
    recent5yMeanTempC,
    recent5yAnomalyC,
    latestDayComparison,
    annualSeries,
    recentVsNormal,
    records: {
      hottestDays,
      coldestDays,
      wettestDays,
      windiestDays,
      snowiestDays,
      sunniestDays,
      hottestYears,
      coldestYears,
      wettestYears,
      driestYears,
      windiestYears,
    },
  };
}

export function buildHistoryContextDigest(
  local: LocationClimateHistory | null,
  global: GlobalClimateHistory | null,
  unit: UnitSystem = 'metric'
): string {
  const sections: string[] = [];

  if (local) {
    const ld = local.latestDayComparison;
    const sign = ld.anomalyC >= 0 ? '+' : '';
    const r = local.records;
    sections.push(
      [
        `HISTORIQUE CLIMATIQUE LOCAL — ${local.location.name} (${local.startYear}–${local.endYear}, ${local.totalDaysAnalyzed} jours analysés, ${local.source})`,
        `NORMALES: 1991–2020 moy ${formatTemp(local.baseline1991_2020.meanTempC, unit, 1)}, pluie ${local.baseline1991_2020.annualPrecipMm} mm/an | 1961–1990 moy ${formatTemp(local.baseline1961_1990.meanTempC, unit, 1)} | Tendance : ${local.warmingPerDecadeC >= 0 ? '+' : ''}${local.warmingPerDecadeC} °C/décennie | 5 dernières années : ${local.recent5yAnomalyC >= 0 ? '+' : ''}${local.recent5yAnomalyC} °C vs 1991–2020`,
        `DERNIÈRE JOURNÉE (${ld.date}): moy ${formatTemp(ld.meanTempC, unit, 1)} (normale ${formatTemp(ld.normalMeanC, unit, 1)}, écart ${sign}${ld.anomalyC.toFixed(1)} °C, ${ld.percentileRank}e percentile historique). Record chaud pour cette date : ${formatTemp(ld.sameDayRecordHigh.value, unit, 1)} (${ld.sameDayRecordHigh.date}). Record froid : ${formatTemp(ld.sameDayRecordLow.value, unit, 1)} (${ld.sameDayRecordLow.date}).`,
        `RECORDS ABSOLUS (${local.startYear}–${local.endYear}):`,
        `- Jour le plus chaud : ${r.hottestDays[0] ? `${formatTemp(r.hottestDays[0].value, unit, 1)} le ${r.hottestDays[0].date}` : 'N/A'}`,
        `- Jour le plus froid : ${r.coldestDays[0] ? `${formatTemp(r.coldestDays[0].value, unit, 1)} le ${r.coldestDays[0].date}` : 'N/A'}`,
        `- Pluie record 24 h : ${r.wettestDays[0] ? `${formatPrecip(r.wettestDays[0].value, unit)} le ${r.wettestDays[0].date}` : 'N/A'}`,
        `- Rafale record : ${r.windiestDays[0] ? `${formatWind(r.windiestDays[0].value, unit)} le ${r.windiestDays[0].date}` : 'N/A'}`,
        `- Neige record : ${r.snowiestDays[0] ? `${r.snowiestDays[0].value} cm le ${r.snowiestDays[0].date}` : 'Aucune'}`,
        `- Année la plus chaude : ${r.hottestYears[0] ? `${r.hottestYears[0].date} (${formatTemp(r.hottestYears[0].value, unit, 1)}, ${r.hottestYears[0].anomaly !== undefined && r.hottestYears[0].anomaly !== null ? `${r.hottestYears[0].anomaly >= 0 ? '+' : ''}${r.hottestYears[0].anomaly} °C` : ''})` : 'N/A'}`,
        `- Année la plus pluvieuse / sèche : ${r.wettestYears[0]?.date ?? 'N/A'} (${r.wettestYears[0]?.value ?? 0} mm) / ${r.driestYears[0]?.date ?? 'N/A'} (${r.driestYears[0]?.value ?? 0} mm)`,
      ].join('\n')
    );
  }

  if (global) {
    const top5 = global.topWarmestYears
      .slice(0, 5)
      .map((y) => `${y.year} (+${y.anomalyC.toFixed(2)} °C)`)
      .join(', ');
    sections.push(
      [
        `HISTORIQUE CLIMATIQUE PLANÉTAIRE (${global.startYear}–${global.endYear}) — Sources : ${global.activeSources.join(', ')}`,
        `DERNIÈRE ANNÉE (${global.latestYear}): +${global.latestAnomalyC.toFixed(2)} °C vs 1850–1900 | Moyenne 10 dernières années : +${global.warmingSince1850C.toFixed(2)} °C | CO₂ Mauna Loa : ${global.latestCo2Ppm ?? 'N/A'} ppm (vs ${global.co21959Ppm ?? 'N/A'} ppm en 1959)`,
        `TOP 5 ANNÉES LES PLUS CHAUDES SUR TERRE : ${top5}`,
      ].join('\n')
    );
  }

  return sections.join('\n\n');
}
