import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAutoAuroraKpForLatitude,
  computeMagnetospherePhysics,
  evaluateSpaceThresholds,
} from './spaceThresholds';
import type { SpaceWeatherData } from '../types/weather';

const activeSpaceWeather: SpaceWeatherData = {
  available: true,
  observedAt: '2026-11-30T12:00:00Z',
  kpIndex: 5.4,
  kpStatus: 'Tempête géomagnétique mineure (G1)',
  solarWindSpeedKms: 615,
  solarWindDensity: 9.2,
  bzGsmNt: -7.4,
  btNt: 11.2,
  f107Flux: 162,
  auroraOvalLatitudeDeg: 52,
  geomagneticScale: 'G1',
  radioBlackoutScale: 'R1',
  solarRadiationScale: 'S0',
  kpForecast: [
    { time: '2026-11-30 12:00:00', kp: 5.4, observed: 'observed', noaaScale: 'G1' },
    { time: '2026-11-30 15:00:00', kp: 6.1, observed: 'predicted', noaaScale: 'G2' },
  ],
  latestFlares: [
    {
      classType: 'M2.4',
      beginTime: '2026-11-30T10:10:00Z',
      peakTime: '2026-11-30T10:25:00Z',
      endTime: '2026-11-30T10:40:00Z',
      sourceLocation: 'N14E22',
    },
  ],
};

test('computeAutoAuroraKpForLatitude adapts Kp threshold smoothly to user latitude', () => {
  const tromsoKp = computeAutoAuroraKpForLatitude(69.6);
  const parisKp = computeAutoAuroraKpForLatitude(48.85);
  const madridKp = computeAutoAuroraKpForLatitude(40.4);

  assert.ok(tromsoKp <= 2.5, 'High Arctic latitude needs low Kp');
  assert.ok(parisKp >= 4.5 && parisKp <= 5.5, 'Mid-latitude Paris needs ~Kp 4.5-5.5');
  assert.ok(madridKp >= 7.0, 'Southern Europe needs strong storm Kp >= 7');
});

test('computeMagnetospherePhysics compresses standoff distance under high solar wind dynamic pressure', () => {
  const calm = computeMagnetospherePhysics(360, 3.0, 2.0, 1.5);
  const storm = computeMagnetospherePhysics(780, 18.0, -12.0, 7.0);

  assert.ok(storm.dynamicPressureNpa > calm.dynamicPressureNpa * 5);
  assert.ok(storm.magnetopauseStandOffRe < calm.magnetopauseStandOffRe);
  assert.ok(storm.reconnectionRate > calm.reconnectionRate);
  assert.ok(storm.bowShockStandOffRe > storm.magnetopauseStandOffRe);
});

test('evaluateSpaceThresholds flags all exceeded automatic thresholds during active G1/M2 conditions', () => {
  const evalResult = evaluateSpaceThresholds(activeSpaceWeather, {
    name: 'Paris',
    latitude: 48.85,
  });

  assert.equal(evalResult.config.autoMode, true);
  assert.equal(evalResult.overallStatus, 'triggered');
  assert.equal(evalResult.triggeredCount, 5);
  assert.ok(evalResult.items.every((item) => item.autoCalibrated === true));
});

test('evaluateSpaceThresholds always uses automatic latitude calibration without manual overrides', () => {
  const parisEval = evaluateSpaceThresholds(activeSpaceWeather, { name: 'Paris', latitude: 48.85 });
  const madridEval = evaluateSpaceThresholds(activeSpaceWeather, { name: 'Madrid', latitude: 40.4 });

  assert.equal(parisEval.config.autoMode, true);
  assert.equal(madridEval.config.autoMode, true);
  assert.ok(
    madridEval.config.auroraLocalKpThreshold > parisEval.config.auroraLocalKpThreshold,
    'Lower latitude Madrid must require higher automatic Kp for aurora visibility'
  );
  const madridAurora = madridEval.items.find((i) => i.id === 'local-aurora');
  assert.equal(madridAurora?.status, 'ok');
});
