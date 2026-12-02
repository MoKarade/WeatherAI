import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSatelliteTileUrl,
  computeSatelliteBlendWeight,
  decodeCmorphPrecipIntensity,
  packGeoColorSatelliteRgba,
  parseSatelliteTimestampMs,
} from './satelliteCloudAtlas';

test('parseSatelliteTimestampMs parses valid SSEC RealEarth timestamps into UTC ms', () => {
  const ms = parseSatelliteTimestampMs('20261202.190000');
  assert.equal(ms, Date.UTC(2026, 11, 2, 19, 0, 0));
  assert.equal(parseSatelliteTimestampMs('invalid'), null);
  assert.equal(parseSatelliteTimestampMs(null), null);
});

test('buildSatelliteTileUrl includes validated time query and omits malformed times', () => {
  assert.equal(
    buildSatelliteTileUrl('globalir', 2, 1, 1, '20261202.190000'),
    '/api/weather/satellite-tile/globalir/2/1/1?time=20261202.190000'
  );
  assert.equal(
    buildSatelliteTileUrl('c2accum1hr', '{z}', '{x}', '{y}', '20261202.190000'),
    '/api/weather/satellite-tile/c2accum1hr/{z}/{x}/{y}?time=20261202.190000'
  );
  assert.equal(
    buildSatelliteTileUrl('globalvis-tsp', 2, 0, 0, 'bad-time'),
    '/api/weather/satellite-tile/globalvis-tsp/2/0/0'
  );
});

test('computeSatelliteBlendWeight anchors at 1.0 for Direct (0h) and smoothly fades to 0.0 at +14h', () => {
  assert.equal(computeSatelliteBlendWeight(0), 1);
  assert.equal(computeSatelliteBlendWeight(-2), 1);
  assert.equal(computeSatelliteBlendWeight(7), 0.5);
  assert.equal(computeSatelliteBlendWeight(14), 0);
  assert.equal(computeSatelliteBlendWeight(24), 0);
  assert.ok(computeSatelliteBlendWeight(3) > computeSatelliteBlendWeight(6));
  assert.ok(computeSatelliteBlendWeight(6) > computeSatelliteBlendWeight(10));
});

test('decodeCmorphPrecipIntensity ranks dry < cyan < green < yellow < red rain cores', () => {
  const dry = decodeCmorphPrecipIntensity(255, 0, 0, 0);
  const cyan = decodeCmorphPrecipIntensity(40, 200, 255, 255);
  const green = decodeCmorphPrecipIntensity(30, 210, 40, 255);
  const yellow = decodeCmorphPrecipIntensity(240, 210, 20, 255);
  const red = decodeCmorphPrecipIntensity(240, 30, 30, 255);
  assert.equal(dry, 0);
  assert.ok(cyan > dry);
  assert.ok(green > cyan);
  assert.ok(yellow > green);
  assert.ok(red > yellow);
});

test('packGeoColorSatelliteRgba packs IR (R), Visible (G), VisMask (B), and CMORPH2 (A)', () => {
  const ir = new Uint8ClampedArray([200, 200, 200, 255, 10, 10, 10, 0]);
  const vis = new Uint8ClampedArray([180, 180, 180, 240, 255, 255, 255, 0]);
  const precip = new Uint8ClampedArray([240, 20, 20, 255, 0, 0, 0, 0]);
  const packed = packGeoColorSatelliteRgba(ir, vis, precip, 2, 1);

  assert.equal(packed.length, 8);
  // Pixel 0: bright IR, valid daytime Visible, intense red CMORPH2 rain core
  assert.equal(packed[0], 200);
  assert.equal(packed[1], 180);
  assert.equal(packed[2], 240);
  assert.ok(packed[3] >= 240);
  // Pixel 1: transparent IR/Vis/Precip -> all zeros
  assert.deepEqual(Array.from(packed.slice(4, 8)), [0, 0, 0, 0]);
});
