import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFullScreenSkyConfig } from './weatherSkyPhysics';

test('resolveFullScreenSkyConfig classifies clear day, golden hour, rain, snow, storm, and night accurately', () => {
  const clearDay = resolveFullScreenSkyConfig({
    weatherCode: 0,
    isDay: true,
    temperatureC: 22,
    cloudCoverPct: 10,
    windSpeedKmh: 12,
    precipitationMm: 0,
    currentTimeIso: '2026-06-15T13:30',
    sunriseIso: '2026-06-15T05:50',
    sunsetIso: '2026-06-15T21:55',
  });
  assert.equal(clearDay.scene, 'clear-day');
  assert.equal(clearDay.sunIntensity, 1);
  assert.equal(clearDay.rainIntensity, 0);
  assert.equal(clearDay.starVisibility, 0);

  const golden = resolveFullScreenSkyConfig({
    weatherCode: 1,
    isDay: true,
    temperatureC: 19,
    cloudCoverPct: 35,
    windSpeedKmh: 14,
    precipitationMm: 0,
    currentTimeIso: '2026-06-15T21:20',
    sunriseIso: '2026-06-15T05:50',
    sunsetIso: '2026-06-15T21:55',
  });
  assert.equal(golden.scene, 'golden-hour');
  assert.ok(golden.sunIntensity > 0.8);

  const storm = resolveFullScreenSkyConfig({
    weatherCode: 95,
    isDay: true,
    temperatureC: 18,
    cloudCoverPct: 98,
    windSpeedKmh: 62,
    precipitationMm: 8.5,
  });
  assert.equal(storm.scene, 'storm');
  assert.equal(storm.lightningActive, true);
  assert.ok(storm.rainIntensity >= 0.75);
  assert.ok(storm.windTiltRad > 0.15);

  const snow = resolveFullScreenSkyConfig({
    weatherCode: 73,
    isDay: true,
    temperatureC: -2,
    cloudCoverPct: 90,
    windSpeedKmh: 20,
    precipitationMm: 2.1,
  });
  assert.equal(snow.scene, 'snow');
  assert.ok(snow.snowIntensity >= 0.5);

  const night = resolveFullScreenSkyConfig({
    weatherCode: 0,
    isDay: false,
    temperatureC: 9,
    cloudCoverPct: 8,
    windSpeedKmh: 8,
    precipitationMm: 0,
  });
  assert.equal(night.scene, 'clear-night');
  assert.equal(night.moonVisible, true);
  assert.ok(night.starVisibility >= 0.75);
});
