import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePngToRgba,
  encodeRgbaToPng,
  enhanceRealCloudTilePng,
} from './cloudTileShader';

test('encodeRgbaToPng and decodePngToRgba roundtrip RGBA pixels accurately', () => {
  const width = 4;
  const height = 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = (i * 17) & 0xff;
    rgba[i * 4 + 1] = (i * 31) & 0xff;
    rgba[i * 4 + 2] = (i * 47) & 0xff;
    rgba[i * 4 + 3] = i % 2 === 0 ? 0 : 230;
  }

  const encoded = encodeRgbaToPng(width, height, rgba);
  const decoded = decodePngToRgba(encoded);
  assert.ok(decoded, 'Encoded PNG should decode cleanly');
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.deepEqual(Array.from(decoded.rgba), Array.from(rgba));
});

test('enhanceRealCloudTilePng converts GeoMet dark-grey thin clouds into crisp translucent white and keeps clear sky transparent', () => {
  const width = 8;
  const height = 8;
  const rawRgba = new Uint8Array(width * height * 4);

  // Left half (x < 3): clear sky (alpha 0)
  // Middle (x = 3..4): thin GeoMet cloud (dark grey 64,64,64,224)
  // Right half (x >= 5): dense GeoMet cloud (bright grey 232,232,232,235)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (x < 2) {
        rawRgba[o] = 0;
        rawRgba[o + 1] = 0;
        rawRgba[o + 2] = 0;
        rawRgba[o + 3] = 0;
      } else if (x < 5) {
        rawRgba[o] = 64;
        rawRgba[o + 1] = 64;
        rawRgba[o + 2] = 64;
        rawRgba[o + 3] = 224;
      } else {
        rawRgba[o] = 232;
        rawRgba[o + 1] = 232;
        rawRgba[o + 2] = 232;
        rawRgba[o + 3] = 235;
      }
    }
  }

  const inputPng = encodeRgbaToPng(width, height, rawRgba);
  const enhancedPng = enhanceRealCloudTilePng(inputPng);
  const decoded = decodePngToRgba(enhancedPng);
  assert.ok(decoded);

  // Far-left clear pixel remains strictly transparent (no invented synthetic clouds!)
  const clearIdx = (4 * width + 0) * 4;
  assert.equal(decoded.rgba[clearIdx + 3], 0);

  // Thin cloud pixel is now luminous white (> 200 RGB) and semi-transparent (alpha < 130), NOT muddy opaque grey!
  const thinIdx = (4 * width + 3) * 4;
  assert.ok(decoded.rgba[thinIdx] >= 195, `Expected bright white thin cloud R, got ${decoded.rgba[thinIdx]}`);
  assert.ok(decoded.rgba[thinIdx + 2] >= 205, `Expected bright cool-white thin cloud B, got ${decoded.rgba[thinIdx + 2]}`);
  assert.ok(decoded.rgba[thinIdx + 3] > 20 && decoded.rgba[thinIdx + 3] < 130, `Expected translucent alpha for thin cloud, got ${decoded.rgba[thinIdx + 3]}`);

  // Dense frontal cloud pixel is bright white (> 225) and strongly opaque (> 190)
  const denseIdx = (4 * width + 7) * 4;
  assert.ok(decoded.rgba[denseIdx] >= 225, `Expected bright dense cloud top, got ${decoded.rgba[denseIdx]}`);
  assert.ok(decoded.rgba[denseIdx + 3] >= 190, `Expected dense cloud opacity >= 190, got ${decoded.rgba[denseIdx + 3]}`);
});

test('enhanceRealCloudTilePng safely returns original buffer for invalid data', () => {
  const garbage = Buffer.from('not-a-png');
  const out = enhanceRealCloudTilePng(garbage);
  assert.equal(out, garbage);
});

test('enhanceRealCloudTilePng injects rich world-space detail at high zoom without inventing clouds on clear sky', () => {
  const width = 32;
  const height = 32;
  const rawRgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (x >= 16) {
        // Uniform mid-density 15 km block (raw flat grey)
        rawRgba[o] = 155;
        rawRgba[o + 1] = 155;
        rawRgba[o + 2] = 155;
        rawRgba[o + 3] = 230;
      }
    }
  }
  const inputPng = encodeRgbaToPng(width, height, rawRgba);
  // High-zoom bbox: ~16 km across 32px => 500 m/px
  const zoomedBbox: [number, number, number, number] = [250_000, 6_200_000, 266_000, 6_216_000];
  const enhancedPng = enhanceRealCloudTilePng(inputPng, zoomedBbox);
  const decoded = decodePngToRgba(enhancedPng);
  assert.ok(decoded);

  // Far-left clear zone remains 100% transparent
  assert.equal(decoded.rgba[(16 * width + 1) * 4 + 3], 0);

  // Inside the flat 15 km cloud block, world-space multi-octave detail creates real organic alpha/luminance variation
  const alphas = new Set<number>();
  for (let y = 8; y < 24; y++) {
    for (let x = 22; x < 30; x++) {
      alphas.add(decoded.rgba[(y * width + x) * 4 + 3]);
    }
  }
  assert.ok(alphas.size >= 8, `Expected multi-scale cloud detail variation, got only ${alphas.size} distinct alpha values`);
});

