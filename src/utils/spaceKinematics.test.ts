import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnimatedAuroralCurtainsGeoJson,
  buildGuidedSpaceTourStops,
  buildKineticSpaceOverlayGeoJson,
  sampleMultiLineTrackAtFraction,
} from './spaceKinematics';
import type { SpaceWeatherData } from '../types/weather';

const sampleSpaceWeather: SpaceWeatherData = {
  available: true,
  observedAt: '2026-11-28T15:00:00Z',
  kpIndex: 4.3,
  kpStatus: 'Actif',
  geomagneticScale: 'G1',
  solarRadiationScale: 'S0',
  radioBlackoutScale: 'R0',
  solarWindSpeedKms: 565,
  solarWindDensity: 6.4,
  bzGsmNt: -5.2,
  btNt: 8.1,
  f107Flux: 148,
  auroraOvalLatitudeDeg: 56.5,
  kpForecast: [],
  latestFlares: [],
  recentAlerts: [],
  iss: {
    latitude: 38.5,
    longitude: 12.4,
    altitudeKm: 418,
    velocityKmh: 27590,
    visibility: 'daylight',
    footprintKm: 4510,
    timestampUtc: '2026-11-28T15:00:00Z',
    groundTrack: [
      [
        [-25, 12],
        [-5, 26],
        [12.4, 38.5],
        [34, 48],
        [62, 51],
      ],
    ],
  },
  nearEarthAsteroids: [
    {
      id: 'neo-2026-wk3',
      name: '2026 WK3',
      closeApproachUtc: '2026-11-28T20:15:00Z',
      distanceLd: 1.48,
      distanceKm: 568900,
      velocityKms: 9.4,
      estimatedDiameterM: 18,
      absoluteMagnitudeH: 26.2,
      isPotentiallyHazardous: false,
      subEarthLat: -4.2,
      subEarthLon: 3.8,
      trajectoryArc: [
        [
          [-38, -24],
          [-16, -14],
          [3.8, -4.2],
          [24, 6],
          [46, 17],
        ],
      ],
    },
  ],
  fireballs: [
    {
      id: 'fb-1',
      dateUtc: '2026-11-25T08:12:00Z',
      latitude: 21.4,
      longitude: -64.2,
      altitudeKm: 31.5,
      velocityKms: 18.2,
      energyKt: 0.42,
    },
  ],
  meteorShowers: [
    {
      id: 'leonids',
      name: 'Léonides',
      peakDateLabel: '17–18 nov.',
      zhr: 15,
      velocityKms: 71,
      parentBody: '55P/Tempel-Tuttle',
      radiantLat: 22,
      radiantLon: -45,
      activeNow: true,
    },
  ],
  cmeEvents: [],
};

test('sampleMultiLineTrackAtFraction interpolates smoothly and stays antimeridian-safe', () => {
  const track: Array<Array<[number, number]>> = [
    [
      [165, 10],
      [178, 18],
    ],
    [
      [-178, 22],
      [-160, 30],
    ],
  ];

  const mid = sampleMultiLineTrackAtFraction(track, 0.5, 0.35);
  assert.ok(mid.head !== null);
  assert.ok(mid.head[0] >= -180 && mid.head[0] <= 180);
  assert.ok(mid.head[1] >= -90 && mid.head[1] <= 90);
  for (const seg of mid.wakeSegments) {
    for (let i = 1; i < seg.length; i++) {
      assert.ok(
        Math.abs(seg[i][0] - seg[i - 1][0]) <= 170,
        'wake segment should never jump across the antimeridian'
      );
    }
  }
});

test('buildAnimatedAuroralCurtainsGeoJson emits 6 undulating North & South bands whose coordinates evolve with phaseRad', () => {
  const frame0 = buildAnimatedAuroralCurtainsGeoJson(4.5, -5.0, 15, 0);
  const frame1 = buildAnimatedAuroralCurtainsGeoJson(4.5, -5.0, 15, 1.3);

  assert.equal(frame0.features.length, 6);
  assert.equal(frame1.features.length, 6);

  const f0Lat = frame0.features[1].geometry.coordinates[0][12][1];
  const f1Lat = frame1.features[1].geometry.coordinates[0][12][1];
  assert.notEqual(f0Lat, f1Lat, 'auroral curtain latitude should undulate smoothly over phase');
});

test('buildKineticSpaceOverlayGeoJson produces ISS wake, anchored asteroid marker, bolide shockwave, and meteor streaks', () => {
  const k0 = buildKineticSpaceOverlayGeoJson(sampleSpaceWeather, 0.4);
  const k1 = buildKineticSpaceOverlayGeoJson(sampleSpaceWeather, 2.9);

  assert.ok(k0.trails.features.some((f) => f.properties.kind === 'iss-wake'));
  assert.ok(k0.trails.features.some((f) => f.properties.kind === 'bolide-shockwave'));
  assert.ok(k0.trails.features.some((f) => f.properties.kind === 'meteor-streak'));
  assert.ok(k0.tracers.features.some((f) => f.properties.kind === 'asteroid-tracer'));

  const neo0 = k0.tracers.features.find((f) => f.properties.kind === 'asteroid-tracer');
  const neo1 = k1.tracers.features.find((f) => f.properties.kind === 'asteroid-tracer');
  assert.ok(neo0 && neo1);
  assert.deepEqual(
    neo0.geometry.coordinates,
    neo1.geometry.coordinates,
    'asteroid tracer should remain anchored at real sub-Earth position without fake looping'
  );
});

test('buildGuidedSpaceTourStops builds ordered 3D camera tour stops including ISS, asteroid, aurora, and user location', () => {
  const stops = buildGuidedSpaceTourStops(sampleSpaceWeather, {
    name: 'Lyon',
    country: 'France',
    latitude: 45.76,
    longitude: 4.84,
  });

  assert.equal(stops.length, 5);
  assert.equal(stops[0].stepNumber, 1);
  assert.equal(stops[4].stepNumber, 5);
  assert.ok(stops.some((s) => s.id === 'iss-live-orbit'));
  assert.ok(stops.some((s) => s.id === 'closest-asteroid'));
  assert.ok(stops[4].title.includes('Lyon'));
});
