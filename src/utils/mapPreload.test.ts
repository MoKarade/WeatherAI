import test from 'node:test';
import assert from 'node:assert/strict';
import type { RegionalForecastGridResponse } from '../types/weather';
import {
  buildLookaheadStepIndices,
  buildPressureCentersGeoJson,
  buildRainDropsGeoJson,
  buildStormLightningGeoJson,
  buildUnifiedForecastTimeline,
  buildUvSunMarkersGeoJson,
  buildWindArrowsGeoJson,
  computeViewportColorScale,
  computeVisibleTileCoords,
  resolveClosestStepIndex,
  resolveLayerTimestamp,
  tileCoordToEpsg3857Bbox,
} from './mapPreload';

function createMockGlobalGrid(): RegionalForecastGridResponse {
  const times = [
    '2026-11-26T18:00',
    '2026-11-26T21:00',
    '2026-11-27T00:00',
    '2026-11-27T03:00',
  ];

  // Valid 3x4 rectangular planetary grid (row 0 = south 15°N Sahara/Tropics, row 1 = mid 35°N, row 2 = north 55°N Europe)
  const lats = [15, 35, 55];
  const lons = [-90, 0, 90, 180];
  const points = [];

  for (let r = 0; r < lats.length; r++) {
    for (let c = 0; c < lons.length; c++) {
      const lat = lats[r];
      const lon = lons[c];
      const isSahara = r === 0;
      const isEurope = r === 2;
      const isHigh = r === 1 && c === 1;
      const isLow = r === 1 && c === 2;
      points.push({
        latitude: lat,
        longitude: lon,
        temperatures: isSahara
          ? [34 + c, 30 + c, 27 + c, 36 + c]
          : isEurope
            ? [3 + c, 2 + c, 1 + c, 4 + c]
            : [16 + c, 14 + c, 12 + c, 18 + c],
        windSpeeds: [24 + r * 8 + c * 2, 28 + r * 6, 32 + r * 5, 26 + r * 7],
        windDirections: [220 + c * 20, 230 + c * 15, 245 + c * 10, 235 + c * 12],
        windGusts: [40 + r * 10, 44 + r * 8, 48 + r * 8, 42 + r * 9],
        precipitations: isEurope ? [1.2, 2.5, 4.2, 1.8] : isSahara ? [0, 0, 0, 0] : [0.5, 1.1, 2.0, 0.8],
        snowfalls: [0, 0, 0, 0],
        pressures: isHigh
          ? [1028, 1029, 1030, 1027]
          : isLow
            ? [996, 994, 992, 998]
            : [1014, 1013, 1012, 1014],
        cloudCovers: isEurope ? [85, 92, 96, 80] : isSahara ? [5, 0, 5, 0] : [45, 55, 65, 50],
        uvIndices: isSahara ? [9.5, 0, 0, 10.5] : isEurope ? [1.5, 0, 0, 2.0] : [5.5, 0, 0, 6.2],
        capes: isLow ? [850, 1100, 1400, 900] : [40, 60, 80, 50],
        eaqis: isSahara ? [52, 50, 48, 54] : [22, 24, 20, 21],
      });
    }
  }

  return {
    centerLat: 35,
    centerLon: 45,
    spanDeg: 180,
    gridSize: 4,
    rows: lats.length,
    cols: lons.length,
    bounds: { south: 15, north: 55, west: -90, east: 180 },
    times,
    points,
  };
}

test('computeViewportColorScale locks stable gradients on planetary rotation and smoothly adapts at local zoom', () => {
  const grid = createMockGlobalGrid();
  const temps = grid.points.map((p) => p.temperatures[0]);

  // Planetary globe view (zoom 2.0): rotating between Europe and Sahara MUST keep identical stable scale!
  const planetEurope = computeViewportColorScale(
    'temperature',
    'auto',
    grid,
    temps,
    null,
    null,
    { south: 38, north: 65, west: -20, east: 40 },
    'metric',
    false,
    2.0
  );
  const planetSahara = computeViewportColorScale(
    'temperature',
    'auto',
    grid,
    temps,
    null,
    null,
    { south: 5, north: 30, west: -20, east: 40 },
    'metric',
    false,
    2.0
  );
  assert.equal(planetEurope.rangeKey, planetSahara.rangeKey, 'Rotating planet must not shift gradients');
  assert.equal(planetEurope.min, -15);
  assert.equal(planetEurope.max, 40);

  // Regional/local zoom (zoom 7.5): gently adapts contrast toward local zone while keeping physical anchoring
  const europeScale = computeViewportColorScale(
    'temperature',
    'auto',
    grid,
    temps,
    null,
    null,
    { south: 48, north: 60, west: -100, east: 180 },
    'metric',
    false,
    7.5
  );
  const saharaScale = computeViewportColorScale(
    'temperature',
    'auto',
    grid,
    temps,
    null,
    null,
    { south: 10, north: 22, west: -100, east: 180 },
    'metric',
    false,
    7.5
  );
  const fixedScale = computeViewportColorScale(
    'temperature',
    'fixed',
    grid,
    temps,
    null,
    null,
    { south: 48, north: 60, west: -100, east: 180 },
    'metric',
    false,
    7.5
  );

  assert.equal(europeScale.mode, 'auto');
  assert.ok(europeScale.max < saharaScale.max, 'Europe local scale should shift cooler than Sahara');
  assert.ok(saharaScale.min > europeScale.min, 'Sahara local scale should shift warmer than Europe');
  assert.ok(saharaScale.max - saharaScale.min >= 18, 'Keep realistic physical temperature span >= 18°C');
  assert.notEqual(europeScale.rangeKey, saharaScale.rangeKey);

  // Fixed mode keeps global -15..+40 scale even at deep zoom for cross-region comparison
  assert.equal(fixedScale.mode, 'fixed');
  assert.equal(fixedScale.min, -15);
  assert.equal(fixedScale.max, 40);

  // Superposed Wind keeps raster background fully transparent (alpha = 0) so curved streamlines shine cleanly
  const supWind = computeViewportColorScale(
    'wind',
    'auto',
    grid,
    grid.points.map((p) => p.windSpeeds[0]),
    null,
    null,
    { south: 48, north: 60, west: -100, east: 180 },
    'metric',
    true,
    7.5
  );
  assert.equal(supWind.stops[0].rgba[3], 0);
  assert.equal(supWind.stops[1].rgba[3], 0);
});

test('tile preloading helpers compute valid visible Web Mercator tiles, EPSG:3857 BBOX, and cyclic lookahead steps', () => {
  const tiles = computeVisibleTileCoords({ south: 35, north: 58, west: -10, east: 22 }, 4, 16);
  assert.ok(tiles.length >= 2 && tiles.length <= 16);
  for (const t of tiles) {
    assert.equal(t.z, 4);
    const bbox = tileCoordToEpsg3857Bbox(t.z, t.x, t.y);
    const parts = bbox.split(',').map(Number);
    assert.equal(parts.length, 4);
    assert.ok(parts[2] > parts[0], 'maxX > minX');
    assert.ok(parts[3] > parts[1], 'maxY > minY');
  }

  const nextSteps = buildLookaheadStepIndices(38, 40, 4);
  assert.deepEqual(nextSteps, [39, 0, 1, 2]);
});

test('resolveLayerTimestamp always snaps to the nearest published WMS timestamp to prevent 400 errors on 3h horizons', () => {
  const masterIso = '2026-11-26T20:00:00Z';
  const sourceTimes = ['2026-11-26T18:00:00Z', '2026-11-26T21:00:00Z', '2026-11-27T00:00:00Z'];

  // Both Sync ON and OFF snap cleanly to the nearest valid published WMS timestamp (21:00Z)
  assert.equal(resolveLayerTimestamp(masterIso, sourceTimes, true), '2026-11-26T21:00:00Z');
  assert.equal(resolveLayerTimestamp(masterIso, sourceTimes, false), '2026-11-26T21:00:00Z');

  // When no published capabilities exist yet, falls back to master ISO timestamp
  assert.equal(resolveLayerTimestamp(masterIso, [], true), masterIso);
});

test('unified timeline, RK2 curved wind streamlines, raindrops, UV suns, pressure H/L, and CAPE lightning stay synchronized', () => {
  const geometTimesMap = {
    GDPS_15km_AirTemp_2m: {
      times: [
        '2026-11-26T18:00:00Z',
        '2026-11-26T19:00:00Z',
        '2026-11-26T20:00:00Z',
        '2026-11-26T21:00:00Z',
        '2026-11-26T22:00:00Z',
        '2026-11-26T23:00:00Z',
        '2026-11-27T00:00:00Z',
      ],
      stepHours: 1,
    },
    'GDPS_15km_Precip-Accum3h': {
      times: ['2026-11-26T18:00:00Z', '2026-11-26T21:00:00Z', '2026-11-27T00:00:00Z'],
      stepHours: 3,
    },
  };

  const unified = buildUnifiedForecastTimeline(
    geometTimesMap,
    ['GDPS_15km_AirTemp_2m', 'GDPS_15km_Precip-Accum3h'],
    [],
    true
  );
  assert.equal(unified.stepHours, 1);
  assert.equal(unified.times.length, 7);

  const expandedOnly3h = buildUnifiedForecastTimeline(
    geometTimesMap,
    ['GDPS_15km_Precip-Accum3h'],
    []
  );
  assert.equal(expandedOnly3h.stepHours, 1);
  assert.equal(expandedOnly3h.times.length, 7);
  assert.equal(expandedOnly3h.times[1], '2026-11-26T19:00:00Z');

  const grid = createMockGlobalGrid();
  assert.equal(resolveClosestStepIndex('2026-11-27T00:00:00Z', grid.times), 2);

  const bounds = { south: 15, north: 55, west: -60, east: 120 };

  const streamlines = buildWindArrowsGeoJson(grid, null, 2, 3.0, bounds);
  assert.equal(streamlines.type, 'FeatureCollection');
  assert.ok(streamlines.features.length > 10, 'Expected viewport-sampled curved wind streamlines');
  assert.ok(
    streamlines.features[0].geometry.coordinates.length >= 6,
    'Curved RK2 streamlines include multi-segment curve + chevron tip'
  );

  const drops = buildRainDropsGeoJson(grid, null, 2, 3.0, bounds);
  assert.ok(drops.features.length > 0, 'Expected raindrop markers over rainy northern bands');
  assert.equal(drops.features[0].properties.kind, 'raindrop');

  const uvSunsDay = buildUvSunMarkersGeoJson(grid, null, 0, 3.0, bounds);
  assert.ok(uvSunsDay.features.length > 0, 'Expected daytime UV sun markers');
  assert.equal(uvSunsDay.features[0].properties.kind, 'uv-sun');

  const uvSunsNight = buildUvSunMarkersGeoJson(grid, null, 2, 3.0, bounds);
  assert.equal(uvSunsNight.features.length, 0, 'Expected zero UV sun markers at night');

  const pressureCenters = buildPressureCentersGeoJson(grid, null, 2, 2.5);
  const kinds = new Set(pressureCenters.features.map((f) => f.properties.kind));
  assert.ok(kinds.has('pressure-h'), 'Expected High (H) anticyclone marker');
  assert.ok(kinds.has('pressure-l'), 'Expected Low (L) depression marker');

  const lightning = buildStormLightningGeoJson(grid, null, 2, 2.5);
  assert.ok(lightning.features.length >= 1, 'Expected lightning marker for high CAPE cell');
  assert.equal(lightning.features[0].properties.kind, 'lightning');
});
