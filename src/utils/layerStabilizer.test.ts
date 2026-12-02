import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDoubleBufferSwapTiming,
  getWorkerSafeGeoJsonCadence,
  isSecondaryHazardShockwaveCategory,
  resolveUseHdStationGrid,
  shouldClearGeoJsonSource,
  shouldCommitDoubleBufferSwap,
  shouldCommitOnSoftTimeout,
} from './layerStabilizer.ts';

test('getDoubleBufferSwapTiming keeps preload opacity below 1/255 framebuffer visibility', () => {
  const local = getDoubleBufferSwapTiming(false);
  const wms = getDoubleBufferSwapTiming(true);
  assert.ok(local.preloadOpacity > 0 && local.preloadOpacity < 1 / 255);
  assert.ok(wms.preloadOpacity > 0 && wms.preloadOpacity < 1 / 255);
  assert.ok(local.hardCommitTimeoutMs > local.softCommitTimeoutMs);
  assert.ok(wms.hardCommitTimeoutMs > wms.softCommitTimeoutMs);
  assert.ok(wms.hardCommitTimeoutMs > local.hardCommitTimeoutMs);
});

test('shouldCommitDoubleBufferSwap rejects stale synchronous isSourceLoaded events before tile load', () => {
  assert.equal(
    shouldCommitDoubleBufferSwap({
      isSourceLoaded: true,
      sawTileEvent: false,
      elapsedMs: 12,
      isRemoteWms: false,
    }),
    false
  );
  assert.equal(
    shouldCommitDoubleBufferSwap({
      isSourceLoaded: true,
      sawTileEvent: false,
      elapsedMs: 90,
      isRemoteWms: true,
    }),
    false
  );
  // Once a real tile event arrives and source reports loaded, commit immediately
  assert.equal(
    shouldCommitDoubleBufferSwap({
      isSourceLoaded: true,
      sawTileEvent: true,
      elapsedMs: 18,
      isRemoteWms: false,
    }),
    true
  );
  // If source is not loaded yet, never commit even if a tile event arrived
  assert.equal(
    shouldCommitDoubleBufferSwap({
      isSourceLoaded: false,
      sawTileEvent: true,
      elapsedMs: 500,
      isRemoteWms: false,
    }),
    false
  );
  // After minElapsedWithoutTileMs (e.g. instant browser cache hit), commit cleanly
  assert.equal(
    shouldCommitDoubleBufferSwap({
      isSourceLoaded: true,
      sawTileEvent: false,
      elapsedMs: 80,
      isRemoteWms: false,
    }),
    true
  );
});

test('shouldCommitOnSoftTimeout prevents premature flash or half-globe seam on partially loaded tiles', () => {
  assert.equal(shouldCommitOnSoftTimeout(false, false), false);
  assert.equal(shouldCommitOnSoftTimeout(false, true), false);
  assert.equal(shouldCommitOnSoftTimeout(true, false), true);
  assert.equal(shouldCommitOnSoftTimeout(true, true), true);
});

test('getWorkerSafeGeoJsonCadence enforces safe worker intervals across GPU, softGL and reduced motion', () => {
  const gpu = getWorkerSafeGeoJsonCadence(false, false);
  const soft = getWorkerSafeGeoJsonCadence(true, false);
  const reduced = getWorkerSafeGeoJsonCadence(false, true);

  assert.ok(gpu.shockwaveTickMs >= 100, 'GPU shockwave tick must stay >= 100ms to prevent worker drops');
  assert.ok(gpu.oceanHazardTickMs >= 300, 'GPU ocean/hazard GeoJSON tick must stay >= 300ms');
  assert.ok(gpu.spaceGeoJsonTickMs >= 800, 'GPU space GeoJSON tick must stay >= 800ms');
  assert.ok(soft.shockwaveTickMs >= 400);
  assert.ok(soft.oceanHazardTickMs >= 2000);
  assert.ok(reduced.shockwaveTickMs >= 800);
});

test('resolveUseHdStationGrid only flips at zoom 4.2 threshold so micro-zooming never blinks markers', () => {
  assert.equal(resolveUseHdStationGrid(2.0, true), false);
  assert.equal(resolveUseHdStationGrid(4.19, true), false);
  assert.equal(resolveUseHdStationGrid(4.2, true), true);
  assert.equal(resolveUseHdStationGrid(6.5, true), true);
  assert.equal(resolveUseHdStationGrid(6.5, false), false);
  assert.equal(resolveUseHdStationGrid(Number.NaN, true), false);
});

test('shouldClearGeoJsonSource avoids spamming setData(EMPTY_FC) when idle', () => {
  assert.equal(shouldClearGeoJsonSource(true, false), false);
  assert.equal(shouldClearGeoJsonSource(false, false), true);
  assert.equal(shouldClearGeoJsonSource(false, true), false);
});

test('isSecondaryHazardShockwaveCategory excludes earthquake/tsunami owned by GlobeShockwaveController', () => {
  assert.equal(isSecondaryHazardShockwaveCategory('earthquake'), false);
  assert.equal(isSecondaryHazardShockwaveCategory('tsunami'), false);
  assert.equal(isSecondaryHazardShockwaveCategory('cyclone'), true);
  assert.equal(isSecondaryHazardShockwaveCategory('volcano'), true);
});
