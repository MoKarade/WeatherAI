import assert from 'node:assert/strict';
import test from 'node:test';
import type { GlobalWeatherEvent } from '../types/weather';
import {
  buildSafeGeodesicRingSegments,
  buildShockwaveFrame,
  createShockwaveBurstFromEvent,
  detectNewShockwaveAlerts,
} from './shockwaveAnimation';

function makeEvent(overrides: Partial<GlobalWeatherEvent>): GlobalWeatherEvent {
  return {
    id: 'eq-1',
    category: 'earthquake',
    title: 'Séisme M6.4 — Honshu',
    country: 'Japon',
    latitude: 36.2,
    longitude: 141.1,
    severity: 'red',
    magnitude: 'M 6.4',
    description: 'Séisme profond au large de Honshu.',
    source: 'USGS',
    date: '2026-12-02T15:00:00Z',
    ...overrides,
  };
}

test('detectNewShockwaveAlerts triggers shockwave bursts only for newly received seismic/tsunami alerts', () => {
  const eq1 = makeEvent({ id: 'eq-1', category: 'earthquake', magnitude: 'M 5.8' });
  const cyclone = makeEvent({ id: 'cyc-1', category: 'cyclone', title: 'Cyclone X', magnitude: '160 km/h' });

  const initial = detectNewShockwaveAlerts([eq1, cyclone], new Set(), 1000, true);
  assert.equal(initial.triggeredBursts.length, 1);
  assert.equal(initial.triggeredBursts[0].eventId, 'eq-1');
  assert.equal(initial.nextSeenIds.has('eq-1'), true);
  assert.equal(initial.nextSeenIds.has('cyc-1'), false);

  // Repeating the same alert list triggers zero new bursts
  const repeat = detectNewShockwaveAlerts([eq1, cyclone], initial.nextSeenIds, 5000, false);
  assert.equal(repeat.triggeredBursts.length, 0);

  // Receiving a brand-new tsunami alert triggers immediately!
  const tsunami = makeEvent({
    id: 'tsu-99',
    category: 'tsunami',
    title: 'Alerte Tsunami Pacifique',
    latitude: -21.2,
    longitude: -175.4,
    severity: 'red',
    magnitude: 'M 7.6',
  });
  const arrival = detectNewShockwaveAlerts([eq1, tsunami, cyclone], initial.nextSeenIds, 9000, false);
  assert.equal(arrival.triggeredBursts.length, 1);
  assert.equal(arrival.triggeredBursts[0].eventId, 'tsu-99');
  assert.equal(arrival.triggeredBursts[0].kind, 'tsunami');
  assert.equal(arrival.triggeredBursts[0].isNewAlert, true);
});

test('buildShockwaveFrame generates faster P-wave than S-wave for earthquakes and wave trains for tsunamis', () => {
  const eqBurst = createShockwaveBurstFromEvent(
    makeEvent({ id: 'eq-jp', magnitude: 'M 6.8' }),
    10_000,
    { durationMs: 10_000, isNewAlert: true }
  );
  const frameMid = buildShockwaveFrame([eqBurst], 14_500);
  const pWave = frameMid.rings.features.find((f) => f.properties.waveType === 'p-wave');
  const sWave = frameMid.rings.features.find((f) => f.properties.waveType === 's-wave');
  assert.ok(pWave, 'P-wave ring must exist');
  assert.ok(sWave, 'S-wave ring must exist');
  assert.ok(
    pWave.properties.radiusKm > sWave.properties.radiusKm,
    `P-wave (${pWave.properties.radiusKm} km) must outpace S-wave (${sWave.properties.radiusKm} km)`
  );
  assert.equal(frameMid.telemetry.length, 1);
  assert.ok(frameMid.telemetry[0].primaryFrontKm > (frameMid.telemetry[0].secondaryFrontKm ?? 0));

  // Verify attenuation: later frame has strictly lower opacity than earlier frame
  const frameLate = buildShockwaveFrame([eqBurst], 18_500);
  const pLate = frameLate.rings.features.find((f) => f.properties.waveType === 'p-wave');
  assert.ok(pLate && pLate.properties.opacity < pWave.properties.opacity);

  // Verify tsunami produces lead + trailing wave train
  const tsuBurst = createShockwaveBurstFromEvent(
    makeEvent({ id: 'tsu-1', category: 'tsunami', latitude: 15, longitude: 135, magnitude: 'M 7.8' }),
    10_000,
    { durationMs: 10_000 }
  );
  const tsuFrame = buildShockwaveFrame([tsuBurst], 15_000);
  assert.ok(tsuFrame.rings.features.some((f) => f.properties.waveType === 'tsunami-lead'));
  assert.ok(tsuFrame.rings.features.some((f) => f.properties.waveType === 'tsunami-train'));
});

test('buildSafeGeodesicRingSegments splits antimeridian-crossing rings cleanly without horizontal jumps', () => {
  const segments = buildSafeGeodesicRingSegments(-18.5, 179.4, 750, 48);
  assert.ok(segments.length >= 2, 'Ring crossing ±180° must be split into multiple segments');
  for (const seg of segments) {
    for (let i = 1; i < seg.length; i++) {
      assert.ok(
        Math.abs(seg[i][0] - seg[i - 1][0]) <= 150,
        'Consecutive vertices inside a segment must never wrap across the globe'
      );
    }
  }
});
