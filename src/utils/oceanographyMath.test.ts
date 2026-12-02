import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAJOR_OCEAN_CURRENTS,
  GLOBAL_TIDE_STATIONS,
  ROGUE_WAVE_HOTSPOTS,
  analyzeTideSeries,
  assessRogueWaveRisk,
  buildGlobalOceanCurrentsGeoJson,
  buildGlobalTideStationsGeoJson,
  buildGlobalRogueWaveZonesGeoJson,
  buildOceanCurrentStreamlineGeometry,
  buildOceanCurrentVectorsGeoJson,
  buildDynamicRogueWaveSimulation,
  computeEkmanDriftVector,
  buildHazardShockwaveGeoJson,
  estimateTidalCoefficient,
} from './oceanographyMath.ts';
import type {
  GlobalWeatherEvent,
  MarinePoint,
  OceanLiveResponse,
  RegionalForecastGridResponse,
} from '../types/weather.ts';

describe('oceanographyMath — Tides, Ocean Currents, Rogue Waves & Hazard Shockwaves', () => {
  it('computes French tidal coefficient in realistic 20..120 range', () => {
    const spring = estimateTidalCoefficient(Date.UTC(2025, 0, 29, 12, 0)); // near New Moon
    const neap = estimateTidalCoefficient(Date.UTC(2025, 1, 5, 12, 0)); // near First Quarter
    assert.ok(spring.coefficient >= 20 && spring.coefficient <= 120);
    assert.ok(neap.coefficient >= 20 && neap.coefficient <= 120);
    assert.ok(spring.coefficient > neap.coefficient, 'Spring tide coefficient must exceed neap tide');
  });

  it('analyzes real Open-Meteo sea_level_height_msl tide series and detects high/low extrema', () => {
    const hourly: MarinePoint[] = Array.from({ length: 24 }, (_, h) => ({
      time: `2025-05-01T${String(h).padStart(2, '0')}:00`,
      waveHeight: 1.8,
      waveDirection: 270,
      wavePeriod: 10,
      windWaveHeight: 0.7,
      swellWaveHeight: 1.5,
      swellWaveDirection: 280,
      swellWavePeriod: 11,
      secondarySwellHeight: 0.3,
      oceanCurrentVelocity: 0.6,
      oceanCurrentDirection: 90,
      seaSurfaceTemperature: 14.5,
      seaLevelHeightMsl: Number((2.2 * Math.sin((h / 12.42) * Math.PI * 2)).toFixed(2)),
      wavePeakPeriod: 11.2,
    }));

    const result = analyzeTideSeries(hourly, 48.38, -4.49, '2025-05-01T00:00:00Z');
    assert.equal(result.sourceMode, 'open-meteo-msl');
    assert.equal(result.trend, 'rising');
    assert.ok(result.tidalRangeM > 3.5);
    assert.ok(result.nextHigh !== null, 'Must detect next high tide');
    assert.ok(result.nextLow !== null, 'Must detect next low tide');
    assert.equal(result.series.length, 24);
  });

  it('falls back gracefully to harmonic astronomical tides when MSL data is absent', () => {
    const result = analyzeTideSeries([], 48.38, -4.49, '2025-05-01T06:00:00Z');
    assert.equal(result.sourceMode, 'harmonic-astronomical');
    assert.equal(result.series.length, 24);
    assert.ok(result.tidalRangeM > 1.0);
    assert.ok(result.nextHigh !== null || result.nextLow !== null);
  });

  it('increases rogue wave risk dramatically under opposing ocean current and steep high seas', () => {
    const calm = assessRogueWaveRisk({
      waveHeight: 0.8,
      wavePeriod: 9.5,
      waveDirection: 270,
      windWaveHeight: 0.4,
      swellWaveHeight: 0.6,
      swellWaveDirection: 265,
      oceanCurrentVelocity: 0.2,
      oceanCurrentDirection: 90,
    });

    const agulhasStorm = assessRogueWaveRisk({
      waveHeight: 5.5,
      wavePeriod: 10.2,
      waveDirection: 45, // swell coming from NE -> propagating SW
      windWaveHeight: 3.1,
      swellWaveHeight: 4.5,
      swellWaveDirection: 120, // cross-sea
      oceanCurrentVelocity: 2.3,
      oceanCurrentDirection: 45, // current flowing NE -> head-on opposition!
    });

    assert.equal(calm.level, 'Faible');
    assert.ok(agulhasStorm.riskScore >= 72, `Expected extreme risk, got ${agulhasStorm.riskScore}`);
    assert.equal(agulhasStorm.level, 'Extrême');
    assert.ok(agulhasStorm.maxExpectedWaveM >= agulhasStorm.rogueThresholdM);
    assert.ok(agulhasStorm.opposingCurrentFactor > 0.8);
  });

  it('builds valid GeoJSON collections for global currents, tide stations, and rogue wave zones', () => {
    const currents = buildGlobalOceanCurrentsGeoJson();
    assert.equal(currents.features.length, MAJOR_OCEAN_CURRENTS.length);
    assert.ok(currents.features.some((f) => f.properties?.id === 'gulf-stream'));
    assert.ok(currents.features.some((f) => f.properties?.id === 'agulhas-current'));

    const tides = buildGlobalTideStationsGeoJson('2025-05-01T12:00:00Z');
    assert.equal(tides.features.length, GLOBAL_TIDE_STATIONS.length);
    assert.ok(tides.features.every((f) => typeof f.properties?.badge === 'string'));

    const rogue = buildGlobalRogueWaveZonesGeoJson(null, 0);
    assert.equal(rogue.features.length, ROGUE_WAVE_HOTSPOTS.length);
    assert.ok(rogue.features.every((f) => Number(f.properties?.hmaxM) > 0));
  });

  it('deflects Ekman drift right in NH and left in SH and builds WebGL2 ocean current streamlines', () => {
    const nh = computeEkmanDriftVector(54, 270, 45);
    const sh = computeEkmanDriftVector(54, 270, -45);
    assert.ok(nh.speedMs > 0.3);
    assert.ok(nh.northMs < 0);
    assert.ok(sh.northMs > 0);

    const mockLive: OceanLiveResponse = {
      fetchedAt: '2026-12-02T12:00:00Z',
      source: 'Open-Meteo Marine (CMEMS / NOAA)',
      liveCount: 2,
      stations: [
        {
          id: 'gs-hatteras',
          name: 'Cap Hatteras',
          basin: 'Atlantique Nord',
          latitude: 35.4,
          longitude: -74.0,
          currentSpeedMs: 1.9,
          currentDirectionDeg: 48,
          seaSurfaceTempC: 24.1,
          waveHeightM: 3.8,
          wavePeriodS: 10.1,
          waveDirectionDeg: 225,
          windWaveHeightM: 1.8,
          swellHeightM: 3.1,
          swellDirectionDeg: 230,
        },
        {
          id: 'storm-mid-atl',
          name: 'Dépression Atlantique Central',
          basin: 'Atlantique Nord',
          latitude: 48.0,
          longitude: -32.0,
          currentSpeedMs: 0.9,
          currentDirectionDeg: 65,
          seaSurfaceTempC: 11.4,
          waveHeightM: 4.8,
          wavePeriodS: 11.2,
          waveDirectionDeg: 245,
          windWaveHeightM: 2.9,
          swellHeightM: 3.9,
          swellDirectionDeg: 280,
        },
      ],
    };

    const mockGrid: RegionalForecastGridResponse = {
      centerLat: 45,
      centerLon: -30,
      spanDeg: 90,
      gridSize: 2,
      times: ['2026-12-02T12:00:00Z'],
      bounds: { south: 0, west: -90, north: 70, east: 30 },
      points: [
        {
          latitude: 48.0,
          longitude: -32.0,
          temperatures: [9],
          windSpeeds: [74],
          windDirections: [260],
          windGusts: [96],
          precipitations: [5],
          snowfalls: [0],
          pressures: [978],
          cloudCovers: [95],
          uvIndices: [1],
          capes: [200],
          eaqis: [20],
        },
      ],
    };

    const geom = buildOceanCurrentStreamlineGeometry(mockLive, mockGrid, 0, false);
    assert.ok(geom.streamlineCount >= MAJOR_OCEAN_CURRENTS.length * 5);
    assert.ok(geom.vertexCount > 400);
    assert.equal(geom.vertices.length, geom.vertexCount * 8);

    const sim = buildDynamicRogueWaveSimulation(mockLive, mockGrid, 0, 0.45);
    assert.ok(sim.zones.features.length >= ROGUE_WAVE_HOTSPOTS.length + 1);
    assert.ok(sim.zones.features.some((f) => f.properties?.isDynamicStorm === true));
    assert.equal(sim.waveFronts.features.length, sim.zones.features.length * 3);
    assert.ok(sim.crestPeaks.features.length > 0);

    const vecField = buildOceanCurrentVectorsGeoJson(mockLive, mockGrid, 0, 0.25);
    assert.equal(vecField.stations.features.length, mockLive.stations.length);
    assert.equal(vecField.arrows.features.length, mockLive.stations.length * 2);
    const hatteras = vecField.stations.features.find((f) => f.properties?.id === 'gs-hatteras');
    assert.ok(hatteras);
    assert.ok(Number(hatteras.properties?.speedMs) > 1.5);
    assert.ok(typeof hatteras.properties?.directionDeg === 'number');
    assert.ok(String(hatteras.properties?.badge).includes('m/s'));
  });

  it('generates animated P/S seismic shockwaves and triple tsunami wave fronts', () => {
    const mockEvents: GlobalWeatherEvent[] = [
      {
        id: 'eq-1',
        title: 'Séisme M6.8 Japon',
        category: 'earthquake',
        severity: 'red',
        latitude: 38.3,
        longitude: 142.4,
        date: '2025-05-01T12:00:00Z',
        magnitude: 'M 6.8',
        description: 'Séisme majeur',
        source: 'USGS',
        details: { depthKm: 24, tsunamiFlag: true },
      },
      {
        id: 'cyc-1',
        title: 'Cyclone Tropical',
        category: 'cyclone',
        severity: 'orange',
        latitude: 18.5,
        longitude: -65.2,
        date: '2025-05-01T12:00:00Z',
        description: 'Cyclone',
        source: 'GDACS ONU',
      },
    ];

    const fc = buildHazardShockwaveGeoJson(mockEvents, 0.35);
    // eq-1 has tsunamiFlag -> 3 tsunami rings + 1 p-wave + 1 s-wave = 5 features; cyc-1 -> 1 feature = 6 total
    assert.equal(fc.features.length, 6);
    assert.equal(fc.features.filter((f) => f.properties?.hazardKind === 'tsunami').length, 3);
    assert.equal(fc.features.filter((f) => f.properties?.hazardKind === 'p-wave').length, 1);
    assert.equal(fc.features.filter((f) => f.properties?.hazardKind === 's-wave').length, 1);
  });
});
