import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bearingToCompassFr,
  buildPrecipitationMotionVectorsGeoJson,
  classifyPrecipIntensity,
  computeSteeringVelocityKmh,
  projectCoordinateForward,
} from './precipMotionVectors';
import type { RegionalForecastGridResponse } from '../types/weather';

function buildMockGrid(): RegionalForecastGridResponse {
  // 4x4 grid centered over France (45..48°N, 0..3°E)
  const lats = [45, 46, 47, 48];
  const lons = [0, 1, 2, 3];

  const points: RegionalForecastGridResponse['points'] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      // Step 0: strong rain core at (46°N, 1°E) + moderate rain at (47°N, 2°E)
      // Step 1 (+1h): storm cell moved northeast to (47°N, 2°E) & (48°N, 3°E)
      const p0 = r === 1 && c === 1 ? 9.4 : r === 2 && c === 2 ? 2.1 : 0;
      const p1 = r === 2 && c === 2 ? 8.6 : r === 3 && c === 3 ? 2.4 : 0;
      points.push({
        latitude: lats[r],
        longitude: lons[c],
        temperatures: [11, 10],
        windSpeeds: [32, 32],
        windDirections: [225, 225], // SW wind -> pushing toward NE (45°)
        windGusts: [48, 48],
        precipitations: [p0, p1],
        snowfalls: [0, 0],
        pressures: [1006, 1004],
        cloudCovers: [85, 88],
        uvIndices: [1, 1],
        capes: [250, 280],
        eaqis: [24, 24],
      });
    }
  }

  return {
    centerLat: 46.5,
    centerLon: 1.5,
    spanDeg: 4,
    gridSize: 4,
    rows: 4,
    cols: 4,
    scope: 'regional',
    times: ['2026-11-30T12:00:00Z', '2026-11-30T13:00:00Z'],
    bounds: { south: 45, west: 0, north: 48, east: 3 },
    points,
  };
}

test('computeSteeringVelocityKmh steers precipitation downwind with hemispheric Ekman veering', () => {
  // West wind (270°) in NH blows toward East (90°) + 12° veering => ~102° (ESE)
  const { uKmh, vKmh } = computeSteeringVelocityKmh(40, 270, 48);
  assert.ok(uKmh > 45, `Expected strong eastward component > 45 km/h, got ${uKmh}`);
  assert.ok(vKmh < 0, `Expected slight southward veering component in NH, got ${vKmh}`);
});

test('projectCoordinateForward advances coordinates accurately over 30 minutes', () => {
  // Moving due North at 111.32 km/h for 30 minutes => +0.5° latitude
  const next = projectCoordinateForward(45, 2, 0, 111.32, 30);
  assert.ok(Math.abs(next.lat - 45.5) < 0.01, `Expected ~45.5°N, got ${next.lat}`);
  assert.ok(Math.abs(next.lon - 2.0) < 0.01, `Expected ~2.0°E, got ${next.lon}`);
});

test('buildPrecipitationMotionVectorsGeoJson emits 30-min trajectories, arrival heads, and optical-flow refinement', () => {
  const grid = buildMockGrid();
  const res = buildPrecipitationMotionVectorsGeoJson(grid, 0, 7.0);

  assert.ok(res.vectors.length >= 1, 'Expected at least 1 active precipitation motion vector');
  assert.equal(res.lines.features.length, res.vectors.length);
  assert.equal(res.heads.features.length, res.vectors.length);

  const storm = res.vectors[0];
  assert.equal(storm.severity, 'storm');
  assert.equal(storm.severityLabel, 'Orage intense');
  assert.equal(storm.opticalFlowRefined, true, 'Expected optical flow refinement from step t+1h');
  assert.ok(storm.bearingDeg >= 20 && storm.bearingDeg <= 80, `Expected NE movement bearing, got ${storm.bearingDeg}°`);
  assert.equal(bearingToCompassFr(45), 'NE');
  assert.ok(storm.displacementKm30m > 10 && storm.displacementKm30m < 80);
  assert.ok(storm.destLat > storm.originLat, 'Expected northward displacement over 30 min');
  assert.ok(storm.destLon > storm.originLon, 'Expected eastward displacement over 30 min');

  const lineCoords = res.lines.features[0].geometry.coordinates;
  assert.equal(lineCoords.length, 3, 'Trajectory line must include origin, +15m mid-point, and +30m arrival');
});

test('buildPrecipitationMotionVectorsGeoJson returns empty FeatureCollections on dry grids', () => {
  const dry = buildMockGrid();
  for (const pt of dry.points) {
    pt.precipitations = [0, 0];
  }
  const res = buildPrecipitationMotionVectorsGeoJson(dry, 0, 6.5);
  assert.equal(res.vectors.length, 0);
  assert.equal(res.lines.features.length, 0);
  assert.equal(res.heads.features.length, 0);
});

test('classifyPrecipIntensity maps rainfall rates to distinct radar severity tiers', () => {
  assert.equal(classifyPrecipIntensity(0.3).severity, 'light');
  assert.equal(classifyPrecipIntensity(1.5).severity, 'moderate');
  assert.equal(classifyPrecipIntensity(4.5).severity, 'heavy');
  assert.equal(classifyPrecipIntensity(12.0).severity, 'storm');
});
