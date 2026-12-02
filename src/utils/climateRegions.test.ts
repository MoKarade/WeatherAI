import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIMATE_CONTINENTS,
  CLIMATE_COUNTRIES,
  aggregateRegionDailyArrays,
  findClimateTerritory,
} from './climateRegions';
import {
  parseGeometCapabilitiesTimes,
  selectActiveForecastTimeline,
} from '../server/geometService';
import {
  GEOMET_WMS_LAYERS,
  buildCachedGeometProxyTileUrl,
  resolveClosestPublishedTime,
} from './mapHeatmap';

test('climate territory catalog provides continents and countries with valid coordinates', () => {
  assert.ok(CLIMATE_CONTINENTS.length >= 7);
  assert.ok(CLIMATE_COUNTRIES.length >= 12);
  const europe = findClimateTerritory('europe');
  assert.ok(europe);
  assert.equal(europe.kind, 'continent');
  assert.ok(europe.points.length >= 4);
  const quebec = findClimateTerritory('quebec');
  assert.ok(quebec);
  assert.equal(quebec.kind, 'country');
});

test('aggregateRegionDailyArrays computes spatial average and preserves regional extremes', () => {
  const stationA = {
    time: ['2025-07-01', '2025-07-02'],
    temperature_2m_mean: [20, 22],
    temperature_2m_max: [28, 30],
    temperature_2m_min: [12, 14],
    precipitation_sum: [0, 10],
    snowfall_sum: [0, 0],
    wind_speed_10m_max: [20, 35],
    wind_gusts_10m_max: [40, 65],
    shortwave_radiation_sum: [24, 18],
    et0_fao_evapotranspiration: [5, 4],
  };
  const stationB = {
    time: ['2025-07-01', '2025-07-02'],
    temperature_2m_mean: [30, 26],
    temperature_2m_max: [38, 34],
    temperature_2m_min: [18, 16],
    precipitation_sum: [4, 2],
    snowfall_sum: [0, 0],
    wind_speed_10m_max: [15, 50],
    wind_gusts_10m_max: [30, 90],
    shortwave_radiation_sum: [28, 22],
    et0_fao_evapotranspiration: [7, 6],
  };

  const composite = aggregateRegionDailyArrays([stationA, stationB]);
  assert.deepEqual(composite.time, ['2025-07-01', '2025-07-02']);
  assert.deepEqual(composite.temperature_2m_mean, [25, 24]);
  assert.deepEqual(composite.temperature_2m_max, [38, 34]);
  assert.deepEqual(composite.temperature_2m_min, [12, 14]);
  assert.deepEqual(composite.precipitation_sum, [2, 6]);
  assert.deepEqual(composite.wind_gusts_10m_max, [40, 90]);
});

test('parseGeometCapabilitiesTimes parses comma list & interval and selects active timeline', () => {
  const xml = `
    <Layer>
      <Dimension name="time" units="ISO8601" default="2026-11-26T18:00:00Z">2026-11-26T15:00:00Z,2026-11-26T18:00:00Z,2026-11-26T21:00:00Z,2026-11-27T00:00:00Z</Dimension>
    </Layer>
  `;
  const parsed = parseGeometCapabilitiesTimes(xml);
  assert.equal(parsed.defaultTime, '2026-11-26T18:00:00Z');
  assert.equal(parsed.times.length, 4);

  const selected = selectActiveForecastTimeline(parsed.times, parsed.defaultTime);
  assert.equal(selected.times[0], '2026-11-26T18:00:00Z');
  assert.equal(selected.stepHours, 3);

  const proxyUrl = buildCachedGeometProxyTileUrl('GDPS_15km_Precip-Accum3h', '2026-11-26T18:00:00Z', 512);
  assert.ok(proxyUrl.startsWith('/api/weather/wms-tile?'));
  assert.ok(proxyUrl.includes('size=512'));
  assert.ok(proxyUrl.includes('{bbox-epsg-3857}'));
});

test('calibrated GeoMet styles prevent +10C red shift and resolveClosestPublishedTime syncs 1h and 3h overlays', () => {
  assert.equal(GEOMET_WMS_LAYERS.temperature?.style, 'TEMPSUMMER-LINEAR');
  assert.equal(GEOMET_WMS_LAYERS.uv?.wmsLayer, 'GDPS_15km_UVIndex');
  assert.equal(GEOMET_WMS_LAYERS.uv?.style, 'UVIndex_0to16_Dis');

  const tempUrl = buildCachedGeometProxyTileUrl(
    'GDPS_15km_AirTemp_2m',
    '2026-11-26T19:00:00Z',
    512,
    GEOMET_WMS_LAYERS.temperature?.style
  );
  assert.ok(tempUrl.includes('style=TEMPSUMMER-LINEAR'));

  const precipTimes = [
    '2026-11-26T18:00:00Z',
    '2026-11-26T21:00:00Z',
    '2026-11-27T00:00:00Z',
  ];
  assert.equal(resolveClosestPublishedTime('2026-11-26T19:00:00Z', precipTimes), '2026-11-26T18:00:00Z');
  assert.equal(resolveClosestPublishedTime('2026-11-26T20:00:00Z', precipTimes), '2026-11-26T21:00:00Z');
});

