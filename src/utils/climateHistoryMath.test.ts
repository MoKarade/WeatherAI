import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeLocationHistory,
  assembleGlobalClimateHistory,
  parseGistempCsv,
  parseHadcrut5Csv,
  parseNasaPowerDailyJson,
  parseNoaaCo2Txt,
  type Era5DailyArrays,
} from './climateHistoryMath.ts';

test('parseHadcrut5Csv, parseGistempCsv, parseNoaaCo2Txt and assembleGlobalClimateHistory work accurately', () => {
  const hadCsv = [
    'Time,Anomaly (deg C),Lower confidence limit (2.5%),Upper confidence limit (97.5%)',
    '1850,-0.40,-0.55,-0.25',
    '1880,-0.30,-0.45,-0.15',
    '1960,-0.05,-0.12,0.02',
    '2023,1.15,1.08,1.22',
    '2024,1.28,1.20,1.36',
  ].join('\n');

  const gisCsv = [
    'Land-Ocean: Global Means',
    'Year,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,J-D,D-N,DJF,MAM,JJA,SON',
    '1880,-.20,-.20,-.20,-.20,-.20,-.20,-.20,-.20,-.20,-.20,-.20,-.20,-.20,***,-.20,-.20,-.20,-.20',
    '2024,1.25,1.30,1.28,1.30,1.20,1.22,1.25,1.28,1.26,1.30,1.28,1.26,1.28,1.26,1.27,1.26,1.25,1.28',
  ].join('\n');

  const co2Txt = [
    '# NOAA GML Mauna Loa annual mean CO2',
    '1959   315.98   0.12',
    '2024   424.61   0.12',
  ].join('\n');

  const had = parseHadcrut5Csv(hadCsv);
  const gis = parseGistempCsv(gisCsv);
  const co2 = parseNoaaCo2Txt(co2Txt);

  assert.equal(had.length, 5);
  assert.equal(gis.length, 2);
  assert.equal(co2.length, 2);

  const global = assembleGlobalClimateHistory(had, gis, co2);
  assert.equal(global.startYear, 1850);
  assert.equal(global.endYear, 2024);
  assert.equal(global.topWarmestYears[0].year, 2024);
  assert.equal(global.latestCo2Ppm, 424.61);
  assert.equal(global.co21959Ppm, 315.98);
});

test('analyzeLocationHistory computes normals, anomalies, warming trend, and all-time multi-variable records', () => {
  // Synthesize 4 full years (1991, 1992, 2023, 2024) of daily data with clear extremes
  const raw: Era5DailyArrays = {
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

  const years = [
    1991, 1992, 1993, 1994, 1995, 1996, 1997, 1998, 1999, 2000, 2001, 2002,
    2022, 2023, 2024,
  ];
  for (const year of years) {
    const warmShift = year >= 2022 ? 2.2 : 0.0;
    for (let doy = 0; doy < 365; doy++) {
      const dt = new Date(Date.UTC(year, 0, 1 + doy));
      const iso = dt.toISOString().slice(0, 10);
      const seasonal = 12 + 10 * Math.sin(((doy - 105) / 365) * 2 * Math.PI);
      const isHotRecord = year === 2024 && doy === 200;
      const isColdRecord = year === 1991 && doy === 15;
      const isStormRecord = year === 2023 && doy === 300;
      const isSnowRecord = year === 1992 && doy === 20;

      const tMean = isHotRecord ? 33 : isColdRecord ? -14 : seasonal + warmShift;
      const tMax = isHotRecord ? 42.6 : tMean + 5;
      const tMin = isColdRecord ? -19.4 : tMean - 5;

      raw.time.push(iso);
      raw.temperature_2m_mean.push(tMean);
      raw.temperature_2m_max.push(tMax);
      raw.temperature_2m_min.push(tMin);
      raw.precipitation_sum.push(isStormRecord ? 112.5 : 2.0);
      raw.snowfall_sum.push(isSnowRecord ? 34.0 : 0);
      raw.wind_speed_10m_max.push(isStormRecord ? 88 : 22);
      raw.wind_gusts_10m_max.push(isStormRecord ? 148 : 40);
      raw.shortwave_radiation_sum.push(isHotRecord ? 29.8 : 14.0);
      raw.et0_fao_evapotranspiration.push(3.0);
    }
  }

  const res = analyzeLocationHistory(
    { name: 'Lyon', country: 'France', latitude: 45.76, longitude: 4.83 },
    raw
  );

  assert.equal(res.startYear, 1991);
  assert.equal(res.endYear, 2024);
  assert.equal(res.annualSeries.length, 15);
  assert.equal(res.records.hottestDays[0].value, 42.6);
  assert.equal(res.records.coldestDays[0].value, -19.4);
  assert.equal(res.records.wettestDays[0].value, 112.5);
  assert.equal(res.records.windiestDays[0].value, 148);
  assert.equal(res.records.snowiestDays[0].value, 34.0);
  assert.equal(res.records.sunniestDays[0].value, 29.8);
  assert.ok(res.recent5yMeanTempC > res.baseline1991_2020.meanTempC);
  assert.ok(res.warmingPerDecadeC > 0);
  assert.equal(res.recentVsNormal.length, 365);
});

test('parseNasaPowerDailyJson maps daily fields, converts m/s to km/h, and filters -999 fill values', () => {
  const parsed = parseNasaPowerDailyJson({
    properties: {
      parameter: {
        T2M: { '19810101': 4.5, '19810102': -999 },
        T2M_MAX: { '19810101': 8.2, '19810102': -999 },
        T2M_MIN: { '19810101': 1.1, '19810102': -999 },
        PRECTOTCORR: { '19810101': 12.4, '19810102': -999 },
        WS10M_MAX: { '19810101': 10.0, '19810102': -999 },
        ALLSKY_SFC_SW_DWN: { '19810101': 6.8, '19810102': -999 },
      },
    },
  });

  assert.equal(parsed.time.length, 1);
  assert.equal(parsed.time[0], '1981-01-01');
  assert.equal(parsed.temperature_2m_mean[0], 4.5);
  assert.equal(parsed.precipitation_sum[0], 12.4);
  assert.equal(parsed.wind_speed_10m_max[0], 36.0);
  assert.equal(parsed.shortwave_radiation_sum[0], 6.8);
});
