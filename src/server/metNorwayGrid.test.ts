import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTargetTimelineUtc,
  estimateCapeFromThermodynamics,
  resampleMetNorwayPoint,
  type MetNorwayTimeseriesEntry,
} from './metNorwayGrid.ts';

test('buildTargetTimelineUtc produces 73 clean 1-hour UTC steps spanning 3 days', () => {
  const fixedNow = Date.UTC(2026, 10, 26, 14, 22, 0); // 14:22 UTC -> floors to 14:00
  const times = buildTargetTimelineUtc(fixedNow, 73);
  assert.equal(times.length, 73);
  assert.equal(times[0], '2026-11-26T14:00');
  assert.equal(times[1], '2026-11-26T15:00');
  assert.equal(times[72], '2026-11-29T14:00');
});

test('resampleMetNorwayPoint preserves 1h mm/h precipitation, divides 6h fallback cleanly, and interpolates wind direction across 360°', () => {
  const timeseries: MetNorwayTimeseriesEntry[] = [
    {
      time: '2026-11-26T12:00:00Z',
      data: {
        instant: {
          details: {
            air_temperature: 26,
            dew_point_temperature: 20,
            relative_humidity: 72,
            air_pressure_at_sea_level: 1006,
            cloud_area_fraction: 80,
            ultraviolet_index_clear_sky: 6.0,
            wind_speed: 10, // 36 km/h
            wind_from_direction: 350,
          },
        },
        next_1_hours: { details: { precipitation_amount: 2.4 } },
      },
    },
    {
      time: '2026-11-26T18:00:00Z',
      data: {
        instant: {
          details: {
            air_temperature: 22,
            dew_point_temperature: 18,
            relative_humidity: 78,
            air_pressure_at_sea_level: 1008,
            cloud_area_fraction: 40,
            ultraviolet_index_clear_sky: 0.0,
            wind_speed: 6, // 21.6 km/h
            wind_from_direction: 10,
          },
        },
        // Farther horizon only has 6-hour accumulation (6.0 mm / 6h = 1.0 mm/h)
        next_6_hours: { details: { precipitation_amount: 6.0 } },
      },
    },
  ];

  const targetTimes = ['2026-11-26T12:00', '2026-11-26T15:00', '2026-11-26T18:00'];
  const pt = resampleMetNorwayPoint(48.85, 2.35, timeseries, targetTimes);

  assert.equal(pt.temperatures[0], 26);
  assert.equal(pt.temperatures[1], 24); // midpoint interpolation
  assert.equal(pt.temperatures[2], 22);

  assert.equal(pt.precipitations[0], 2.4); // exact 1h rate
  assert.equal(pt.precipitations[2], 1.0); // 6.0 / 6h = 1.0 mm/h

  // Circular wind direction interpolation between 350° and 10° must pass through 0° (NOT 180°!)
  assert.equal(pt.windDirections[1], 0);

  // Warm moist air with active rain produces non-zero convective CAPE; cold dry air produces 0
  assert.ok(pt.capes[0] > 400, `Expected significant CAPE in warm humid storm, got ${pt.capes[0]}`);
  assert.equal(estimateCapeFromThermodynamics(5, 2, 70, 50, 1.0, 1005), 0);
});

import {
  buildCompleteBundleFromMetNorway,
  computeApparentTemperature,
  mapMetSymbolToWmo,
  type MetNorwayCompletePayload,
} from './metNorwayComplete.ts';

test('buildCompleteBundleFromMetNorway preserves exact 0°C freezing observation instead of synthetic 11°C fallback', () => {
  const nowFloor = Math.floor(Date.now() / 3600_000) * 3600_000;
  const timeseries = Array.from({ length: 72 }, (_, idx) => {
    const tIso = new Date(nowFloor + idx * 3600_000).toISOString();
    return {
      time: tIso,
      data: {
        instant: {
          details: {
            air_temperature: idx === 0 ? 0.1 : Number((0.1 + Math.sin(idx / 4) * 1.5).toFixed(1)),
            dew_point_temperature: -1.4,
            relative_humidity: 88,
            air_pressure_at_sea_level: 1024.2,
            cloud_area_fraction: 85,
            ultraviolet_index_clear_sky: 1.2,
            wind_speed: 4.5, // 16.2 km/h
            wind_speed_of_gust: 7.5, // 27 km/h
            wind_from_direction: 45,
          },
        },
        next_1_hours: {
          summary: { symbol_code: idx === 0 ? 'lightsnow' : 'cloudy' },
          details: { precipitation_amount: idx === 0 ? 0.6 : 0 },
        },
      },
    };
  });

  const payload: MetNorwayCompletePayload = {
    geometry: { coordinates: [2.3522, 48.8566, 35] },
    properties: {
      meta: { updated_at: timeseries[0].time },
      timeseries,
    },
  };

  const bundle = buildCompleteBundleFromMetNorway(
    { name: 'Paris', country: 'France', latitude: 48.8566, longitude: 2.3522 },
    payload,
    {
      available: true,
      updatedAt: timeseries[0].time,
      temperature: 0.1,
      humidity: 88,
      pressureMsl: 1024.2,
      windSpeedKmh: 16.2,
      windDirection: 45,
      cloudCover: 85,
      next1hPrecip: 0.6,
      next6hPrecip: 0.6,
    },
    {
      available: false,
      observedAt: null,
      kpIndex: null,
      kpStatus: 'Indisponible',
      solarWindSpeedKms: null,
      solarWindDensity: null,
      bzGsmNt: null,
      geomagneticScale: 'G0',
      radioBlackoutScale: 'R0',
      solarRadiationScale: 'S0',
    }
  );

  assert.ok(bundle, 'Expected non-null live MET Norway bundle');
  assert.equal(bundle.source, 'live');
  assert.ok(bundle.current.temperature >= -1 && bundle.current.temperature <= 1.2, `Expected ~0°C, got ${bundle.current.temperature}`);
  assert.ok(bundle.current.apparentTemperature < bundle.current.temperature, 'Expected wind chill below 0°C air temp');
  assert.equal(mapMetSymbolToWmo('lightsnow', 0.6, 0.1, 85), 71);
  assert.ok(computeApparentTemperature(0, 85, 20) < -3, 'Expected freezing wind chill');
  assert.ok(bundle.hourly.length >= 48);
  assert.ok(bundle.minutely15.length === 48);
  assert.ok(bundle.daily.length >= 3);
  assert.ok(bundle.sounding.length === 7);
});

