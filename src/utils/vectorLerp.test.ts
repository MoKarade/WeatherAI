import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lerpCoordinateList,
  lerpLonLat,
  lerpOceanCurrentVectors,
  lerpShockwaveFrames,
} from './vectorLerp.ts';
import type { GeoJsonFeatureCollection, GeoJsonLineFeature } from './oceanographyMath.ts';
import type { ShockwaveFrameResult } from './shockwaveAnimation.ts';

test('lerpLonLat interpolates cleanly and takes the shortest arc across the ±180° antimeridian', () => {
  const mid = lerpLonLat([-70, 40], [-60, 44], 0.5);
  assert.deepEqual(mid, [-65, 42]);

  // Crossing antimeridian from 178°E to -178°W (total span 4° eastward, midpoint = ±180°)
  const anti = lerpLonLat([178, 10], [-178, 14], 0.5);
  assert.ok(Math.abs(Math.abs(anti[0]) - 180) < 0.01, `Expected ±180, got ${anti[0]}`);
  assert.equal(anti[1], 12);
});

test('lerpCoordinateList handles matching and differing polyline lengths without NaN', () => {
  const a: Array<[number, number]> = [
    [0, 0],
    [10, 10],
  ];
  const b: Array<[number, number]> = [
    [2, 4],
    [12, 14],
  ];
  assert.deepEqual(lerpCoordinateList(a, b, 0.5), [
    [1, 2],
    [11, 12],
  ]);

  const c: Array<[number, number]> = [
    [0, 0],
    [5, 5],
    [10, 10],
  ];
  const mixed = lerpCoordinateList(a, c, 0.5);
  assert.equal(mixed.length, 3);
  assert.ok(mixed.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)));
});

test('lerpOceanCurrentVectors smoothly interpolates shaft and chevron coordinates between snapshots', () => {
  const prev: GeoJsonFeatureCollection<GeoJsonLineFeature> = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { id: 'gulf-1', part: 'shaft', width: 2.0, speedMs: 1.0 },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-75, 35],
            [-73, 36],
          ],
        },
      },
    ],
  };
  const next: GeoJsonFeatureCollection<GeoJsonLineFeature> = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { id: 'gulf-1', part: 'shaft', width: 3.0, speedMs: 1.8 },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-74, 35.4],
            [-72, 36.4],
          ],
        },
      },
    ],
  };

  const mid = lerpOceanCurrentVectors(prev, next, 0.5);
  assert.equal(mid.features.length, 1);
  assert.deepEqual(mid.features[0].geometry.coordinates, [
    [-74.5, 35.2],
    [-72.5, 36.2],
  ]);
  assert.equal(mid.features[0].properties.width, 2.5);
  assert.equal(mid.features[0].properties.speedMs, 1.4);
});

test('lerpShockwaveFrames smoothly expands ring coordinates and snaps cleanly on ambient loop reset', () => {
  const makeFrame = (radiusKm: number, offset: number, opacity: number): ShockwaveFrameResult => ({
    rings: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            burstId: 'b1',
            eventId: 'e1',
            waveType: 'p-wave',
            color: '#fde047',
            glowColor: '#f59e0b',
            opacity,
            width: 2.4,
            radiusKm,
          },
          geometry: {
            type: 'LineString',
            coordinates: [
              [140 - offset, 35],
              [140, 35 + offset],
              [140 + offset, 35],
            ],
          },
        },
      ],
    },
    fills: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { burstId: 'b1', eventId: 'e1', color: '#f43f5e', opacity: opacity * 0.2 },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [140 - offset, 35],
                [140, 35 + offset],
                [140 + offset, 35],
                [140 - offset, 35],
              ],
            ],
          },
        },
      ],
    },
    epicenters: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            burstId: 'b1',
            eventId: 'e1',
            kind: 'earthquake',
            color: '#f43f5e',
            pulseRadius: 8,
            pulseOpacity: opacity,
            label: 'M6.5',
          },
          geometry: { type: 'Point', coordinates: [140, 35] },
        },
      ],
    },
    telemetry: [],
  });

  const f0 = makeFrame(200, 2, 0.8);
  const f1 = makeFrame(400, 4, 0.6);
  const mid = lerpShockwaveFrames(f0, f1, 0.5);

  assert.equal(mid.rings.features[0].properties.radiusKm, 300);
  assert.equal(mid.rings.features[0].properties.opacity, 0.7);
  assert.deepEqual(mid.rings.features[0].geometry.coordinates, [
    [137, 35],
    [140, 38],
    [143, 35],
  ]);

  // Wrap-around check: next radius < prev radius -> must NOT implode backward, snaps cleanly to wrapped frame
  const wrapped = makeFrame(40, 0.4, 0.92);
  const afterWrap = lerpShockwaveFrames(f1, wrapped, 0.5);
  assert.equal(afterWrap.rings.features[0].properties.radiusKm, 40);
});
