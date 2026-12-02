import test from 'node:test';
import assert from 'node:assert/strict';
import type { CompleteWeatherBundle, HourlyPoint } from '../types/weather';
import {
  computeAutomaticWeatherThresholds,
  evaluateCustomAlerts,
  getDefaultAlertThresholds,
  getLiveMetricSnapshot,
  getLocationAlertStorageKey,
} from './customAlerts';

function makeHourlyPoint(overrides: Partial<HourlyPoint>): HourlyPoint {
  return {
    time: '2026-11-26T12:00',
    temperature: 14.5,
    apparentTemperature: 13.2,
    relativeHumidity: 68,
    dewPoint: 8.6,
    precipitationProbability: 40,
    precipitation: 0.4,
    rain: 0.4,
    showers: 0,
    snowfall: 0,
    snowDepth: 0,
    weatherCode: 61,
    pressureMsl: 1012,
    surfacePressure: 1005,
    cloudCover: 75,
    cloudCoverLow: 40,
    cloudCoverMid: 25,
    cloudCoverHigh: 10,
    visibility: 12000,
    evapotranspiration: 0.1,
    et0Fao: 0.1,
    vapourPressureDeficit: 0.5,
    windSpeed10m: 22,
    windSpeed80m: 34,
    windSpeed120m: 40,
    windSpeed180m: 45,
    windDirection10m: 230,
    windDirection80m: 235,
    windGusts10m: 38,
    soilTemp0cm: 12,
    soilTemp6cm: 12,
    soilTemp18cm: 12,
    soilTemp54cm: 12,
    soilMoisture0to1cm: 0.3,
    soilMoisture3to9cm: 0.3,
    soilMoisture9to27cm: 0.3,
    uvIndex: 2.1,
    uvIndexClearSky: 2.5,
    isDay: true,
    sunshineDuration: 1800,
    shortwaveRadiation: 180,
    directRadiation: 100,
    diffuseRadiation: 80,
    directNormalIrradiance: 140,
    cape: 40,
    liftedIndex: 2,
    convectiveInhibition: 0,
    freezingLevelHeight: 2400,
    boundaryLayerHeight: 900,
    temp850hPa: 5,
    temp500hPa: -18,
    wind200hPa: 90,
    ...overrides,
  };
}

function createSampleBundle(): CompleteWeatherBundle {
  return {
    location: { name: 'Paris', country: 'France', latitude: 48.8566, longitude: 2.3522 },
    utcOffsetSeconds: 3600,
    timezone: 'Europe/Paris',
    timezoneAbbreviation: 'CET',
    fetchedAt: '2026-11-26T12:00:00Z',
    source: 'live',
    activeSources: ['Open-Meteo'],
    current: {
      time: '2026-11-26T12:00',
      temperature: 14.5,
      apparentTemperature: 13.2,
      relativeHumidity: 68,
      isDay: true,
      precipitation: 0.4,
      rain: 0.4,
      showers: 0,
      snowfall: 0,
      weatherCode: 61,
      cloudCover: 75,
      pressureMsl: 1012,
      surfacePressure: 1005,
      windSpeed10m: 22,
      windDirection10m: 230,
      windGusts10m: 38,
    },
    minutely15: [],
    sounding: [],
    hourly: [
      makeHourlyPoint({ time: '2026-11-26T12:00', temperature: 14.5, windSpeed10m: 22, windGusts10m: 38, precipitation: 0.4 }),
      makeHourlyPoint({ time: '2026-11-26T18:00', temperature: 18.2, windSpeed10m: 36, windGusts10m: 66, precipitation: 4.8 }),
      makeHourlyPoint({ time: '2026-11-27T04:00', temperature: -1.5, windSpeed10m: 12, windGusts10m: 20, precipitation: 0 }),
    ],
    daily: [],
    airQuality: { available: false, current: null, hourly: [] },
    marine: { available: false, current: null, hourly: [] },
    hydrology: { available: false, daily: [] },
    models: { available: false, sourcesActive: [], hourly: [] },
    ensemble: { available: false, memberCount: 0, hourly: [] },
    metNorway: {
      available: false,
      updatedAt: null,
      temperature: null,
      humidity: null,
      pressureMsl: null,
      windSpeedKmh: null,
      windDirection: null,
      cloudCover: null,
      next1hPrecip: null,
      next6hPrecip: null,
    },
    spaceWeather: {
      available: false,
      observedAt: null,
      kpIndex: null,
      kpStatus: '',
      solarWindSpeedKms: null,
      solarWindDensity: null,
      bzGsmNt: null,
      geomagneticScale: 'G0',
      radioBlackoutScale: 'R0',
      solarRadiationScale: 'S0',
    },
  };
}

test('evaluateCustomAlerts detects current and upcoming 24h threshold exceedances and respects horizon', () => {
  const bundle = createSampleBundle();
  const base = {
    ...getDefaultAlertThresholds(48.85, Date.parse('2026-11-26T12:00:00Z')),
    tempMaxC: 25,
    tempMinC: 0,
    windMaxKmh: 50,
    precipMaxMm: 2,
  };

  // With 24h horizon: tempMin (-1.5 <= 0), windMax (66 >= 50), precipMax (4.8 >= 2) all trigger as upcoming!
  const alerts24h = evaluateCustomAlerts(bundle, base, 'metric');
  assert.equal(alerts24h.length, 3);
  assert.ok(alerts24h.some((a) => a.id === 'temp-min' && a.timing === 'upcoming'));
  assert.ok(alerts24h.some((a) => a.id === 'wind-max' && a.timing === 'upcoming' && a.summary.includes('18h00')));
  assert.ok(alerts24h.some((a) => a.id === 'precip-max' && a.timing === 'upcoming' && a.severity === 'critical'));

  // With 'current' horizon only: none of the thresholds are exceeded right now
  const alertsNowOnly = evaluateCustomAlerts(bundle, { ...base, horizon: 'current' }, 'metric');
  assert.equal(alertsNowOnly.length, 0);

  // Lowering tempMax to 12°C and windMax to 30 km/h triggers immediate 'now' alerts first
  const strict = {
    ...base,
    tempMaxC: 12,
    windMaxKmh: 30,
    tempMinEnabled: false,
    precipMaxEnabled: false,
  };
  const immediate = evaluateCustomAlerts(bundle, strict, 'metric');
  assert.equal(immediate.length, 2);
  assert.ok(immediate.every((a) => a.timing === 'now'));
  assert.ok(immediate[0].summary.includes('maintenant'));

  // Imperial formatting converts °C -> °F and km/h -> mph
  const imperialAlerts = evaluateCustomAlerts(bundle, strict, 'imperial');
  assert.ok(imperialAlerts.some((a) => a.summary.includes('°F')));
  assert.ok(imperialAlerts.some((a) => a.summary.includes('mph')));
});

test('getLiveMetricSnapshot and getLocationAlertStorageKey compute accurate summaries', () => {
  const bundle = createSampleBundle();
  const snap = getLiveMetricSnapshot(bundle);
  assert.equal(snap.currentTempC, 14.5);
  assert.equal(snap.next24hMaxTempC, 18.2);
  assert.equal(snap.next24hMinTempC, -1.5);
  assert.equal(snap.currentWindKmh, 38);
  assert.equal(snap.next24hMaxWindKmh, 66);
  assert.equal(snap.next24hMaxPrecipMm, 4.8);
  assert.equal(getLocationAlertStorageKey(bundle.location), '48.857,2.352');
});

test('computeAutomaticWeatherThresholds calibrates thresholds strictly from seasonal normal and latitude', () => {
  const bundle = createSampleBundle();
  bundle.spaceWeather = {
    available: true,
    observedAt: '2026-11-26T12:00:00Z',
    kpIndex: 5.5,
    kpStatus: 'Tempête G1',
    solarWindSpeedKms: 580,
    solarWindDensity: 7.2,
    bzGsmNt: -6.0,
    geomagneticScale: 'G1',
    radioBlackoutScale: 'R0',
    solarRadiationScale: 'S0',
  };

  const winterAuto = computeAutomaticWeatherThresholds(
    bundle,
    bundle.location,
    undefined,
    Date.parse('2026-01-20T12:00:00Z')
  );
  const summerAuto = computeAutomaticWeatherThresholds(
    null,
    bundle.location,
    undefined,
    Date.parse('2026-07-20T12:00:00Z')
  );

  assert.equal(winterAuto.autoMode, true);
  assert.ok(winterAuto.seasonalBaseline);
  assert.ok(summerAuto.tempMaxC > winterAuto.tempMaxC + 6, 'Summer auto max threshold must be warmer than winter');
  assert.ok(summerAuto.tempMinC > winterAuto.tempMinC + 6, 'Summer auto min threshold must be warmer than winter');
  assert.equal(winterAuto.spaceKpEnabled, true);
  assert.ok((winterAuto.spaceKpThreshold ?? 0) >= 4.5 && (winterAuto.spaceKpThreshold ?? 0) <= 5.5);

  const triggered = evaluateCustomAlerts(bundle, winterAuto, 'metric');
  assert.ok(triggered.some((a) => a.id === 'space-kp' && a.metric === 'space'));
});
