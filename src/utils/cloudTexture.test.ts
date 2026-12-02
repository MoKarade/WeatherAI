import test from 'node:test';
import assert from 'node:assert/strict';
import { latLonToSunVector, sampleRealisticCloudPixel } from './cloudTexture';

test('sampleRealisticCloudPixel stays fully transparent in clear sky', () => {
  const sun = latLonToSunVector(15, 0);
  const [, , , alpha] = sampleRealisticCloudPixel(48.85, 2.35, 3, sun);
  assert.equal(alpha, 0);
});

test('sampleRealisticCloudPixel produces textured multi-scale clouds with spatial variance (not flat blobs)', () => {
  const sun = latLonToSunVector(10, 15);
  const alphas: number[] = [];
  for (let i = 0; i < 60; i++) {
    const lat = 40 + (i % 10) * 1.1;
    const lon = -10 + Math.floor(i / 10) * 2.2;
    const [, , , a] = sampleRealisticCloudPixel(lat, lon, 72, sun);
    alphas.push(a);
  }
  const minA = Math.min(...alphas);
  const maxA = Math.max(...alphas);
  assert.ok(maxA > 140, `Expected dense bright cloud cores (>140), got ${maxA}`);
  assert.ok(maxA - minA > 90, `Expected strong wispy textural variance (>90), got ${maxA - minA}`);
});

test('sampleRealisticCloudPixel is strictly seam-free across the +-180° antimeridian', () => {
  const sun = latLonToSunVector(0, 180);
  const west = sampleRealisticCloudPixel(32.5, -179.999, 85, sun);
  const east = sampleRealisticCloudPixel(32.5, 179.999, 85, sun);
  assert.ok(Math.abs(west[0] - east[0]) <= 3);
  assert.ok(Math.abs(west[1] - east[1]) <= 3);
  assert.ok(Math.abs(west[2] - east[2]) <= 3);
  assert.ok(Math.abs(west[3] - east[3]) <= 4);
});

test('sampleRealisticCloudPixel illuminates day clouds brightly, dims night clouds naturally, and advects with forecastHourOffset', () => {
  const daySun = latLonToSunVector(0, 0);
  const nightSun = latLonToSunVector(0, 180);
  let dayMaxR = 0;
  let nightMaxR = 0;
  for (let i = 0; i < 20; i++) {
    const lat = 10 + i * 0.8;
    const lon = 2 + i * 0.6;
    dayMaxR = Math.max(dayMaxR, sampleRealisticCloudPixel(lat, lon, 92, daySun, 4, 0)[0]);
    nightMaxR = Math.max(nightMaxR, sampleRealisticCloudPixel(lat, lon, 92, nightSun, 4, 0)[0]);
  }
  assert.ok(dayMaxR > 190, `Sunlit day clouds must be bright white (>190), got ${dayMaxR}`);
  assert.ok(nightMaxR < 80, `Night clouds must dim realistically (<80), got ${nightMaxR}`);

  // Advancing forecastHourOffset shifts cloud structure while 0 offset stays deterministic
  const t0 = sampleRealisticCloudPixel(48.8, 2.3, 88, daySun, 5, 0);
  const t0Repeat = sampleRealisticCloudPixel(48.8, 2.3, 88, daySun, 5, 0);
  assert.deepEqual(t0, t0Repeat);
  let diffSum = 0;
  for (let i = 0; i < 15; i++) {
    const a = sampleRealisticCloudPixel(45 + i * 0.5, 2 + i * 0.7, 75, daySun, 4, 0);
    const b = sampleRealisticCloudPixel(45 + i * 0.5, 2 + i * 0.7, 75, daySun, 4, 6);
    diffSum += Math.abs(a[3] - b[3]);
  }
  assert.ok(diffSum > 40, 'Advancing forecastHourOffset must visibly advect cloud structure');
});

test('sampleRealisticCloudPixel reacts to real forecast wind vectors, precipitation, and low pressure', () => {
  const daySun = latLonToSunVector(12, 10);
  const calm = { windUKmh: 6, windVKmh: 2, precipMm: 0, pressureHpa: 1024 };
  const storm = { windUKmh: 72, windVKmh: 28, precipMm: 6.5, pressureHpa: 984 };

  let calmAlphaSum = 0;
  let stormAlphaSum = 0;
  let windDiffSum = 0;
  for (let i = 0; i < 24; i++) {
    const lat = 44 + (i % 6) * 0.6;
    const lon = 2 + Math.floor(i / 6) * 0.8;
    const pCalm = sampleRealisticCloudPixel(lat, lon, 70, daySun, 4, 3, calm);
    const pStorm = sampleRealisticCloudPixel(lat, lon, 70, daySun, 4, 3, storm);
    calmAlphaSum += pCalm[3];
    stormAlphaSum += pStorm[3];
    windDiffSum += Math.abs(pCalm[3] - pStorm[3]);
  }
  assert.ok(
    stormAlphaSum > calmAlphaSum,
    `Storm conditions (precip+low pressure) should thicken clouds (${stormAlphaSum} vs ${calmAlphaSum})`
  );
  assert.ok(windDiffSum > 80, `Forecast wind shear & storm dynamics should visibly reshape clouds (${windDiffSum})`);
});

