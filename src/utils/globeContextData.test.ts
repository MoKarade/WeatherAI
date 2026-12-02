import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEventGlobeContextCard,
  buildSpacePointGlobeContextCard,
  buildSpaceZoneGlobeContextCard,
} from './globeContextData';
import type { GlobalWeatherEvent, SpaceWeatherData } from '../types/weather';
import type { SpaceGlobePointProperties } from './orbitalSpace';

const sampleHurricane: GlobalWeatherEvent = {
  id: 'nhc-1',
  title: 'Ouragan Helena (Cat. 3)',
  category: 'cyclone',
  severity: 'red',
  source: 'NOAA NHC',
  latitude: 23.4,
  longitude: -72.1,
  date: '2026-11-30T09:00:00Z',
  description: 'Système cyclonique majeur se déplaçant vers le nord-ouest.',
  country: 'Bahamas',
  magnitude: 'Cat. 3',
  link: 'https://www.nhc.noaa.gov',
  track: [
    { lat: 21.0, lon: -68.0, date: '2026-11-29T09:00:00Z' },
    { lat: 23.4, lon: -72.1, date: '2026-11-30T09:00:00Z' },
  ],
  details: {
    windKts: 105,
    pressureHpa: 954,
    movement: 'NW à 18 km/h',
    instruction: 'Mise à l’abri recommandée sur le littoral.',
  },
};

const sampleSpace: SpaceWeatherData = {
  available: true,
  observedAt: '2026-11-30T12:00:00Z',
  kpIndex: 5.2,
  kpStatus: 'Tempête géomagnétique mineure (G1)',
  solarWindSpeedKms: 580,
  solarWindDensity: 7.5,
  bzGsmNt: -6.1,
  btNt: 9.8,
  f107Flux: 155,
  auroraOvalLatitudeDeg: 54,
  geomagneticScale: 'G1',
  radioBlackoutScale: 'R1',
  solarRadiationScale: 'S0',
  nearEarthAsteroids: [
    {
      id: '2026-wk3',
      name: '2026 WK3',
      closeApproachUtc: '2026-11-30T20:00:00Z',
      distanceLd: 1.48,
      distanceKm: 568900,
      velocityKms: 9.2,
      estimatedDiameterM: 22,
      absoluteMagnitudeH: 26.1,
      isPotentiallyHazardous: false,
      subEarthLat: -4.2,
      subEarthLon: 3.8,
      trajectoryArc: [],
    },
  ],
};

test('buildEventGlobeContextCard extracts structured hurricane details, safety note, and track count', () => {
  const card = buildEventGlobeContextCard(sampleHurricane);
  assert.equal(card.kind, 'weather-event');
  assert.equal(card.severityTone, 'critical');
  assert.equal(card.severityLabel, 'Alerte Rouge');
  assert.ok(card.metrics.some((m) => m.label === 'Vents soutenus' && m.value.includes('194 km/h')));
  assert.ok(card.metrics.some((m) => m.label === 'Pression centrale' && m.value === '954 hPa'));
  assert.equal(card.safetyNote, 'Mise à l’abri recommandée sur le littoral.');
});

test('buildSpaceZoneGlobeContextCard formats auroral oval, SAA radiation, and daylight radio zones', () => {
  const auroraCard = buildSpaceZoneGlobeContextCard('aurora-north', 62.5, 14.2, sampleSpace, 20);
  assert.equal(auroraCard.kind, 'space-zone');
  assert.equal(auroraCard.spaceTopic, 'aurora');
  assert.ok(auroraCard.title.includes('Boréales'));
  assert.ok(auroraCard.safetyNote?.includes('20%'));

  const saaCard = buildSpaceZoneGlobeContextCard('saa-radiation', -24.0, -45.0, sampleSpace);
  assert.equal(saaCard.spaceTopic, 'geomagnetic');
  assert.ok(saaCard.title.includes('Atlantique Sud'));

  const radioCard = buildSpaceZoneGlobeContextCard('daylight-radio', 12.0, 20.0, sampleSpace);
  assert.ok(radioCard.severityLabel.includes('R1'));
});

test('buildSpacePointGlobeContextCard enriches asteroid marker with NASA CNEOS distance and safety note', () => {
  const pt: SpaceGlobePointProperties = {
    id: 'neo-2026-wk3',
    kind: 'asteroid',
    topic: 'asteroids',
    title: 'Astéroïde 2026 WK3',
    subtitle: '1.48 DL · 9.2 km/s',
    detail: 'Passage sûr au-delà de l’orbite lunaire.',
    color: '#fbbf24',
    scale: 1,
    lat: -4.2,
    lon: 3.8,
  };
  const card = buildSpacePointGlobeContextCard(pt, sampleSpace);
  assert.equal(card.kind, 'space-object');
  assert.ok(card.metrics.some((m) => m.label === 'Distance min.' && m.value === '1.48 DL'));
  assert.ok(card.safetyNote?.includes('aucun risque'));
});
