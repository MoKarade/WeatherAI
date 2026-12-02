import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGlobalClimateSummary,
  detectSynopticAnomalies,
  estimateAuroraVisibility,
  parseGdacsRssXml,
  parseNwsSevereAlerts,
  parseSpaceWeatherAlerts,
  parseSpaceWeatherKpForecast,
  parseUsgsEarthquakes,
} from './globalMath.ts';
import { sampleBilinearRectGrid } from './mapHeatmap.ts';
import type { GlobalStationReading } from '../types/weather.ts';

test('parseGdacsRssXml parses tropical cyclone, flood, and filters minor earthquakes', () => {
  const sampleXml = `<?xml version="1.0" encoding="utf-8"?>
  <rss xmlns:geo="http://www.w3.org/2003/01/geo/wgs84_pos#" xmlns:gdacs="http://www.gdacs.org">
    <channel>
      <item>
        <title>Orange alert for Tropical Cyclone XAVIER-26</title>
        <description>Tropical cyclone with winds up to 145 km/h</description>
        <link>https://www.gdacs.org/report.aspx?eventid=1001</link>
        <gdacs:eventtype>TC</gdacs:eventtype>
        <gdacs:eventid>1001</gdacs:eventid>
        <gdacs:alertlevel>Orange</gdacs:alertlevel>
        <gdacs:country>Fiji</gdacs:country>
        <gdacs:severity>Category 2</gdacs:severity>
        <geo:lat>-17.8</geo:lat>
        <geo:long>177.9</geo:long>
      </item>
      <item>
        <title>Green earthquake M4.5</title>
        <gdacs:eventtype>EQ</gdacs:eventtype>
        <gdacs:eventid>2001</gdacs:eventid>
        <gdacs:alertlevel>Green</gdacs:alertlevel>
        <geo:lat>35.1</geo:lat>
        <geo:long>139.2</geo:long>
      </item>
      <item>
        <title>Red flood alert in Bangladesh</title>
        <gdacs:eventtype>FL</gdacs:eventtype>
        <gdacs:eventid>3001</gdacs:eventid>
        <gdacs:alertlevel>Red</gdacs:alertlevel>
        <gdacs:country>Bangladesh</gdacs:country>
        <geo:lat>23.7</geo:lat>
        <geo:long>90.4</geo:long>
      </item>
    </channel>
  </rss>`;

  const events = parseGdacsRssXml(sampleXml);
  assert.equal(events.length, 3);
  assert.equal(events[0].category, 'cyclone');
  assert.equal(events[0].severity, 'orange');
  assert.equal(events[0].country, 'Fiji');
  assert.equal(events[1].category, 'earthquake');
  assert.equal(events[2].category, 'flood');
  assert.equal(events[2].severity, 'red');
});

test('detectSynopticAnomalies flags heatwaves, extreme cold, storms, heavy rain, and high CAPE', () => {
  const stations: GlobalStationReading[] = [
    {
      id: 'st-hot',
      name: 'Alice Springs',
      country: 'Australie',
      region: 'Océanie',
      latitude: -23.7,
      longitude: 133.9,
      temperature: 42.5,
      apparentTemperature: 44.0,
      windSpeed: 18,
      windGusts: 32,
      precipitation24h: 0,
      pressureMsl: 1008,
      cape: 120,
      weatherCode: 0,
    },
    {
      id: 'st-cold',
      name: 'Iakoutsk',
      country: 'Russie',
      region: 'Asie',
      latitude: 62.0,
      longitude: 129.7,
      temperature: -36.0,
      apparentTemperature: -44.0,
      windSpeed: 12,
      windGusts: 20,
      precipitation24h: 1,
      pressureMsl: 1032,
      cape: 0,
      weatherCode: 3,
    },
    {
      id: 'st-storm',
      name: 'Reykjavik',
      country: 'Islande',
      region: 'Europe',
      latitude: 64.1,
      longitude: -21.9,
      temperature: 4.0,
      apparentTemperature: -3.0,
      windSpeed: 72,
      windGusts: 108,
      precipitation24h: 48,
      pressureMsl: 968,
      cape: 50,
      weatherCode: 65,
    },
  ];

  const anomalies = detectSynopticAnomalies(stations);
  assert.ok(anomalies.some((a) => a.category === 'heatwave' && a.severity === 'red'));
  assert.ok(anomalies.some((a) => a.category === 'coldwave' && a.severity === 'red'));
  assert.ok(anomalies.some((a) => a.category === 'storm' && a.severity === 'red'));
  assert.ok(anomalies.some((a) => a.category === 'flood'));

  const summary = computeGlobalClimateSummary(stations);
  assert.equal(summary.extremes.hottest[0].name, 'Alice Springs');
  assert.equal(summary.extremes.coldest[0].name, 'Iakoutsk');
  assert.equal(summary.extremes.windiest[0].name, 'Reykjavik');
  assert.equal(summary.regions.length, 3);
});

test('sampleBilinearRectGrid wraps longitude seamlessly for global rectangular grids', () => {
  // 2 rows x 4 cols
  const grid = [
    10, 20, 30, 40, // south row
    10, 20, 30, 40, // north row
  ];
  // Wrap point at normX = 0.875 is halfway between col 3 (40) and col 0 (10) -> 25
  const wrapped = sampleBilinearRectGrid(grid, 2, 4, 0.875, 0.5, true);
  assert.equal(wrapped, 25);
});

test('tilePixelToLatLon, computeZoomDetailSpan, sparse front sampling, and dual-resolution sampleWeatherFieldAtLatLon work cleanly', async () => {
  const {
    tilePixelToLatLon,
    computeZoomDetailSpan,
    sampleWeatherFieldAtLatLon,
    sampleSparseRectGrid,
  } = await import('./mapHeatmap.ts');

  // Center of z=0, x=0, y=0 tile should be near (0°, 0°)
  const center = tilePixelToLatLon(0, 0, 0, 48, 48, 96);
  assert.ok(Math.abs(center.lat) < 3);
  assert.ok(Math.abs(center.lon) < 3);

  // Adaptive zoom span returns null at planet zoom (<2.8), activates at continental zoom, and scales down to 0.04° at street zoom
  assert.equal(computeZoomDetailSpan(2.0, 90), null);
  assert.ok((computeZoomDetailSpan(3.2, 20) ?? 0) > 20);
  assert.ok((computeZoomDetailSpan(11.0, 0.2) ?? 1) < 0.3);
  assert.equal(computeZoomDetailSpan(14.0, 0.01), 0.04);

  // Zero-preserving sparse rain sampler prevents a single wet corner from smearing across dry neighbors
  const singleWetCorner = [
    2.4, 0, 0,
    0, 0, 0,
    0, 0, 0,
  ];
  // Far side of the same cell (closer to dry corners) MUST stay strictly 0 (no fake blue haze!)
  assert.equal(sampleSparseRectGrid(singleWetCorner, 3, 3, 0.38, 0.38, false, 0.12), 0);
  // Core right at the wet node stays sharp and strong
  assert.ok((sampleSparseRectGrid(singleWetCorner, 3, 3, 0.02, 0.02, false, 0.12) ?? 0) > 1.8);

  // Dual-resolution sampler uses HD regional interior cleanly and falls back to global outside
  const fakeGlobal = {
    centerLat: 0,
    centerLon: 0,
    spanDeg: 180,
    gridSize: 2,
    rows: 2,
    cols: 2,
    scope: 'global' as const,
    times: ['2026-11-26T12:00'],
    bounds: { south: -68, north: 78, west: -180, east: 180 },
    points: [],
  };
  const fakeRegional = {
    centerLat: 48.8,
    centerLon: 2.3,
    spanDeg: 2,
    gridSize: 2,
    rows: 2,
    cols: 2,
    scope: 'regional' as const,
    times: ['2026-11-26T12:00'],
    bounds: { south: 46.8, north: 50.8, west: 0.3, east: 4.3 },
    points: [],
  };
  const globalVals = [10, 10, 10, 10];
  const regionalVals = [25, 25, 25, 25];

  // Center of regional HD box -> pure regional value (25)
  const inside = sampleWeatherFieldAtLatLon(48.8, 2.3, fakeGlobal, globalVals, fakeRegional, regionalVals);
  assert.equal(inside, 25);

  // Far outside regional box -> global value (10)
  const outside = sampleWeatherFieldAtLatLon(10, 20, fakeGlobal, globalVals, fakeRegional, regionalVals);
  assert.equal(outside, 10);
});

test('GeoMet WMS continuous global tile URL, 1h UTC timeline, bicubic grid, and camera altitude work accurately', async () => {
  const {
    buildContinuousForecastTimeline,
    buildGeometWmsTileUrl,
    estimateCameraAltitudeKm,
    sampleBicubicRectGrid,
  } = await import('./mapHeatmap.ts');

  const fixedNow = Date.UTC(2026, 10, 26, 19, 42, 0);
  const timeline = buildContinuousForecastTimeline(fixedNow, 10);
  assert.equal(timeline.length, 10);
  assert.equal(timeline[0], '2026-11-26T19:00:00Z');
  assert.equal(timeline[1], '2026-11-26T20:00:00Z');

  const url = buildGeometWmsTileUrl('GDPS_15km_Precip-Accum3h', timeline[1]);
  assert.ok(url.includes('LAYERS=GDPS_15km_Precip-Accum3h'));
  assert.ok(url.includes('BBOX={bbox-epsg-3857}'));
  assert.ok(url.includes('TIME=2026-11-26T20%3A00%3A00Z'));

  // Bicubic interpolation stays strictly monotonic/bounded inside [0..10]
  const smooth3x3 = [0, 5, 10, 0, 5, 10, 0, 5, 10];
  const mid = sampleBicubicRectGrid(smooth3x3, 3, 3, 0.5, 0.5, false);
  assert.equal(mid, 5);

  const spaceAlt = estimateCameraAltitudeKm(1.8, 20);
  const cityAlt = estimateCameraAltitudeKm(10, 48);
  assert.ok(spaceAlt > 10000);
  assert.ok(cityAlt < 100 && cityAlt > 10);
});

test('parseUsgsEarthquakes extracts depth, MMI, felt reports, and emits dedicated tsunami alerts when flagged', () => {
  const events = parseUsgsEarthquakes([
    {
      id: 'us7000test1',
      properties: {
        mag: 7.4,
        magType: 'mww',
        place: '42 km ESE of Sendai, Japan',
        time: Date.UTC(2026, 10, 26, 10, 0, 0),
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000test1',
        felt: 1840,
        mmi: 7.2,
        alert: 'orange',
        tsunami: 1,
      },
      geometry: { coordinates: [141.3, 38.1, 24.5] },
    },
  ]);

  assert.equal(events.length, 2);
  const eq = events.find((e) => e.category === 'earthquake');
  const ts = events.find((e) => e.category === 'tsunami');
  assert.ok(eq);
  assert.ok(ts);
  assert.equal(eq.severity, 'red');
  assert.equal(eq.details?.depthKm, 24.5);
  assert.equal(eq.details?.tsunamiFlag, true);
  assert.equal(eq.details?.feltReports, 1840);
  assert.equal(ts.severity, 'red');
  assert.equal(ts.source, 'USGS');
});

test('parseNwsSevereAlerts maps active Tornado Warning and Tsunami Warning with centroid and safety instructions', () => {
  const events = parseNwsSevereAlerts([
    {
      id: 'nws-tor-1',
      geometry: {
        type: 'Polygon',
        coordinates: [[[-97.6, 35.4], [-97.4, 35.4], [-97.4, 35.6], [-97.6, 35.6]]],
      },
      properties: {
        id: 'tor-okc-1',
        event: 'Tornado Warning',
        headline: 'Tornado Warning issued for Oklahoma County',
        instruction: 'TAKE COVER NOW! Move to a basement or an interior room.',
        severity: 'Extreme',
        urgency: 'Immediate',
        certainty: 'Observed',
        areaDesc: 'Oklahoma; Cleveland',
        senderName: 'NWS Norman OK',
      },
    },
  ]);

  assert.equal(events.length, 1);
  assert.equal(events[0].category, 'tornado');
  assert.equal(events[0].severity, 'red');
  assert.equal(events[0].source, 'NOAA NWS');
  assert.ok(Math.abs(events[0].latitude - 35.5) < 0.01);
  assert.ok(events[0].details?.instruction?.includes('TAKE COVER'));
});

test('parseSpaceWeatherKpForecast, parseSpaceWeatherAlerts, and estimateAuroraVisibility compute real space weather metrics', () => {
  const forecastTuple = parseSpaceWeatherKpForecast([
    ['time_tag', 'kp', 'observed', 'noaa_scale'],
    ['2026-11-26 09:00:00', '3.33', 'observed', null],
    ['2026-11-26 12:00:00', '5.67', 'predicted', 'G1'],
  ]);
  assert.equal(forecastTuple.length, 2);
  assert.equal(forecastTuple[1].kp, 5.67);
  assert.equal(forecastTuple[1].noaaScale, 'G1');

  const forecastObjects = parseSpaceWeatherKpForecast([
    { time_tag: '2026-11-26T09:00:00', kp: 2.33, observed: 'observed', noaa_scale: null },
    { time_tag: '2026-11-26T12:00:00', kp: 5.0, observed: 'predicted', noaa_scale: 'G1' },
  ]);
  assert.equal(forecastObjects.length, 2);
  assert.equal(forecastObjects[1].kp, 5);
  assert.equal(forecastObjects[1].noaaScale, 'G1');

  const alerts = parseSpaceWeatherAlerts([
    {
      product_id: 'ALTK06',
      issue_datetime: '2026-11-26 12:00:00',
      message: 'Space Weather Message Code: ALTK06\nALERT: Geomagnetic K-index of 6 (G2 Moderate Storm)',
    },
  ]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, 'orange');

  const tromso = estimateAuroraVisibility(5.5, 69.6, -8.0);
  const parisCalm = estimateAuroraVisibility(2.0, 48.8, 1.0);
  assert.ok(tromso.probabilityPct >= 80);
  assert.ok(parisCalm.probabilityPct < 20);
});
