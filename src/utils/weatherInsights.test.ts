import test from 'node:test';
import assert from 'node:assert/strict';
import type { CompleteWeatherBundle, RegionalForecastGridResponse } from '../types/weather';
import {
  analyzeViewportAtmosphere,
  classifyRainRateFr,
  computePracticalApplications,
} from './weatherInsights';

function createRainyGrid(): RegionalForecastGridResponse {
  return {
    centerLat: 47,
    centerLon: 2,
    spanDeg: 8,
    gridSize: 2,
    rows: 2,
    cols: 2,
    bounds: { south: 43, north: 51, west: -2, east: 6 },
    times: [
      '2026-11-26T12:00',
      '2026-11-26T15:00',
      '2026-11-26T18:00',
      '2026-11-26T21:00',
    ],
    points: [
      {
        latitude: 44,
        longitude: 0,
        temperatures: [14, 15, 13, 11],
        windSpeeds: [18, 22, 26, 20],
        windDirections: [240, 245, 250, 240],
        windGusts: [32, 38, 45, 34],
        precipitations: [0.0, 0.4, 1.2, 0.2],
        snowfalls: [0, 0, 0, 0],
        pressures: [1014, 1012, 1009, 1011],
        cloudCovers: [50, 75, 95, 70],
        uvIndices: [3.2, 2.0, 0, 0],
        capes: [40, 80, 150, 60],
        eaqis: [20, 20, 18, 18],
      },
      {
        latitude: 44,
        longitude: 5,
        temperatures: [18, 19, 16, 14],
        windSpeeds: [24, 28, 35, 25],
        windDirections: [220, 225, 230, 225],
        windGusts: [42, 48, 60, 44],
        precipitations: [0.6, 1.8, 3.8, 1.0],
        snowfalls: [0, 0, 0, 0],
        pressures: [1010, 1007, 1003, 1006],
        cloudCovers: [80, 95, 100, 85],
        uvIndices: [2.5, 1.5, 0, 0],
        capes: [180, 350, 720, 220],
        eaqis: [24, 22, 20, 20],
      },
      {
        latitude: 50,
        longitude: 0,
        temperatures: [8, 9, 7, 6],
        windSpeeds: [32, 38, 48, 35],
        windDirections: [260, 265, 270, 260],
        windGusts: [52, 62, 74, 58],
        precipitations: [1.4, 2.6, 4.4, 1.6],
        snowfalls: [0, 0, 0, 0],
        pressures: [1002, 999, 996, 1000],
        cloudCovers: [95, 100, 100, 90],
        uvIndices: [1.0, 0.5, 0, 0],
        capes: [60, 120, 250, 80],
        eaqis: [18, 16, 15, 16],
      },
      {
        latitude: 50,
        longitude: 5,
        temperatures: [10, 11, 9, 8],
        windSpeeds: [26, 30, 36, 28],
        windDirections: [250, 255, 260, 250],
        windGusts: [44, 50, 58, 46],
        precipitations: [0.2, 0.9, 2.0, 0.6],
        snowfalls: [0, 0, 0, 0],
        pressures: [1006, 1004, 1001, 1003],
        cloudCovers: [75, 85, 95, 80],
        uvIndices: [1.5, 0.8, 0, 0],
        capes: [50, 90, 180, 70],
        eaqis: [22, 21, 19, 20],
      },
    ],
  };
}

test('analyzeViewportAtmosphere detects active rain fronts, 24h peak intensification, and practical actions', () => {
  assert.equal(classifyRainRateFr(0), 'Temps sec');
  assert.equal(classifyRainRateFr(0.25), 'Bruine / Pluie faible');
  assert.equal(classifyRainRateFr(1.2), 'Pluie modérée');
  assert.equal(classifyRainRateFr(3.5), 'Fortes averses');

  const grid = createRainyGrid();
  const analysis = analyzeViewportAtmosphere(
    grid,
    null,
    0,
    { south: 42, north: 52, west: -3, east: 7 },
    5.0,
    'metric'
  );

  assert.ok(analysis !== null);
  assert.equal(analysis.rainyAreaPct, 74); // Cosine-latitude area-weighted coverage (3 of 4 cells >= 0.15 mm/h)
  assert.ok(analysis.meshSpacingKm > 0);
  assert.equal(analysis.gridPointCount, 4);
  assert.equal(analysis.rainMaxMmH, 1.4);
  assert.deepEqual(analysis.rainPeakPoint, { lat: 50, lon: 0, value: 1.4 });
  assert.equal(analysis.rainNext24hPeakMmH, 4.4);
  assert.equal(analysis.rainNext24hPeakOffsetH, 6); // 2 steps * 3h
  assert.ok(analysis.rainEvolutionSummary.includes('+6 h'));
  assert.equal(analysis.tempMinC, 8);
  assert.equal(analysis.tempMaxC, 18);
  assert.equal(analysis.thermalContrastC, 10);
  assert.ok(analysis.applications.length >= 2);
});

test('computePracticalApplications produces 6 concrete scored recommendations with optimal windows', () => {
  const hourly = Array.from({ length: 48 }, (_, i) => ({
    time: `2026-11-${i < 24 ? '26' : '27'}T${String(i % 24).padStart(2, '0')}:00`,
    temperature: i >= 12 && i <= 16 ? 18 : 9,
    apparentTemperature: i >= 12 && i <= 16 ? 17 : 7,
    humidity: 65,
    dewPoint: 6,
    precipitation: i >= 18 && i <= 21 ? 2.4 : 0,
    precipitationProbability: i >= 18 && i <= 21 ? 85 : 10,
    rain: i >= 18 && i <= 21 ? 2.4 : 0,
    snowfall: 0,
    weatherCode: i >= 18 && i <= 21 ? 63 : 2,
    pressureMsl: 1015,
    cloudCover: 35,
    cloudCoverLow: 20,
    cloudCoverMid: 10,
    cloudCoverHigh: 5,
    visibility: 18000,
    windSpeed10m: 12,
    windSpeed80m: 20,
    windDirection10m: 240,
    windGusts10m: 24,
    uvIndex: i === 13 ? 4.5 : 1.0,
    solarRadiation: i >= 10 && i <= 16 ? 420 : 0,
    directRadiation: 300,
    cape: 40,
    freezingLevelHeight: 2200,
    evapotranspiration: 0.2,
    soilTemp0cm: 10,
    soilMoisture0to1cm: 0.2,
    isDay: i % 24 >= 8 && i % 24 <= 17,
  }));

  const mockBundle = {
    location: { name: 'Paris', country: 'France', latitude: 48.85, longitude: 2.35 },
    timezone: 'Europe/Paris',
    timezoneAbbreviation: 'CET',
    fetchedAt: '2026-11-26T12:00:00Z',
    current: {
      time: '2026-11-26T12:00',
      temperature: 17,
      apparentTemperature: 16,
      humidity: 60,
      dewPoint: 9,
      isDay: true,
      precipitation: 0,
      rain: 0,
      snowfall: 0,
      weatherCode: 2,
      cloudCover: 30,
      pressureMsl: 1016,
      surfacePressure: 1012,
      windSpeed10m: 12,
      windDirection10m: 240,
      windGusts10m: 22,
      visibility: 20000,
    },
    hourly,
    minutely15: [],
    sounding: { times: [], levels: [] },
    daily: [],
    airQuality: {
      current: {
        europeanAqi: 22,
        usAqi: 24,
        pm25: 6,
        pm10: 12,
        no2: 14,
        o3: 45,
        so2: 2,
        co: 210,
        dust: 2,
        uvIndex: 4.5,
      },
      hourly: [],
    },
    marine: { available: false, hourly: [] },
    hydrology: { available: false, daily: [] },
    models: {
      availableModels: ['ECMWF', 'GFS', 'ICON'],
      hourly: [
        { time: '2026-11-26T12:00', ecmwfTemp: 17, gfsTemp: 17.5, iconTemp: 16.8, gemTemp: null, meteofranceTemp: null, ukmoTemp: null, metNorwayTemp: null, ecmwfPrecip: 0, gfsPrecip: 0, iconPrecip: 0, gemPrecip: null, meteofrancePrecip: null, ukmoPrecip: null, ecmwfWind: 12, gfsWind: 14, iconWind: 13 },
      ],
    },
    ensemble: { hourly: [] },
    metNorway: { available: false, updatedAt: null, next1hSummary: null, next6hPrecip: null, hourly: [] },
    spaceWeather: { kpIndex: 2, kpScale: 'G0', solarWindSpeed: 380, bz: 1, flareRisk: 'Faible', updatedAt: '' },
    sources: [],
  } as unknown as CompleteWeatherBundle;

  const cards = computePracticalApplications(mockBundle, 'metric');
  assert.equal(cards.length, 6);
  const outdoor = cards.find((c) => c.id === 'outdoor')!;
  const mobility = cards.find((c) => c.id === 'mobility')!;
  const reliability = cards.find((c) => c.id === 'reliability')!;

  assert.ok(outdoor.score >= 70, `Expected good outdoor score, got ${outdoor.score}`);
  assert.ok(mobility.bestWindow.includes('18'), `Expected rain arrival window around 18h, got ${mobility.bestWindow}`);
  assert.ok(reliability.score >= 80, `Expected high model consensus score, got ${reliability.score}`);
});
