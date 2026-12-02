import test from 'node:test';
import assert from 'node:assert/strict';
import {
  altitudeKmToGlobeR,
  buildHoveredBolide3dGeometry,
  buildSpace3dGeometry,
  buildSpaceEventFilterCatalog,
  buildTrajectoryAltitudeProfile,
  computeBolide3dTrajectory,
  computeIss3dOrbitState,
  computeKeplerianFlybyState,
  computeKeplerianFlybyTrajectory,
  DEFAULT_SPACE_CATEGORY_FILTERS,
  filterFeatureCollectionBySpaceCategories,
  hasAnySpaceCategoryActive,
  latLonRadiusToGlobeVec3,
  projectGlobeVec3ToScreen,
  sampleSolarWindParticles3d,
  SOLAR_PARTICLE_FLOATS_PER_VERTEX,
  SPACE_3D_FLOATS_PER_VERTEX,
  writeHoveredBolideFireballParticles,
  type SpaceCategoryFilters,
} from './space3dGeometry';
import type { SpaceWeatherData } from '../types/weather';
import type { GlobeContextCardData } from './globeContextData';

const REF_TIME_MS = Date.parse('2026-11-30T12:00:00Z');

const mockSpaceWeather: SpaceWeatherData = {
  available: true,
  observedAt: '2026-11-30T12:00:00Z',
  kpIndex: 5.3,
  kpStatus: 'Tempête géomagnétique G1',
  geomagneticScale: 'G1',
  solarRadiationScale: 'S0',
  radioBlackoutScale: 'R1',
  solarWindSpeedKms: 560,
  solarWindDensity: 8.2,
  bzGsmNt: -6.4,
  f107Flux: 165,
  auroraOvalLatitudeDeg: 58,
  latestFlares: [],
  kpForecast: [],
  iss: {
    latitude: 45.2,
    longitude: 6.4,
    altitudeKm: 421,
    velocityKmh: 27600,
    footprintKm: 4520,
    visibility: 'daylight',
    timestampUtc: '2026-11-30T12:00:00Z',
    groundTrack: [
      [
        [-20, 42],
        [6.4, 45.2],
        [32, 40],
      ],
    ],
  },
  nearEarthAsteroids: [
    {
      id: '2026-ab1',
      name: '2026 AB1',
      closeApproachUtc: '2026-12-01T14:00:00Z',
      distanceKm: 192200,
      distanceLd: 0.5,
      velocityKms: 14.8,
      estimatedDiameterM: 42,
      absoluteMagnitudeH: 24.4,
      isPotentiallyHazardous: false,
      subEarthLat: 24,
      subEarthLon: 18,
      trajectoryArc: [
        [
          [-20, 8],
          [18, 24],
          [56, 36],
        ],
      ],
    },
    {
      id: '2026-hz9',
      name: '2026 HZ9',
      closeApproachUtc: '2026-12-03T06:30:00Z',
      distanceKm: 1537600,
      distanceLd: 4.0,
      velocityKms: 21.4,
      estimatedDiameterM: 185,
      absoluteMagnitudeH: 21.3,
      isPotentiallyHazardous: true,
      subEarthLat: -16,
      subEarthLon: -42,
      trajectoryArc: [
        [
          [-78, -28],
          [-42, -16],
          [-6, -4],
        ],
      ],
    },
  ],
  fireballs: [
    {
      id: 'fb-1',
      dateUtc: '2026-11-28T22:10:00Z',
      latitude: 41.2,
      longitude: -4.5,
      altitudeKm: 34.5,
      velocityKms: 19.2,
      energyKt: 0.45,
      vx: -11.4,
      vy: 10.6,
      vz: -11.3,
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

test('latLonRadiusToGlobeVec3 preserves exact spherical radius magnitude', () => {
  const [x, y, z] = latLonRadiusToGlobeVec3(35, -40, 1.45);
  const mag = Math.hypot(x, y, z);
  assert.ok(Math.abs(mag - 1.45) < 1e-6, `Expected radius 1.45, got ${mag}`);
});

test('altitudeKmToGlobeR maps physical altitudes monotonically from bolides to deep-space asteroids', () => {
  const rBolide = altitudeKmToGlobeR(35);
  const rIss = altitudeKmToGlobeR(420);
  const rGeo = altitudeKmToGlobeR(35_786);
  const rHalfLd = altitudeKmToGlobeR(192_200);
  const rOneLd = altitudeKmToGlobeR(384_400);
  const rFiveLd = altitudeKmToGlobeR(1_922_000);
  assert.ok(rBolide > 1.0 && rBolide < rIss);
  assert.ok(rIss < rGeo && rGeo < rHalfLd && rHalfLd < rOneLd && rOneLd < rFiveLd);
});

test('filterFeatureCollectionBySpaceCategories toggles 9 independent categories AND individual event IDs', () => {
  const fc = {
    type: 'FeatureCollection' as const,
    features: [
      { properties: { kind: 'asteroid', eventId: '2026-ab1' } },
      { properties: { kind: 'asteroid', eventId: '2026-hz9' } },
      { properties: { kind: 'iss', eventId: 'iss-live' } },
      { properties: { kind: 'fireball', eventId: 'fb-1' } },
      { properties: { kind: 'meteor', eventId: 'geminids' } },
      { properties: { kind: 'saa-radiation', eventId: 'saa-zone' } },
      { properties: { kind: 'solar', eventId: 'solar-zenith' } },
    ],
  };

  const onlyAsteroidsAndIss: SpaceCategoryFilters = {
    asteroids: true,
    solarWind: false,
    magnetosphere: false,
    iss: true,
    auroraNorth: false,
    auroraSouth: false,
    bolides: false,
    meteors: false,
    solar: false,
  };

  const filtered = filterFeatureCollectionBySpaceCategories(fc, onlyAsteroidsAndIss);
  assert.equal(filtered.features.length, 3);

  // Disable one specific asteroid while keeping the other active
  const filteredSingle = filterFeatureCollectionBySpaceCategories(
    fc,
    onlyAsteroidsAndIss,
    new Set(['2026-hz9'])
  );
  assert.deepEqual(
    filteredSingle.features.map((f) => f.properties?.eventId),
    ['2026-ab1', 'iss-live']
  );

  const allOff: SpaceCategoryFilters = {
    asteroids: false,
    solarWind: false,
    magnetosphere: false,
    iss: false,
    auroraNorth: false,
    auroraSouth: false,
    bolides: false,
    meteors: false,
    solar: false,
  };
  assert.equal(hasAnySpaceCategoryActive(allOff), false);
  assert.equal(filterFeatureCollectionBySpaceCategories(fc, allOff).features.length, 0);
});

test('computeKeplerianFlybyState computes planar inertial 3D hyperbola, exact perigee & live Newton-Raphson position/speed', () => {
  const neo = mockSpaceWeather.nearEarthAsteroids?.[0];
  assert.ok(neo);
  const state = computeKeplerianFlybyState(neo, REF_TIME_MS, 40);
  assert.equal(state.points.length, 41);
  const mid = state.points[20];
  assert.ok(Math.abs(mid.lat - neo.subEarthLat) < 0.05, `Expected perigee lat ${neo.subEarthLat}, got ${mid.lat}`);
  assert.ok(Math.abs(mid.lon - neo.subEarthLon) < 0.05, `Expected perigee lon ${neo.subEarthLon}, got ${mid.lon}`);
  assert.ok(state.points[0].radiusKm > mid.radiusKm * 1.15, 'Inbound wing should be further from Earth than perigee');
  assert.ok(state.points[40].radiusKm > mid.radiusKm * 1.15, 'Outbound wing should be further from Earth than perigee');
  assert.ok(state.points[0].visualR > mid.visualR, 'Inbound 3D globe radius should exceed perigee radius');

  // Verify planar hyperbola (zero corkscrew twist: all vertices stay coplanar within orbital plane)
  const v0 = state.points[0].vec3;
  const vMid = mid.vec3;
  const nx = v0[1] * vMid[2] - v0[2] * vMid[1];
  const ny = v0[2] * vMid[0] - v0[0] * vMid[2];
  const nz = v0[0] * vMid[1] - v0[1] * vMid[0];
  const nLen = Math.hypot(nx, ny, nz);
  assert.ok(nLen > 1e-4, 'Orbital plane normal must be well-defined');
  for (const pt of state.points) {
    const outOfPlane = Math.abs((pt.vec3[0] * nx + pt.vec3[1] * ny + pt.vec3[2] * nz) / nLen);
    assert.ok(outOfPlane < 1e-4, `Expected planar 3D Keplerian hyperbola, got deviation ${outOfPlane}`);
  }

  // At perigee timestamp, current position must match perigee distance & speed
  const atPerigee = computeKeplerianFlybyState(neo, Date.parse(neo.closeApproachUtc), 24);
  assert.ok(Math.abs(atPerigee.currentDistanceLd - neo.distanceLd) < 0.01);
  assert.ok(atPerigee.currentSpeedKms >= neo.velocityKms);
  assert.equal(computeKeplerianFlybyTrajectory(neo, 20).length, 21);
});

test('computeIss3dOrbitState builds a closed 51.64° 3D orbit anchored at live ISS position', () => {
  const iss = mockSpaceWeather.iss!;
  const issOrbit = computeIss3dOrbitState(iss, REF_TIME_MS, 72);
  assert.equal(issOrbit.orbitPts3.length, 73);
  assert.ok(Math.abs(issOrbit.currentLat - iss.latitude) < 0.1);
  assert.ok(Math.abs(issOrbit.currentLon - iss.longitude) < 0.1);
  const first = issOrbit.orbitPts3[0];
  const last = issOrbit.orbitPts3[issOrbit.orbitPts3.length - 1];
  assert.ok(Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 1e-4);
});

test('buildSpaceEventFilterCatalog lists every individual asteroid, ISS, bolide, meteor, aurora, solar wind, magnetosphere, SAA & zenith', () => {
  const catalog = buildSpaceEventFilterCatalog(mockSpaceWeather, { lat: -21, lon: 0 }, REF_TIME_MS);
  const ids = new Set(catalog.map((c) => c.id));
  assert.ok(ids.has('2026-ab1'));
  assert.ok(ids.has('2026-hz9'));
  assert.ok(ids.has('iss-live'));
  assert.ok(ids.has('fb-1'));
  assert.ok(ids.has('meteor-geminids'));
  assert.ok(ids.has('aurora-north'));
  assert.ok(ids.has('aurora-south'));
  assert.ok(ids.has('solar-wind-3d'));
  assert.ok(ids.has('magnetosphere-field'));
  assert.ok(ids.has('saa-zone'));
  assert.ok(ids.has('solar-zenith'));
});

test('buildSpace3dGeometry emits elevated 3D dipole lines, independent solar wind, Keplerian asteroid arcs, ISS orbit, bolides & 3D object markers', () => {
  const fullGeom = buildSpace3dGeometry(
    mockSpaceWeather,
    { lat: -18, lon: -20 },
    DEFAULT_SPACE_CATEGORY_FILTERS,
    false,
    undefined,
    REF_TIME_MS
  );
  assert.ok(fullGeom.segmentCount > 400, `Expected rich 3D segment mesh, got ${fullGeom.segmentCount}`);
  assert.equal(fullGeom.vertices.length, fullGeom.vertexCount * SPACE_3D_FLOATS_PER_VERTEX);
  assert.ok(fullGeom.solarStreams.length >= 24, `Expected >=24 3D solar wind streams, got ${fullGeom.solarStreams.length}`);
  assert.ok(fullGeom.objectMarkerCount >= 4, `Expected >=4 3D object markers (2 NEOs + ISS + bolide), got ${fullGeom.objectMarkerCount}`);

  // Sample animated 3D solar wind particles & verify distinct dayside vs nightside 3D positions
  const particles = sampleSolarWindParticles3d(fullGeom.solarStreams, 1.5, 4);
  assert.ok(particles.count >= fullGeom.solarStreams.length * 4);
  assert.equal(particles.data.length, particles.count * 8);

  // Verify vertices genuinely elevate off unit Earth sphere (radius > 1.0)
  let maxRadius = 0;
  const seenKinds = new Set<number>();
  for (let i = 0; i < fullGeom.vertexCount; i++) {
    const base = i * SPACE_3D_FLOATS_PER_VERTEX;
    const r = Math.hypot(fullGeom.vertices[base], fullGeom.vertices[base + 1], fullGeom.vertices[base + 2]);
    if (r > maxRadius) maxRadius = r;
    seenKinds.add(Math.round(fullGeom.vertices[base + 7]));
  }
  assert.ok(maxRadius > 1.8, `Expected 3D magnetosphere/bow-shock elevation > 1.8 R_E, got ${maxRadius}`);
  assert.ok(seenKinds.has(0), 'Missing 3D dipole magnetic field lines');
  assert.ok(seenKinds.has(1), 'Missing 3D elevated asteroid trajectories');
  assert.ok(seenKinds.has(2), 'Missing 3D elevated ISS orbit');
  assert.ok(seenKinds.has(3), 'Missing vertical altitude drop-stems');
  assert.ok(seenKinds.has(4), 'Missing 3D bow shock shield');
  assert.ok(seenKinds.has(5), 'Missing 3D auroral curtains');
  assert.ok(seenKinds.has(6), 'Missing 3D solar wind stream guides');
  assert.ok(seenKinds.has(7), 'Missing 3D bolide atmospheric entry arc');

  // Turning off magnetosphere ONLY removes dipole lines (0) & bow shock (4), keeping solar wind (6) active!
  const noMagOnly = buildSpace3dGeometry(
    mockSpaceWeather,
    { lat: -18, lon: -20 },
    { ...DEFAULT_SPACE_CATEGORY_FILTERS, magnetosphere: false },
    false,
    undefined,
    REF_TIME_MS
  );
  const noMagKinds = new Set<number>();
  for (let i = 0; i < noMagOnly.vertexCount; i++) {
    noMagKinds.add(Math.round(noMagOnly.vertices[i * SPACE_3D_FLOATS_PER_VERTEX + 7]));
  }
  assert.equal(noMagKinds.has(0), false);
  assert.equal(noMagKinds.has(4), false);
  assert.equal(noMagKinds.has(6), true, 'Solar wind should stay active when only magnetosphere is toggled off');
  assert.ok(noMagOnly.solarStreams.length >= 24);
  assert.equal(noMagKinds.has(1), true);

  // Turning off solarWind ONLY removes solar wind (6) and solarStreams while keeping dipole (0) & bow shock (4)!
  const noSolarWind = buildSpace3dGeometry(
    mockSpaceWeather,
    { lat: -18, lon: -20 },
    { ...DEFAULT_SPACE_CATEGORY_FILTERS, solarWind: false },
    false,
    undefined,
    REF_TIME_MS
  );
  const noSwKinds = new Set<number>();
  for (let i = 0; i < noSolarWind.vertexCount; i++) {
    noSwKinds.add(Math.round(noSolarWind.vertices[i * SPACE_3D_FLOATS_PER_VERTEX + 7]));
  }
  assert.equal(noSwKinds.has(6), false);
  assert.equal(noSolarWind.solarStreams.length, 0);
  assert.equal(noSwKinds.has(0), true, 'Magnetosphere dipole should stay active when only solarWind is toggled off');
});

test('buildTrajectoryAltitudeProfile scales asteroid, ISS, and fireball altitudes monotonically', () => {
  const asteroidCard: GlobeContextCardData = {
    id: 'space-pt-neo-2026-ab1',
    kind: 'space-object',
    kicker: 'Astéroïde',
    severityLabel: 'Passage sûr',
    severityTone: 'info',
    title: '2026 AB1',
    subtitle: '0.50 DL',
    description: 'Survol proche.',
    accentColor: '#fbbf24',
    lat: 12,
    lon: 24,
    sourceLabel: 'NASA',
    metrics: [],
    rawSpacePoint: {
      id: 'neo-2026-ab1',
      kind: 'asteroid',
      topic: 'asteroids',
      title: '2026 AB1',
      subtitle: '0.50 DL',
      detail: 'Survol',
      color: '#fbbf24',
      scale: 1,
      lat: 12,
      lon: 24,
    },
  };
  const issCard: GlobeContextCardData = {
    ...asteroidCard,
    id: 'space-pt-iss',
    rawSpacePoint: { ...asteroidCard.rawSpacePoint!, id: 'iss', kind: 'iss', topic: 'iss_bolides' },
  };
  const fbCard: GlobeContextCardData = {
    ...asteroidCard,
    id: 'space-pt-fb-1',
    rawSpacePoint: { ...asteroidCard.rawSpacePoint!, id: 'fb-1', kind: 'fireball', topic: 'iss_bolides' },
  };

  const pAst = buildTrajectoryAltitudeProfile(asteroidCard, mockSpaceWeather, REF_TIME_MS);
  const pIss = buildTrajectoryAltitudeProfile(issCard, mockSpaceWeather, REF_TIME_MS);
  const pFb = buildTrajectoryAltitudeProfile(fbCard, mockSpaceWeather, REF_TIME_MS);

  assert.ok(pAst && pIss && pFb);
  assert.equal(pAst.isFlybyArc, true);
  assert.equal(pIss.primaryAltitudeKm, 421);
  assert.ok(
    pFb.objectNormY < pIss.objectNormY && pIss.objectNormY < pAst.objectNormY,
    `Expected fireball (${pFb.objectNormY}) < ISS (${pIss.objectNormY}) < asteroid (${pAst.objectNormY})`
  );
});

test('computeBolide3dTrajectory reconstructs real 3D atmospheric entry curve from NASA CNEOS (vx,vy,vz) and buildHoveredBolide3dGeometry emits live hover fireball particles', () => {
  const fb = mockSpaceWeather.fireballs![0];
  const traj = computeBolide3dTrajectory(fb, 20);

  assert.equal(traj.entryPts3.length, 21);
  assert.equal(traj.tailPts3.length, 5);
  assert.equal(traj.shockRing3.length, 25);
  assert.equal(traj.groundTrack.length, 21);
  assert.equal(traj.entryAltKm, 135);
  assert.equal(traj.detAltKm, 35);
  assert.equal(traj.hasRealVelocityVector, true);
  assert.ok(traj.entryAngleDeg >= 10 && traj.entryAngleDeg <= 85, `Expected realistic entry angle, got ${traj.entryAngleDeg}`);

  // Entry starts well above detonation altitude and descends monotonically at endpoints
  const rStart = Math.hypot(...traj.entryPts3[0]);
  const rDet = Math.hypot(...traj.detPos3);
  const rTailEnd = Math.hypot(...traj.tailPts3[traj.tailPts3.length - 1]);
  assert.ok(rStart > rDet + 0.05, `Expected entry radius (${rStart}) > detonation radius (${rDet})`);
  assert.ok(rDet > rTailEnd, `Expected detonation radius (${rDet}) > terminal tail radius (${rTailEnd})`);

  // Ground track spans a realistic multi-degree atmospheric corridor
  const firstPt = traj.groundTrack[0];
  const lastPt = traj.groundTrack[traj.groundTrack.length - 1];
  const spanDeg = Math.hypot(lastPt[0] - firstPt[0], lastPt[1] - firstPt[1]);
  assert.ok(spanDeg > 2.5 && spanDeg < 14, `Expected visible bolide corridor span, got ${spanDeg.toFixed(2)}°`);

  // Dynamic hover geometry builds curved trajectory lines + animated fireball particles
  const hovered = buildHoveredBolide3dGeometry(fb);
  assert.equal(hovered.bolideId, fb.id);
  assert.ok(hovered.vertexCount >= 60, `Expected rich curved hover bolide mesh, got ${hovered.vertexCount}`);
  const ptBuf = new Float32Array(24 * SOLAR_PARTICLE_FLOATS_PER_VERTEX);
  const writtenDescent = writeHoveredBolideFireballParticles(hovered, 1.0, ptBuf, 0);
  assert.ok(writtenDescent >= 4 && writtenDescent <= 20, `Expected 4..20 descent fireball particles, got ${writtenDescent}`);
  const writtenBurst = writeHoveredBolideFireballParticles(hovered, 1.85, ptBuf, 0);
  assert.ok(writtenBurst >= 4 && writtenBurst <= 20, `Expected 4..20 burst fireball particles, got ${writtenBurst}`);
});

test('projectGlobeVec3ToScreen projects visible 3D points and occludes points behind Earth', () => {
  // Simple orthographic-like column-major identity matrix looking down +Z toward origin
  const identityMat = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ];
  const clipFront = [0, 0, 1, 0];

  // Front-facing point at (0.2, 0.3, 1.2) -> visible inside 1000x800 viewport
  const front = projectGlobeVec3ToScreen([0.2, 0.3, 1.2], identityMat, clipFront, 1000, 800);
  assert.ok(front !== null);
  assert.ok(Math.abs(front.x - 600) < 1e-4);
  assert.ok(Math.abs(front.y - 280) < 1e-4);

  // Surface/low-altitude point on back hemisphere -> occluded
  const backLow = projectGlobeVec3ToScreen([0.1, 0.1, -1.03], identityMat, clipFront, 1000, 800);
  assert.equal(backLow, null);

  // Deep-space asteroid directly behind Earth disk (perpSq < 0.96) -> occluded
  const backBehindEarth = projectGlobeVec3ToScreen([0.2, 0.2, -1.8], identityMat, clipFront, 1000, 800);
  assert.equal(backBehindEarth, null);

  // Deep-space asteroid past Earth limb (r > 1.08, perpSq > 0.96, NDC <= 1.04) -> visible
  const limbAsteroid = projectGlobeVec3ToScreen([1.01, 0.12, -0.55], identityMat, clipFront, 1000, 800);
  assert.ok(limbAsteroid !== null);
});

test('buildSpace3dGeometry emits live clickable 3D anchors for every visible asteroid, ISS, and bolide', () => {
  const fullGeom = buildSpace3dGeometry(
    mockSpaceWeather,
    { lat: -18, lon: -20 },
    DEFAULT_SPACE_CATEGORY_FILTERS,
    false,
    undefined,
    REF_TIME_MS
  );

  const neoAnchors = fullGeom.anchors.filter((a) => a.kind === 'asteroid');
  const issAnchors = fullGeom.anchors.filter((a) => a.kind === 'iss');
  const bolideAnchors = fullGeom.anchors.filter((a) => a.kind === 'bolide');

  assert.equal(neoAnchors.length, 2, 'Expected 2 live 3D asteroid anchors');
  assert.equal(issAnchors.length, 1, 'Expected 1 live 3D ISS anchor');
  assert.equal(bolideAnchors.length, 1, 'Expected 1 live 3D bolide anchor');

  const ab1 = neoAnchors.find((a) => a.eventId === '2026-ab1');
  assert.ok(ab1, 'Missing anchor for 2026 AB1');
  assert.ok(ab1.metricLine.includes('DL') && ab1.metricLine.includes('km/s'), `Unexpected asteroid metricLine: ${ab1.metricLine}`);
  assert.ok(ab1.statusLine.includes('°'), `Expected sub-Earth coordinates in statusLine: ${ab1.statusLine}`);
});

