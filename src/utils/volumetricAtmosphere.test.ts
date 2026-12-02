import test from 'node:test';
import assert from 'node:assert/strict';
import type { RegionalForecastGridResponse } from '../types/weather';
import {
  buildFullSphereGlobeMesh,
  buildGlobeShellMesh,
  buildSmoothWindDashFrames,
  buildWind3dStreamlineGeometry,
  computeAtmosphericDepthMetrics,
  computeSubsolarUnitSphereVec,
  packAtmosphericDataTexture,
  resolveMapTransportMode,
  smoothPolarRowsInPackedGrid,
  WIND_3D_FLOATS_PER_VERTEX,
} from './volumetricAtmosphere';

function makeMockGlobalGrid(): RegionalForecastGridResponse {
  const rows = 6;
  const cols = 12;
  const points: RegionalForecastGridResponse['points'] = [];
  for (let r = 0; r < rows; r++) {
    const lat = -75 + (r / (rows - 1)) * 150;
    for (let c = 0; c < cols; c++) {
      const lon = -180 + (c / cols) * 360;
      const stormBelt = Math.abs(lat - 45) < 25 ? 85 : 22;
      const pressure = Math.abs(lat - 45) < 25 ? 992 : 1026;
      const temp = 24 - Math.abs(lat) * 0.45;
      points.push({
        latitude: lat,
        longitude: lon,
        temperatures: [temp],
        precipitations: [stormBelt > 50 ? 2.4 : 0],
        windSpeeds: [stormBelt > 50 ? 52 : 14],
        windGusts: [stormBelt > 50 ? 74 : 22],
        windDirections: [250],
        snowfalls: [0],
        uvIndices: [4],
        pressures: [pressure],
        cloudCovers: [stormBelt],
        capes: [stormBelt > 50 ? 600 : 40],
        eaqis: [20],
      });
    }
  }
  return {
    centerLat: 0,
    centerLon: 0,
    spanDeg: 180,
    gridSize: rows,
    rows,
    cols,
    bounds: {
      south: -75,
      north: 75,
      west: -180,
      east: 150,
    },
    times: ['2026-11-30T12:00:00Z'],
    points,
  };
}

test('computeAtmosphericDepthMetrics follows ideal gas law and barometric regime classification', () => {
  const coldHigh = computeAtmosphericDepthMetrics(1032, -5);
  const warmLow = computeAtmosphericDepthMetrics(988, 28);

  assert.equal(coldHigh.regime, 'Haute pression marquée');
  assert.equal(warmLow.regime, 'Dépression profonde');
  assert.ok(
    coldHigh.airDensityKgM3 > warmLow.airDensityKgM3,
    `Cold high pressure (${coldHigh.airDensityKgM3.toFixed(3)}) should be denser than warm low (${warmLow.airDensityKgM3.toFixed(3)})`
  );
  assert.ok(coldHigh.airDensityKgM3 > 1.3 && coldHigh.airDensityKgM3 < 1.42);
  assert.ok(warmLow.scaleHeightMeters > coldHigh.scaleHeightMeters);
  assert.ok(coldHigh.normalizedPressure > warmLow.normalizedPressure);
});

test('computeSubsolarUnitSphereVec returns a normalized 3D vector aligned with MapLibre globe axes', () => {
  const sun = computeSubsolarUnitSphereVec('2026-06-21T12:00:00Z');
  const len = Math.hypot(sun.x, sun.y, sun.z);
  assert.ok(Math.abs(len - 1) < 1e-6, `Expected unit vector, got len=${len}`);
  // At June solstice noon UTC, Sun is near +23.4°N (positive Y) and ~0° lon (positive Z)
  assert.ok(sun.y > 0.35, `Expected northern hemisphere sun Y > 0.35, got ${sun.y}`);
  assert.ok(sun.z > 0.85, `Expected prime-meridian noon sun Z > 0.85, got ${sun.z}`);
});

test('packAtmosphericDataTexture encodes clouds, pressure, density, and energy seamlessly', () => {
  const grid = makeMockGlobalGrid();
  const packed = packAtmosphericDataTexture(grid, null, 0, 64, 32);

  assert.equal(packed.width, 64);
  assert.equal(packed.height, 32);
  assert.equal(packed.data.length, 64 * 32 * 4);
  assert.equal(packed.windData.length, 64 * 32 * 4);
  assert.ok(packed.meanCloudPct > 15 && packed.meanCloudPct < 85);
  assert.ok(packed.minPressureHpa < 1005);
  assert.ok(packed.maxPressureHpa > 1018);

  // Check storm belt (row ~ 45°N => row = 8) has higher cloud R, lower pressure G, and higher wind/precip channels
  const stormOff = (8 * 64 + 32) * 4;
  const tropicOff = (16 * 64 + 32) * 4;
  assert.ok(packed.data[stormOff] > packed.data[tropicOff], 'Storm belt should have higher cloud cover');
  assert.ok(packed.data[stormOff + 1] < packed.data[tropicOff + 1], 'Storm belt should have lower pressure');
  assert.ok(packed.windData[stormOff + 2] > packed.windData[tropicOff + 2], 'Storm belt should encode higher precip');
  assert.ok(packed.windData[stormOff + 3] > packed.windData[tropicOff + 3], 'Storm belt should encode thicker clouds');
});

test('buildFullSphereGlobeMesh closes both North (+90°) and South (-90°) poles in equirectangular [0..1] coordinates', () => {
  const mesh = buildFullSphereGlobeMesh(48, 24);
  assert.equal(mesh.vertexCount, 49 * 25);
  assert.equal(mesh.indexCount, 48 * 24 * 6);
  assert.equal(mesh.positions.length, mesh.vertexCount * 2);

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < mesh.positions.length; i += 2) {
    const lonU = mesh.positions[i];
    const latV = mesh.positions[i + 1];
    assert.ok(lonU >= 0 && lonU <= 1, `lonU out of [0..1]: ${lonU}`);
    assert.ok(latV >= 0 && latV <= 1, `latV out of [0..1]: ${latV}`);
    if (latV < minV) minV = latV;
    if (latV > maxV) maxV = latV;
  }
  assert.equal(minV, 0, 'North pole (+90°N) must be closed at latV = 0');
  assert.equal(maxV, 1, 'South pole (-90°S) must be closed at latV = 1');
  for (let i = 0; i < mesh.indices.length; i++) {
    assert.ok(mesh.indices[i] < mesh.vertexCount);
  }
});

test('buildGlobeShellMesh creates valid indexed triangles inside Mercator [0..1] range', () => {
  const mesh = buildGlobeShellMesh(48, 24);
  assert.equal(mesh.vertexCount, 49 * 25);
  assert.equal(mesh.indexCount, 48 * 24 * 6);
  for (let i = 0; i < mesh.positions.length; i += 2) {
    assert.ok(mesh.positions[i] >= 0 && mesh.positions[i] <= 1);
    assert.ok(mesh.positions[i + 1] > 0 && mesh.positions[i + 1] < 1);
  }
  for (let i = 0; i < mesh.indices.length; i++) {
    assert.ok(mesh.indices[i] < mesh.vertexCount);
  }
});

test('buildSmoothWindDashFrames produces 32 valid non-negative dash arrays for fluid motion', () => {
  const frames = buildSmoothWindDashFrames(32);
  assert.equal(frames.length, 32);
  for (const frame of frames) {
    assert.equal(frame.length, 4);
    for (const v of frame) {
      assert.ok(Number.isFinite(v) && v >= 0);
    }
  }
});

test('buildWind3dStreamlineGeometry generates valid RK2 Mercator streamline ribbons', () => {
  const grid = makeMockGlobalGrid();
  const geom = buildWind3dStreamlineGeometry(grid, null, 0, false);
  assert.ok(geom.streamlineCount > 80, `Expected >80 wind streamlines, got ${geom.streamlineCount}`);
  assert.ok(geom.vertexCount > 400, `Expected >400 wind vertices, got ${geom.vertexCount}`);
  assert.equal(geom.vertices.length, geom.vertexCount * WIND_3D_FLOATS_PER_VERTEX);
  for (let i = 0; i < geom.vertexCount; i++) {
    const off = i * WIND_3D_FLOATS_PER_VERTEX;
    const mx = geom.vertices[off];
    const my = geom.vertices[off + 1];
    const speedNorm = geom.vertices[off + 3];
    assert.ok(mx >= 0 && mx <= 1, `Mercator X out of [0..1]: ${mx}`);
    assert.ok(my > 0 && my < 1, `Mercator Y out of (0..1): ${my}`);
    assert.ok(speedNorm >= 0 && speedNorm <= 1, `speedNorm out of [0..1]: ${speedNorm}`);
  }
});

test('resolveMapTransportMode keeps forecast timeline active even when no overlay filters are enabled', () => {
  assert.equal(resolveMapTransportMode(null, false), 'forecast');
  assert.equal(resolveMapTransportMode(undefined, false), 'forecast');
  assert.equal(resolveMapTransportMode('pressure', false), 'forecast');
  assert.equal(resolveMapTransportMode('nasa-truecolor', true), 'nasa');
  assert.equal(resolveMapTransportMode('radar', false), 'radar');
  assert.equal(resolveMapTransportMode('satellite', false), 'radar');
});

test('packAtmosphericDataTexture packs dedicated regional HD cloud texture when regionalGrid is present', () => {
  const globalGrid = makeMockGlobalGrid();
  const regPoints: RegionalForecastGridResponse['points'] = [];
  for (let r = 0; r < 4; r++) {
    const lat = 44 + r * 2;
    for (let c = 0; c < 4; c++) {
      const lon = -76 + c * 2;
      regPoints.push({
        latitude: lat,
        longitude: lon,
        temperatures: [2],
        precipitations: [1.5],
        windSpeeds: [42],
        windGusts: [60],
        windDirections: [260],
        snowfalls: [0],
        uvIndices: [1],
        pressures: [1004],
        cloudCovers: [r >= 2 ? 92 : 10],
        capes: [120],
        eaqis: [18],
      });
    }
  }
  const regionalGrid: RegionalForecastGridResponse = {
    centerLat: 47,
    centerLon: -73,
    spanDeg: 6,
    gridSize: 4,
    rows: 4,
    cols: 4,
    bounds: { south: 44, north: 50, west: -76, east: -70 },
    times: ['2026-11-30T12:00:00Z'],
    points: regPoints,
  };

  const packed = packAtmosphericDataTexture(globalGrid, regionalGrid, 0, 240, 120);
  assert.ok(packed.regional, 'Expected dedicated regional HD texture to be packed');
  assert.equal(packed.regional.width, 128);
  assert.equal(packed.regional.height, 128);
  assert.equal(packed.regional.data.length, 128 * 128 * 4);
  assert.deepEqual(packed.regional.bounds, { south: 44, north: 50, west: -76, east: -70 });

  // Interior viewport rows (row 36 = northern half ~48.3°N -> 92% cloud, row 92 = southern half ~45.7°N -> 10% cloud)
  const northCloudByte = packed.regional.data[(36 * 128 + 64) * 4];
  const southCloudByte = packed.regional.data[(92 * 128 + 64) * 4];
  assert.ok(
    northCloudByte > southCloudByte + 100,
    `Expected northern regional band (${northCloudByte}) to be much cloudier than southern band (${southCloudByte})`
  );
});

test('smoothPolarRowsInPackedGrid eliminates polar pie-slice variance while preserving mid-latitudes', () => {
  const width = 64;
  const height = 120;
  const data = new Uint8Array(width * height * 4);
  const wind = new Uint8Array(width * height * 4);

  // Fill every row with sharp longitudinal bands (alternating 0 and 240 cloud cover, strong winds)
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const idx = (row * width + col) * 4;
      const band = col % 2 === 0 ? 240 : 0;
      data[idx] = band;
      data[idx + 1] = band;
      data[idx + 2] = 128;
      data[idx + 3] = 200;
      wind[idx] = col % 2 === 0 ? 220 : 40;
      wind[idx + 1] = 200;
      wind[idx + 2] = 180;
      wind[idx + 3] = 255;
    }
  }

  smoothPolarRowsInPackedGrid(data, wind, width, height);

  // North pole row (row 0, lat ~+89.25°) must converge tightly to zonal mean (~120) with negligible variance
  let northMin = 255;
  let northMax = 0;
  for (let col = 0; col < width; col++) {
    const val = data[col * 4];
    northMin = Math.min(northMin, val);
    northMax = Math.max(northMax, val);
  }
  assert.ok(
    northMax - northMin <= 6,
    `Expected North Pole row variance <= 6 to prevent pie-slice wedges, got ${northMax - northMin}`
  );

  // South pole row (row height-1, lat ~-89.25°) must also converge tightly
  let southMin = 255;
  let southMax = 0;
  for (let col = 0; col < width; col++) {
    const val = data[((height - 1) * width + col) * 4];
    southMin = Math.min(southMin, val);
    southMax = Math.max(southMax, val);
  }
  assert.ok(
    southMax - southMin <= 6,
    `Expected South Pole row variance <= 6, got ${southMax - southMin}`
  );

  // Polar wind should taper cleanly toward neutral (128) at row 0
  assert.ok(Math.abs(wind[0] - 128) <= 8, `Expected neutral polar wind U near 128, got ${wind[0]}`);

  // Mid-latitude row (row 60, equator) must retain full 240 contrast untouched
  assert.equal(data[(60 * width + 0) * 4], 240);
  assert.equal(data[(60 * width + 1) * 4], 0);
});


