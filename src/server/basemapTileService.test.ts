import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSolidRgbaPng,
  getFallbackBasemapTile,
  resolveBasemapUpstreamUrls,
} from './basemapTileService.ts';

test('resolveBasemapUpstreamUrls returns multi-mirror HTTPS URLs for valid slippy coordinates', () => {
  const earthUrls = resolveBasemapUpstreamUrls('earth', 3, 2, 2);
  assert.ok(earthUrls && earthUrls.length >= 2);
  assert.ok(earthUrls.every((u) => u.startsWith('https://')));
  assert.ok(earthUrls[0].includes('/tile/3/2/2'));

  const nasaUrls = resolveBasemapUpstreamUrls('nasa', 4, 5, 6, {
    layerId: 'MODIS_Terra_CorrectedReflectance_TrueColor',
    matrixSet: 'GoogleMapsCompatible_Level9',
    ext: 'jpg',
    date: '2026-11-25',
  });
  assert.equal(nasaUrls?.length, 1);
  assert.ok(nasaUrls?.[0].startsWith('https://gibs.earthdata.nasa.gov/'));

  const rvUrls = resolveBasemapUpstreamUrls('rainviewer', 5, 10, 11, {
    rvPath: '/v2/radar/1700000000',
    scheme: '2',
    smooth: '1_1',
  });
  assert.equal(rvUrls?.length, 1);
  assert.ok(rvUrls?.[0].startsWith('https://tilecache.rainviewer.com/v2/radar/1700000000/256/5/10/11/2/1_1.png'));
});

test('resolveBasemapUpstreamUrls strictly blocks invalid providers, out-of-range coords, and path traversal', () => {
  assert.equal(resolveBasemapUpstreamUrls('http://127.0.0.1', 3, 1, 1), null);
  assert.equal(resolveBasemapUpstreamUrls('earth', -1, 0, 0), null);
  assert.equal(resolveBasemapUpstreamUrls('earth', 2, 4, 0), null); // max coord at z=2 is 3
  assert.equal(resolveBasemapUpstreamUrls('earth', 25, 0, 0), null);
  assert.equal(
    resolveBasemapUpstreamUrls('nasa', 3, 1, 1, {
      layerId: '../evil',
      matrixSet: 'GoogleMapsCompatible_Level9',
      ext: 'jpg',
      date: '2026-11-25',
    }),
    null
  );
  assert.equal(
    resolveBasemapUpstreamUrls('rainviewer', 3, 1, 1, {
      rvPath: '/v2/radar/../../secret',
      scheme: '2',
      smooth: '1_1',
    }),
    null
  );
});

test('createSolidRgbaPng and getFallbackBasemapTile produce valid PNG binaries with exact dimensions', () => {
  const png = createSolidRgbaPng(256, 256, 128, 0, 0, 255);
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(png[0], 0x89);
  assert.equal(png[1], 0x50);
  assert.equal(png[2], 0x4e);
  assert.equal(png[3], 0x47);
  // IHDR width & height at offsets 16 and 20
  assert.equal(png.readUInt32BE(16), 256);
  assert.equal(png.readUInt32BE(20), 256);

  const demFallback = getFallbackBasemapTile('terrarium');
  assert.equal(demFallback.contentType, 'image/png');
  assert.equal(demFallback.isFallback, true);
  assert.equal(demFallback.buffer.readUInt32BE(16), 256);
});
