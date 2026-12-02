import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIssGroundTrack,
  computeActiveMeteorShowers,
  estimateAsteroidDiameterMeters,
  parseCneosCadPayload,
  parseCneosFireballPayload,
  splitAntimeridianTrack,
} from './spaceCatalogService';

test('splitAntimeridianTrack splits across the ±180° dateline without wrap streaks', () => {
  const track: Array<[number, number]> = [
    [170, 20],
    [178, 24],
    [-176, 28],
    [-168, 31],
  ];
  const segments = splitAntimeridianTrack(track);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].length, 2);
  assert.equal(segments[1].length, 2);
});

test('parseCneosCadPayload parses NASA JPL CAD rows into sorted NearEarthAsteroids', () => {
  const sample = {
    fields: ['des', 'orbit_id', 'jd', 'cd', 'dist', 'dist_min', 'dist_max', 'v_rel', 'v_inf', 't_sigma_f', 'h', 'fullname'],
    data: [
      ['2026 AB1', '12', '2461373.5', '2026-Nov-29 14:30', '0.012', '0.011', '0.013', '14.6', '14.5', '00:02', '21.4', '(2026 AB1)'],
      ['2026 XY9', '4', '2461374.1', '2026-Nov-30 03:15', '0.0035', '0.0034', '0.0036', '9.2', '9.1', '00:05', '26.1', '(2026 XY9)'],
    ],
  };

  const parsed = parseCneosCadPayload(sample);
  assert.equal(parsed.length, 2);
  // Sorted closest first (0.0035 AU < 0.012 AU)
  assert.equal(parsed[0].name, '2026 XY9');
  assert.ok(parsed[0].distanceLd > 1.2 && parsed[0].distanceLd < 1.5);
  assert.equal(parsed[0].isPotentiallyHazardous, false);
  // Second has H=21.4 <= 22 and dist=0.012 <= 0.05 -> PHA true!
  assert.equal(parsed[1].isPotentiallyHazardous, true);
  assert.ok(parsed[1].estimatedDiameterM > 140);
  assert.ok(parsed[1].trajectoryArc.length >= 1);
});

test('parseCneosFireballPayload parses signed GPS coordinates and kiloton impact energy', () => {
  const sample = {
    fields: ['date', 'energy', 'impact-e', 'lat', 'lat-dir', 'lon', 'lon-dir', 'alt', 'vel'],
    data: [
      ['2026-11-20 08:42:11', '18.4', '0.52', '34.5', 'S', '118.2', 'W', '29.4', '19.3'],
    ],
  };

  const parsed = parseCneosFireballPayload(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].latitude, -34.5);
  assert.equal(parsed[0].longitude, -118.2);
  assert.equal(parsed[0].energyKt, 0.52);
  assert.equal(parsed[0].altitudeKm, 29.4);
});

test('buildIssGroundTrack and computeActiveMeteorShowers return valid globe coordinates', () => {
  const track = buildIssGroundTrack(48.85, 2.35, true);
  assert.ok(track.length >= 1);
  for (const seg of track) {
    for (const [lon, lat] of seg) {
      assert.ok(lon >= -180 && lon <= 180);
      assert.ok(lat >= -53 && lat <= 53);
    }
  }

  const showers = computeActiveMeteorShowers(Date.UTC(2026, 10, 28, 22, 0, 0));
  assert.ok(showers.length >= 2);
  assert.ok(estimateAsteroidDiameterMeters(22) > 100);
});
