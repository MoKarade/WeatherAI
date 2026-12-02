/**
 * Pure stabilization helpers for zero-flicker MapLibre raster double-buffering,
 * worker-safe GeoJSON animation cadences, and stable DOM marker lifecycle.
 */

export interface DoubleBufferSwapTiming {
  /** Minimum elapsed ms after setTiles() before accepting a source-loaded event without an explicit tile event */
  minElapsedWithoutTileMs: number;
  /** First safety check delay (ms) — only commits if source is loaded or at least one tile arrived */
  softCommitTimeoutMs: number;
  /** Hard upper bound (ms) to guarantee swaps never stall indefinitely on unreachable WMS servers */
  hardCommitTimeoutMs: number;
  /** Preload opacity (> 0 so MapLibre fetches tiles, < 1/255 so invisible in 8-bit framebuffer) */
  preloadOpacity: number;
}

export interface SwapReadinessInput {
  isSourceLoaded: boolean;
  sawTileEvent: boolean;
  elapsedMs: number;
  isRemoteWms: boolean;
}

/**
 * Returns deterministic, flicker-free timing parameters for double-buffered raster swaps.
 * Local GPU `wxgrid://` tiles synthesize serially in-browser and must not be swapped prematurely
 * before decoding completes, while remote WMS tiles get a generous network budget.
 */
export function getDoubleBufferSwapTiming(isRemoteWms: boolean): DoubleBufferSwapTiming {
  if (isRemoteWms) {
    return {
      minElapsedWithoutTileMs: 140,
      softCommitTimeoutMs: 2200,
      hardCommitTimeoutMs: 5200,
      preloadOpacity: 0.002,
    };
  }
  return {
    minElapsedWithoutTileMs: 65,
    softCommitTimeoutMs: 1400,
    hardCommitTimeoutMs: 3600,
    preloadOpacity: 0.002,
  };
}

/**
 * Decides whether an incoming MapLibre `sourcedata` event represents genuinely decoded tiles
 * for the preloading buffer (rejecting synchronous stale `isSourceLoaded` events emitted
 * immediately after `setTiles()` before new tiles begin fetching).
 */
export function shouldCommitDoubleBufferSwap(input: SwapReadinessInput): boolean {
  if (!input.isSourceLoaded) return false;
  if (input.sawTileEvent) return true;
  const timing = getDoubleBufferSwapTiming(input.isRemoteWms);
  return input.elapsedMs >= timing.minElapsedWithoutTileMs;
}

/**
 * Decides whether a soft-timeout check should commit the swap now or wait until the hard timeout.
 * Strictly requires `isSourceLoaded === true` so partial tile loads (e.g. east hemisphere ready,
 * west hemisphere still synthesizing) NEVER slice the globe in half along a meridian boundary!
 */
export function shouldCommitOnSoftTimeout(
  isSourceLoaded: boolean,
  _sawTileEvent: boolean
): boolean {
  return isSourceLoaded;
}

export interface GeoJsonCadencePolicy {
  /** Cadence (ms) for seismic/tsunami shockwave GeoJSON ring updates */
  shockwaveTickMs: number;
  /** Cadence (ms) for rogue wave fronts & non-seismic hazard pulses */
  oceanHazardTickMs: number;
  /** Cadence (ms) for auroral curtains & kinetic orbital trails */
  spaceGeoJsonTickMs: number;
  /** Cadence (ms) for dashed flow paint animations */
  dashPaintTickMs: number;
}

/**
 * Computes worker-safe MapLibre GeoJSON `setData()` intervals so Web Workers never backlog
 * or drop rendered tile buffers (the #1 cause of strobing/blinking GeoJSON overlays).
 */
export function getWorkerSafeGeoJsonCadence(
  isSoftwareGl: boolean,
  reducedMotion: boolean
): GeoJsonCadencePolicy {
  if (reducedMotion) {
    return {
      shockwaveTickMs: 900,
      oceanHazardTickMs: 1600,
      spaceGeoJsonTickMs: 2200,
      dashPaintTickMs: 1400,
    };
  }
  if (isSoftwareGl) {
    return {
      shockwaveTickMs: 420,
      oceanHazardTickMs: 2800,
      spaceGeoJsonTickMs: 2600,
      dashPaintTickMs: 1400,
    };
  }
  return {
    shockwaveTickMs: 125,
    oceanHazardTickMs: 380,
    spaceGeoJsonTickMs: 900,
    dashPaintTickMs: 120,
  };
}

/**
 * Determines whether floating numeric station badges should use the regional HD grid
 * instead of the global grid. Depending on this boolean (rather than raw continuous zoom)
 * prevents DOM markers from being destroyed and recreated on every micro-zoom step.
 */
export function resolveUseHdStationGrid(zoom: number, hasRegionalGrid: boolean): boolean {
  return hasRegionalGrid && Number.isFinite(zoom) && zoom >= 4.2;
}

/**
 * Tracks last cleared/written state for GeoJSON sources so idle loops never spam
 * redundant `setData(EMPTY_FC)` calls on every frame.
 */
export function shouldClearGeoJsonSource(hasActiveFeatures: boolean, alreadyCleared: boolean): boolean {
  return !hasActiveFeatures && !alreadyCleared;
}

/**
 * Filters events for the secondary hazard shockwave ring layer so earthquakes & tsunamis
 * (already animated by the dedicated `GlobeShockwaveController`) are never double-rendered
 * and fighting for the same epicenters.
 */
export function isSecondaryHazardShockwaveCategory(category: string): boolean {
  return category === 'cyclone' || category === 'volcano';
}
