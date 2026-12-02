import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComprehensiveSpaceGlobeGeoJson,
  computeOrbitalVisibility,
  computePersonalEarthSpaceImpact,
  computeSolarElevationDeg,
  computeSubsolarPoint,
} from './orbitalSpace';
import type { SpaceWeatherData } from '../types/weather';

const MOCK_SPACE: SpaceWeatherData = {
  available: true,
  observedAt: '2026-11-28T20:00:00Z',
  kpIndex: 5.3,
  kpStatus: 'Tempête mineure (G1)',
  solarWindSpeedKms: 540,
  solarWindDensity: 8.4,
  bzGsmNt: -6.2,
  btNt: 9.5,
  f107Flux: 162,
  auroraOvalLatitudeDeg: 56,
  geomagneticScale: 'G1',
  radioBlackoutScale: 'R1',
  solarRadiationScale: 'S0',
  latestFlares: [
    {
      classType: 'M2.4',
      beginTime: '2026-11-28T18:10:00Z',
      peakTime: '2026-11-28T18:24:00Z',
      endTime: '2026-11-28T18:40:00Z',
      sourceLocation: 'N14W22',
    },
  ],
  iss: {
    latitude: 47.5,
    longitude: 4.2,
    altitudeKm: 419,
    velocityKmh: 27580,
    visibility: 'daylight',
    footprintKm: 4520,
    timestampUtc: '2026-11-28T20:00:00Z',
    groundTrack: [
      [
        [-10, 40],
        [4.2, 47.5],
        [22, 51.2],
      ],
    ],
  },
  nearEarthAsteroids: [
    {
      id: 'neo-2026-VX3',
      name: '2026 VX3',
      closeApproachUtc: '2026-11-29T05:00:00Z',
      distanceLd: 1.75,
      distanceKm: 672700,
      velocityKms: 12.1,
      estimatedDiameterM: 32,
      absoluteMagnitudeH: 25.1,
      isPotentiallyHazardous: false,
      subEarthLat: 18.4,
      subEarthLon: -34.2,
      trajectoryArc: [
        [
          [-60, 8],
          [-34.2, 18.4],
          [-5, 26],
        ],
      ],
    },
  ],
  fireballs: [
    {
      id: 'bolide-1',
      dateUtc: '2026-11-25T11:20:00Z',
      latitude: 38.2,
      longitude: 15.4,
      energyKt: 0.38,
      altitudeKm: 31.2,
      velocityKms: 17.8,
    },
  ],
  meteorShowers: [
    {
      id: 'geminids',
      name: 'Géminides',
      peakDateLabel: '13–14 déc.',
      zhr: 120,
      velocityKms: 35,
      radiantLat: 33,
      radiantLon: 18,
      parentBody: '3200 Phaéton',
      activeNow: true,
    },
  ],
};

test('buildComprehensiveSpaceGlobeGeoJson emits tracks, zones, and points for all spatial phenomena', () => {
  const subsolar = computeSubsolarPoint('2026-11-28T20:00:00Z');
  const geo = buildComprehensiveSpaceGlobeGeoJson(subsolar, MOCK_SPACE);

  const kinds = new Set(geo.points.features.map((f) => f.properties.kind));
  assert.ok(kinds.has('asteroid'));
  assert.ok(kinds.has('iss'));
  assert.ok(kinds.has('fireball'));
  assert.ok(kinds.has('meteor'));
  assert.ok(kinds.has('aurora'));
  assert.ok(kinds.has('solar'));
  assert.ok(kinds.has('saa'));

  const trackKinds = new Set(geo.tracks.features.map((f) => f.properties.kind));
  assert.ok(trackKinds.has('aurora-viewline'));
  assert.ok(trackKinds.has('iss-footprint'));
  assert.equal(trackKinds.has('bolide-track'), false, 'Bolide trajectories are rendered dynamically in 3D on hover, never as static ground arrows');
  assert.equal(trackKinds.has('asteroid-track'), false, 'Asteroid trajectories must be rendered in 3D space, not flat on the surface');
  assert.equal(trackKinds.has('iss-track'), false, 'ISS orbit must be rendered in 3D space, not flat on the surface');
});

test('computePersonalEarthSpaceImpact combines ISS pass, cloud cover, aurora, and asteroid safety', () => {
  const impact = computePersonalEarthSpaceImpact(
    MOCK_SPACE,
    { name: 'Paris', latitude: 48.85, longitude: 2.35 },
    { lat: 48.85, lon: 2.35 },
    82,
    1.2
  );

  assert.equal(impact.referenceName, 'Paris');
  assert.equal(impact.issProximity.inFootprintNow, true);
  assert.ok((impact.issProximity.distanceKm ?? 9999) < 400);
  assert.equal(impact.skyObservation.cloudCoverPct, 82);
  assert.equal(impact.skyObservation.skyClearEnough, false);
  assert.equal(impact.asteroidSafety.closestName, '2026 VX3');
  assert.equal(impact.dailyTechImpacts.length, 4);
});

test('computeOrbitalVisibility keeps space visible across zooms when keepSpaceAlwaysVisible is true', () => {
  const zoomedIn = computeOrbitalVisibility(6.5, true, true);
  assert.equal(zoomedIn.isOrbitalMode, true);
  const flatMap = computeOrbitalVisibility(3.0, false, true);
  assert.equal(flatMap.isOrbitalMode, false);
});

test('computeSubsolarPoint and computeSolarElevationDeg match real astronomical sunset in Paris on Dec 2', () => {
  // Dec 2: solar declination ~ -22.0°, EoT ~ +10.5 min; Paris (48.85°N, 2.35°E) sunset is ~15:54 UTC
  const dec2Noon = computeSubsolarPoint('2026-12-02T12:00:00Z');
  assert.ok(dec2Noon.lat < -21.5 && dec2Noon.lat > -22.5, `Dec 2 declination expected ~-22°, got ${dec2Noon.lat}`);
  assert.ok(dec2Noon.lon < -1.5 && dec2Noon.lon > -3.5, `Dec 2 12:00 UTC subsolar lon expected ~-2.6° (EoT +10.5m), got ${dec2Noon.lon}`);

  const paris1500 = computeSolarElevationDeg(48.85, 2.35, computeSubsolarPoint('2026-12-02T15:00:00Z'));
  const paris1554 = computeSolarElevationDeg(48.85, 2.35, computeSubsolarPoint('2026-12-02T15:54:00Z'));
  const paris1800 = computeSolarElevationDeg(48.85, 2.35, computeSubsolarPoint('2026-12-02T18:00:00Z'));

  assert.ok(paris1500 > 4 && paris1500 < 10, `Paris at 15:00 UTC Dec 2 must still be sunlit (+5°..+9°), got ${paris1500.toFixed(2)}°`);
  assert.ok(Math.abs(paris1554) < 1.5, `Paris at 15:54 UTC Dec 2 must be right at sunset (~0°), got ${paris1554.toFixed(2)}°`);
  assert.ok(paris1800 < -17, `Paris at 18:00 UTC Dec 2 must be full astronomical night (<-17°), got ${paris1800.toFixed(2)}°`);

  // June 21 summer solstice: solar declination ~ +23.4°, Paris at 18:00 UTC is still bright daylight (>15°)
  const jun21 = computeSubsolarPoint('2026-06-21T18:00:00Z');
  assert.ok(jun21.lat > 23.1 && jun21.lat < 23.6);
  const parisSummer1800 = computeSolarElevationDeg(48.85, 2.35, jun21);
  assert.ok(parisSummer1800 > 15, `Paris at 18:00 UTC Jun 21 must be bright daylight (>15°), got ${parisSummer1800.toFixed(2)}°`);
});
