import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSounding,
  buildHourlyCsv,
  calculateAuroraChance,
  calculateMoonPhase,
  computeModelConsensus,
  convertPrecip,
  convertPressure,
  convertTemp,
  convertWind,
  degreesToCompassFr,
  deriveAdvisories,
  formatTemp,
  getBeaufortScale,
  getCapeInfo,
  getEuropeanAqiInfo,
  getPollenLevel,
  getPressureTrend,
  getUvInfo,
  getWmoInfo,
} from './weatherMath';
import { interpolateColor, HEATMAP_LEGENDS, sampleBilinearGrid } from './mapHeatmap';
import type { CompleteWeatherBundle } from '../types/weather';

test('unit conversions convert accurately between metric and imperial', () => {
  assert.equal(convertTemp(0, 'imperial'), 32);
  assert.equal(convertTemp(20, 'imperial'), 68);
  assert.equal(convertTemp(20, 'metric'), 20);
  assert.equal(formatTemp(18.6, 'metric', 1), '18.6°C');
  assert.equal(formatTemp(-0.2, 'metric', 0), '0°C');
  assert.equal(Math.round(convertWind(100, 'imperial')), 62);
  assert.equal(Number(convertPressure(1013.25, 'imperial').toFixed(2)), 29.92);
  assert.equal(Number(convertPrecip(25.4, 'imperial').toFixed(2)), 1);
});

test('WMO weather codes map to accurate French descriptions', () => {
  assert.equal(getWmoInfo(0, true).label, 'Ciel dégagé');
  assert.equal(getWmoInfo(0, false).label, 'Nuit claire');
  assert.equal(getWmoInfo(65, true).severity, 'vigilance');
  assert.equal(getWmoInfo(95, true).category, 'storm');
});

test('compass directions and Beaufort scale classify wind properly', () => {
  assert.equal(degreesToCompassFr(0), 'N');
  assert.equal(degreesToCompassFr(90), 'E');
  assert.equal(degreesToCompassFr(180), 'S');
  assert.equal(degreesToCompassFr(270), 'O');
  assert.equal(degreesToCompassFr(225), 'SO');
  assert.equal(getBeaufortScale(0.5).level, 0);
  assert.equal(getBeaufortScale(55).level, 7);
  assert.equal(getBeaufortScale(120).level, 12);
});

test('air quality, UV, pollen, CAPE and pressure trend classifications work', () => {
  assert.equal(getEuropeanAqiInfo(15).label, 'Très bonne');
  assert.equal(getEuropeanAqiInfo(90).tone, 'rose');
  assert.equal(getUvInfo(8.5).label, 'Très élevé');
  assert.equal(getPollenLevel(0).label, 'Nul');
  assert.equal(getPollenLevel(75).label, 'Élevé');
  assert.equal(getCapeInfo(1500).tone, 'orange');
  assert.equal(getPressureTrend([1010, 1011, 1012, 1013]).label, 'En hausse');
  assert.equal(getPressureTrend([1015, 1014, 1013, 1012]).label, 'En baisse');
});

test('moon phase calculation produces valid illumination and French phase name', () => {
  const fullMoonDate = new Date('2025-01-13T22:27:00Z');
  const info = calculateMoonPhase(fullMoonDate);
  assert.ok(info.illumination >= 95, `Expected near full moon illumination, got ${info.illumination}`);
  assert.equal(info.label, 'Pleine lune');
});

test('multi-model 7-source consensus computes spread and confidence score', () => {
  const tight = computeModelConsensus([
    {
      time: '2026-11-26T12:00',
      ecmwfTemp: 12.0,
      gfsTemp: 12.4,
      iconTemp: 12.2,
      meteofranceTemp: 12.1,
      gemTemp: 11.9,
      ukmoTemp: 12.3,
      metNorwayTemp: 12.2,
      ecmwfPrecip: 0,
      gfsPrecip: 0,
      iconPrecip: 0,
      meteofrancePrecip: 0,
      gemPrecip: 0,
      ukmoPrecip: 0,
      metNorwayPrecip: 0,
      ecmwfWind: 15,
      gfsWind: 16,
      iconWind: 14,
      meteofranceWind: 15,
      metNorwayWind: 15,
    },
  ]);
  assert.equal(tight.label, 'Forte convergence');
  assert.ok(tight.confidencePct >= 90);
  assert.equal(tight.modelsCount, 7);
});

test('vertical sounding analyzer detects lapse rate, thermal inversion, and jet stream', () => {
  const sounding = analyzeSounding([
    { levelHpa: 1000, approxAltMeters: 110, geopotentialHeight: 120, temperature: 4, windSpeed: 10 },
    { levelHpa: 925, approxAltMeters: 800, geopotentialHeight: 820, temperature: 6.5, windSpeed: 22 },
    { levelHpa: 500, approxAltMeters: 5500, geopotentialHeight: 5520, temperature: -24, windSpeed: 85 },
    { levelHpa: 200, approxAltMeters: 11800, geopotentialHeight: 11800, temperature: -58, windSpeed: 168 },
  ]);
  assert.equal(sounding.hasInversion, true);
  assert.equal(sounding.jetStreamKmh, 168);
  assert.ok(sounding.lapseRateCPerKm !== null && sounding.lapseRateCPerKm > 4);
});

test('aurora probability scales with latitude and NOAA Kp index', () => {
  assert.ok(calculateAuroraChance(68, 4).probabilityPct >= 60);
  assert.ok(calculateAuroraChance(48, 8).probabilityPct >= 60);
  assert.ok(calculateAuroraChance(43, 1).probabilityPct <= 10);
});

test('bilinear map heatmap grid sampling and color interpolation work cleanly', () => {
  const grid = [0, 10, 20, 30]; // 2x2: SW=0, SE=10, NW=20, NE=30
  assert.equal(sampleBilinearGrid(grid, 2, 0, 0), 0);
  assert.equal(sampleBilinearGrid(grid, 2, 1, 1), 30);
  assert.equal(sampleBilinearGrid(grid, 2, 0.5, 0.5), 15);
  const rgba = interpolateColor(15, HEATMAP_LEGENDS.temperature.stops);
  assert.equal(rgba.length, 4);
  assert.ok(rgba[3] > 100);
});

test('advisories and CSV export operate cleanly on an expanded weather bundle', () => {
  const mockBundle: CompleteWeatherBundle = {
    location: { name: 'Annecy', country: 'France', latitude: 45.9, longitude: 6.12, elevation: 448 },
    utcOffsetSeconds: 3600,
    timezone: 'Europe/Paris',
    timezoneAbbreviation: 'CET',
    fetchedAt: '2026-11-26T12:00:00Z',
    source: 'live',
    activeSources: ['Open-Meteo', 'MET Norway', 'NOAA SWPC'],
    current: {
      time: '2026-11-26T12:00',
      temperature: 14,
      apparentTemperature: 12,
      relativeHumidity: 70,
      isDay: true,
      precipitation: 2,
      rain: 2,
      showers: 0,
      snowfall: 0,
      weatherCode: 63,
      cloudCover: 80,
      pressureMsl: 1005,
      surfacePressure: 1001,
      windSpeed10m: 38,
      windDirection10m: 240,
      windGusts10m: 82,
    },
    minutely15: [],
    sounding: [],
    hourly: [
      {
        time: '2026-11-26T12:00',
        temperature: 14,
        apparentTemperature: 12,
        relativeHumidity: 70,
        dewPoint: 8.5,
        precipitationProbability: 85,
        precipitation: 18,
        rain: 18,
        showers: 0,
        snowfall: 0,
        snowDepth: 0,
        weatherCode: 65,
        pressureMsl: 1005,
        surfacePressure: 1001,
        cloudCover: 90,
        cloudCoverLow: 70,
        cloudCoverMid: 40,
        cloudCoverHigh: 20,
        visibility: 8000,
        evapotranspiration: 0.1,
        et0Fao: 0.1,
        vapourPressureDeficit: 0.4,
        windSpeed10m: 40,
        windSpeed80m: 55,
        windSpeed120m: 62,
        windSpeed180m: 68,
        windDirection10m: 240,
        windDirection80m: 245,
        windGusts10m: 85,
        soilTemp0cm: 11,
        soilTemp6cm: 10.5,
        soilTemp18cm: 10,
        soilTemp54cm: 11.2,
        soilMoisture0to1cm: 0.32,
        soilMoisture3to9cm: 0.31,
        soilMoisture9to27cm: 0.3,
        uvIndex: 2.1,
        uvIndexClearSky: 3.4,
        isDay: true,
        sunshineDuration: 600,
        shortwaveRadiation: 180,
        directRadiation: 60,
        diffuseRadiation: 120,
        directNormalIrradiance: 140,
        cape: 1250,
        liftedIndex: -3,
        convectiveInhibition: 10,
        freezingLevelHeight: 2200,
        boundaryLayerHeight: 1100,
        temp850hPa: 4.5,
        temp500hPa: -19.2,
        wind200hPa: 145,
      },
    ],
    daily: [],
    airQuality: { available: true, current: null, hourly: [] },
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
      available: true,
      observedAt: null,
      kpIndex: 6.3,
      kpStatus: 'Tempête G2',
      solarWindSpeedKms: 540,
      solarWindDensity: 8.2,
      bzGsmNt: -6.1,
      geomagneticScale: 'G2',
      radioBlackoutScale: 'R0',
      solarRadiationScale: 'S0',
    },
  };

  const advisories = deriveAdvisories(mockBundle);
  assert.ok(advisories.some((a) => a.id === 'wind'));
  assert.ok(advisories.some((a) => a.id === 'rain'));
  assert.ok(advisories.some((a) => a.id === 'storm'));

  const csv = buildHourlyCsv(mockBundle);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Jet200hPa_kmh'));
  assert.ok(lines[1].startsWith('2026-11-26T12:00,14.0'));
});
