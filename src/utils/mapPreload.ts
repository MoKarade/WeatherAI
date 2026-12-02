import type { RegionalForecastGridResponse, UnitSystem } from '../types/weather';
import {
  HEATMAP_LEGENDS,
  extractGridLayerValues,
  sampleWeatherFieldAtLatLon,
  type ColorStop,
  type HeatmapLayerKey,
} from './mapHeatmap';

export type ColorScaleMode = 'auto' | 'fixed';

export interface ViewportBounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface DynamicColorScale {
  mode: ColorScaleMode;
  min: number;
  max: number;
  stops: ColorStop[];
  ticks: Array<{ label: string; color: string }>;
  sampleCount: number;
  rangeKey: string;
}

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

const EARTH_HALF_CIRCUMFERENCE_M = 20037508.342789244;

/**
 * Normalizes a longitude into [-180, 180].
 */
function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function isLonInBounds(lon: number, west: number, east: number): boolean {
  if (east - west >= 359) return true;
  const nLon = normalizeLon(lon);
  const nWest = normalizeLon(west);
  const nEast = normalizeLon(east);
  if (nWest <= nEast) {
    return nLon >= nWest && nLon <= nEast;
  }
  // Crosses the antimeridian
  return nLon >= nWest || nLon <= nEast;
}

function formatTickValue(layer: HeatmapLayerKey, value: number, unit: UnitSystem): string {
  if (layer === 'temperature') {
    const v = unit === 'imperial' ? (value * 9) / 5 + 32 : value;
    return `${Math.round(v)}°`;
  }
  if (layer === 'wind') {
    const v = unit === 'imperial' ? value * 0.621371 : value;
    return `${Math.round(v)}`;
  }
  if (layer === 'precipitation') {
    if (unit === 'imperial') {
      const inches = value / 25.4;
      return inches < 0.1 ? inches.toFixed(2) : inches.toFixed(1);
    }
    return value < 10 ? value.toFixed(1) : `${Math.round(value)}`;
  }
  if (layer === 'uv') {
    return value < 10 ? value.toFixed(0) : `${Math.round(value)}+`;
  }
  if (layer === 'pressure') {
    return `${Math.round(value)}`;
  }
  if (layer === 'clouds') {
    return `${Math.round(value)}%`;
  }
  return `${Math.round(value)}`;
}

// Perceptual color palettes per atmospheric layer (ordered low -> high)
const LAYER_PALETTES: Record<
  HeatmapLayerKey,
  {
    colors: Array<[number, number, number, number]>;
    hex: string[];
    minSpan: number;
    floorZero?: boolean;
    superposedColors?: Array<[number, number, number, number]>;
  }
> = {
  temperature: {
    // Thermal spectrum: Deep Indigo -> Sky Blue -> Mint -> Warm Amber -> Crimson
    colors: [
      [15, 23, 148, 185],
      [2, 132, 199, 170],
      [45, 212, 191, 155],
      [163, 230, 53, 150],
      [250, 204, 21, 162],
      [249, 115, 22, 178],
      [220, 38, 38, 192],
      [127, 29, 29, 205],
    ],
    hex: ['#0f1794', '#0284c7', '#2dd4bf', '#facc15', '#f97316', '#dc2626'],
    minSpan: 5,
  },
  precipitation: {
    // High-clarity broadcast rain spectrum (hourly mm/h): luminous cloud-cyan -> vivid sky -> cobalt -> violet -> magenta
    colors: [
      [186, 230, 253, 0],
      [125, 211, 252, 165],
      [14, 165, 233, 205],
      [37, 99, 235, 226],
      [124, 58, 237, 240],
      [217, 70, 239, 248],
    ],
    hex: ['#7dd3fc', '#0ea5e9', '#2563eb', '#7c3aed', '#d946ef'],
    minSpan: 2,
    floorZero: true,
  },
  wind: {
    // Whisper-soft sea-glass isotach field (solo mode) — superposed mode uses PURE curved aerodynamic streamlines!
    colors: [
      [15, 118, 110, 25],
      [20, 184, 166, 95],
      [45, 212, 191, 130],
      [94, 234, 212, 155],
      [253, 224, 71, 175],
      [251, 113, 133, 195],
    ],
    superposedColors: [
      [45, 212, 191, 0],
      [45, 212, 191, 0],
      [45, 212, 191, 0],
      [94, 234, 212, 0],
      [253, 224, 71, 0],
      [251, 113, 133, 0],
    ],
    hex: ['#14b8a6', '#2dd4bf', '#5eead4', '#fde047', '#fb7185'],
    minSpan: 18,
    floorZero: true,
  },
  uv: {
    // Radiant translucent Solar Gold -> Warm Amber -> Ultraviolet Orchid daylight sheen (transparent at night!)
    colors: [
      [254, 240, 138, 0],
      [254, 240, 138, 72],
      [251, 191, 36, 112],
      [249, 115, 22, 138],
      [217, 70, 239, 162],
      [147, 51, 234, 185],
    ],
    hex: ['#fef08a', '#fbbf24', '#f97316', '#d946ef', '#9333ea'],
    minSpan: 3,
    floorZero: true,
  },
  pressure: {
    colors: [
      [124, 58, 237, 180],
      [37, 99, 235, 150],
      [16, 185, 129, 115],
      [245, 158, 11, 145],
      [220, 38, 38, 175],
    ],
    hex: ['#7c3aed', '#2563eb', '#10b981', '#f59e0b', '#dc2626'],
    minSpan: 12,
  },
  clouds: {
    colors: [
      [226, 232, 240, 0],
      [203, 213, 225, 95],
      [226, 232, 240, 160],
      [248, 250, 252, 215],
    ],
    hex: ['#64748b', '#94a3b8', '#e2e8f0', '#ffffff'],
    minSpan: 40,
    floorZero: true,
  },
  cape: {
    colors: [
      [14, 165, 233, 0],
      [56, 189, 248, 90],
      [245, 158, 11, 150],
      [234, 88, 12, 180],
      [220, 38, 38, 205],
    ],
    hex: ['#e2e8f0', '#38bdf8', '#f59e0b', '#dc2626'],
    minSpan: 400,
    floorZero: true,
  },
  aqi: {
    colors: [
      [22, 163, 74, 110],
      [14, 165, 233, 130],
      [234, 179, 8, 155],
      [234, 88, 12, 180],
      [220, 38, 38, 200],
    ],
    hex: ['#16a34a', '#0ea5e9', '#eab308', '#dc2626'],
    minSpan: 30,
    floorZero: true,
  },
};

// Calibrated physical reference anchors & stability quantization per layer
const LAYER_ANCHOR_BOUNDS: Record<
  HeatmapLayerKey,
  { min: number; max: number; quantStep: number; minSpan: number }
> = {
  temperature: { min: -15, max: 40, quantStep: 5, minSpan: 18 },
  // Hourly mm/h precipitation scale (0.05..6+ mm/h) so real fronts & showers pop unmistakably!
  precipitation: { min: 0, max: 6, quantStep: 2, minSpan: 3 },
  wind: { min: 0, max: 85, quantStep: 15, minSpan: 35 },
  uv: { min: 0, max: 11, quantStep: 2, minSpan: 6 },
  pressure: { min: 975, max: 1038, quantStep: 5, minSpan: 22 },
  clouds: { min: 0, max: 100, quantStep: 10, minSpan: 50 },
  cape: { min: 0, max: 2000, quantStep: 250, minSpan: 800 },
  aqi: { min: 10, max: 100, quantStep: 10, minSpan: 40 },
};

/**
 * Computes a fixed or smoothly stabilized DynamicColorScale for a given weather layer.
 * - At planetary/continental scales (zoom < 4.8) OR in 'fixed' mode: locks strictly to the
 *   calibrated global meteorological reference scale so rotating or panning the planet NEVER
 *   causes jarring color shifts or tile reloads.
 * - At regional/local zoom (zoom >= 4.8) in 'auto' mode: gently blends toward the visible local
 *   min/max (damped + quantized to wide stable buckets) for enhanced local contrast without flicker.
 */
export function computeViewportColorScale(
  layer: HeatmapLayerKey,
  mode: ColorScaleMode,
  globalGrid: RegionalForecastGridResponse | null,
  globalValues: Array<number | null> | null,
  regionalGrid: RegionalForecastGridResponse | null,
  regionalValues: Array<number | null> | null,
  bounds: ViewportBounds | null,
  unit: UnitSystem = 'metric',
  superposed = false,
  zoom = 6.5
): DynamicColorScale {
  const fixedLegend = HEATMAP_LEGENDS[layer];
  const palette = LAYER_PALETTES[layer];
  const anchor = LAYER_ANCHOR_BOUNDS[layer];

  // Planetary view (zoom < 4.8) or explicit 'fixed' mode -> rock-solid calibrated global scale!
  if (mode === 'fixed' || zoom < 4.8 || !bounds || (!globalGrid && !regionalGrid)) {
    const rgbaRamp =
      superposed && layer === 'wind' && palette.superposedColors
        ? palette.superposedColors
        : palette.colors;
    const isPlanetaryAuto = mode === 'auto' && zoom < 4.8;
    const stops =
      isPlanetaryAuto || layer === 'precipitation'
        ? layer === 'precipitation'
          ? buildNonlinearRainStops(anchor.max, rgbaRamp)
          : layer === 'uv'
            ? buildZeroTransparentStops(0.75, anchor.max, rgbaRamp)
            : buildLinearStops(anchor.min, anchor.max, rgbaRamp)
        : superposed && layer === 'wind' && palette.superposedColors
          ? buildLinearStops(0, 100, palette.superposedColors)
          : fixedLegend.stops;
    const min = stops[0]?.v ?? anchor.min;
    const max = stops[stops.length - 1]?.v ?? anchor.max;
    const ticks =
      layer === 'precipitation'
        ? buildRainTicks(anchor.max, palette.hex, unit)
        : isPlanetaryAuto
          ? palette.hex.map((color, idx) => {
              const frac = palette.hex.length > 1 ? idx / (palette.hex.length - 1) : 0;
              const v =
                layer === 'uv' && idx === 0
                  ? 1
                  : anchor.min + (anchor.max - anchor.min) * frac;
              return { label: formatTickValue(layer, v, unit), color };
            })
          : layer === 'temperature' && unit === 'imperial'
            ? fixedLegend.ticks.map((t) => {
                const num = parseFloat(t.label);
                if (!Number.isFinite(num)) return t;
                const suffix = t.label.includes('+') ? '+' : '';
                return { ...t, label: `${Math.round((num * 9) / 5 + 32)}°${suffix}` };
              })
            : fixedLegend.ticks;
    return {
      mode: mode === 'fixed' ? 'fixed' : 'auto',
      min,
      max,
      stops,
      ticks,
      sampleCount: 0,
      rangeKey: `${isPlanetaryAuto ? 'planet' : 'fixed'}:${layer}:${superposed ? 'sup' : 'solo'}`,
    };
  }

  // Gather samples inside visible bounds (prefer regional HD grid when overlapping)
  const samples: number[] = [];
  const collectFrom = (
    grid: RegionalForecastGridResponse | null,
    vals: Array<number | null> | null
  ) => {
    if (!grid || !vals) return;
    for (let i = 0; i < grid.points.length; i++) {
      const v = vals[i];
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      const pt = grid.points[i];
      if (
        pt.latitude >= bounds.south - 2 &&
        pt.latitude <= bounds.north + 2 &&
        isLonInBounds(pt.longitude, bounds.west - 3, bounds.east + 3)
      ) {
        samples.push(v);
      }
    }
  };

  collectFrom(regionalGrid, regionalValues);
  if (samples.length < 6) {
    collectFrom(globalGrid, globalValues);
  }

  // Deep-zoom fallback: pick the 9 nearest points around the viewport center
  if (samples.length < 3 && globalGrid && globalValues) {
    const centerLat = (bounds.south + bounds.north) / 2;
    const centerLon = normalizeLon((bounds.west + bounds.east) / 2);
    const ranked: Array<{ dist: number; val: number }> = [];
    for (let i = 0; i < globalGrid.points.length; i++) {
      const v = globalValues[i];
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      const pt = globalGrid.points[i];
      const dLat = pt.latitude - centerLat;
      const rawDLon = Math.abs(normalizeLon(pt.longitude - centerLon));
      const dLon = Math.min(rawDLon, 360 - rawDLon);
      ranked.push({ dist: dLat * dLat + dLon * dLon, val: v });
    }
    ranked.sort((a, b) => a.dist - b.dist);
    for (const item of ranked.slice(0, 9)) {
      samples.push(item.val);
    }
  }

  if (samples.length === 0) {
    return computeViewportColorScale(
      layer,
      'fixed',
      null,
      null,
      null,
      null,
      null,
      unit,
      superposed,
      zoom
    );
  }

  samples.sort((a, b) => a - b);
  // Use 5th..95th percentile so single-point anomalies never skew local gradients
  const loIdx = Math.floor(samples.length * 0.05);
  const hiIdx = Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1);
  const localMin = palette.floorZero ? 0 : samples[loIdx];
  const localMax = samples[Math.max(loIdx, hiIdx)];

  // Smooth zoom-weighted blend from calibrated planetary anchor -> local range (caps at 55% so colors stay physically intuitive!)
  const localWeight = Math.max(0.15, Math.min(0.55, ((zoom - 4.8) / 3.5) * 0.55));
  let minVal = palette.floorZero
    ? 0
    : anchor.min * (1 - localWeight) + localMin * localWeight;
  let maxVal = anchor.max * (1 - localWeight) + localMax * localWeight;

  if (maxVal - minVal < anchor.minSpan) {
    if (palette.floorZero) {
      maxVal = Math.max(maxVal, anchor.minSpan);
    } else {
      const mid = (minVal + maxVal) / 2;
      minVal = mid - anchor.minSpan / 2;
      maxVal = mid + anchor.minSpan / 2;
    }
  }

  // Wide quantization hysteresis buckets prevent re-bucketing & tile flashing during panning
  const q = anchor.quantStep;
  const cleanMin = palette.floorZero ? 0 : Math.floor(minVal / q) * q;
  const cleanMax = Math.ceil(maxVal / q) * q;

  const rgbaRamp =
    superposed && layer === 'wind' && palette.superposedColors
      ? palette.superposedColors
      : palette.colors;

  const stops =
    layer === 'precipitation'
      ? buildNonlinearRainStops(cleanMax, rgbaRamp)
      : layer === 'uv'
        ? buildZeroTransparentStops(0.75, cleanMax, rgbaRamp)
        : buildLinearStops(cleanMin, cleanMax, rgbaRamp);

  const tickCount = palette.hex.length;
  const ticks =
    layer === 'precipitation'
      ? buildRainTicks(cleanMax, palette.hex, unit)
      : palette.hex.map((color, idx) => {
          const frac = tickCount > 1 ? idx / (tickCount - 1) : 0;
          const v =
            layer === 'uv' && idx === 0
              ? 1
              : cleanMin + (cleanMax - cleanMin) * frac;
          return {
            label: formatTickValue(layer, v, unit),
            color,
          };
        });

  return {
    mode: 'auto',
    min: cleanMin,
    max: cleanMax,
    stops,
    ticks,
    sampleCount: samples.length,
    rangeKey: `auto:${layer}:${cleanMin.toFixed(0)}:${cleanMax.toFixed(0)}:${superposed ? 'sup' : 'solo'}`,
  };
}

function buildLinearStops(
  min: number,
  max: number,
  colors: Array<[number, number, number, number]>
): ColorStop[] {
  const n = colors.length;
  const span = Math.max(1e-6, max - min);
  return colors.map((rgba, idx) => ({
    v: min + (span * idx) / Math.max(1, n - 1),
    rgba,
  }));
}

function buildNonlinearRainStops(
  maxMmH: number,
  colors: Array<[number, number, number, number]>
): ColorStop[] {
  // Perceptual curve starting cleanly at measurable 0.12 mm/h so dry areas remain crystal clear!
  const top = Math.max(4, maxMmH);
  const scale = top / 6;
  const vals = [0, 0.12, 0.45 * scale, 1.3 * scale, 3.0 * scale, top];
  return colors.map((rgba, idx) => ({
    v: vals[Math.min(idx, vals.length - 1)],
    rgba,
  }));
}

function buildRainTicks(
  maxMmH: number,
  hex: string[],
  unit: UnitSystem
): Array<{ label: string; color: string }> {
  const top = Math.max(4, maxMmH);
  const scale = top / 6;
  const vals = [0.15, 0.5 * scale, 1.5 * scale, 3.5 * scale, top];
  return hex.map((color, idx) => ({
    label: `${formatTickValue('precipitation', vals[Math.min(idx, vals.length - 1)], unit)}${idx === hex.length - 1 ? '+' : ''}`,
    color,
  }));
}

function buildZeroTransparentStops(
  threshold: number,
  max: number,
  colors: Array<[number, number, number, number]>
): ColorStop[] {
  const safeMax = Math.max(threshold + 1, max);
  const restCount = Math.max(1, colors.length - 1);
  return colors.map((rgba, idx) => {
    if (idx === 0) return { v: 0, rgba };
    if (idx === 1) return { v: threshold, rgba };
    const frac = (idx - 1) / Math.max(1, restCount - 1);
    return {
      v: threshold + (safeMax - threshold) * frac,
      rgba,
    };
  });
}

/**
 * Computes Slippy Map Web Mercator tile coordinates (z, x, y) covering the visible viewport.
 * Caps tile count so background lookahead prefetching stays ultra-light and non-blocking.
 */
export function computeVisibleTileCoords(
  bounds: ViewportBounds,
  zoom: number,
  maxTiles = 16
): TileCoord[] {
  const z = Math.max(1, Math.min(8, Math.floor(zoom)));
  const n = 1 << z;

  const latToTileY = (lat: number): number => {
    const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
    const rad = (clamped * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
    return Math.max(0, Math.min(n - 1, Math.floor(y)));
  };

  const lonToTileX = (lon: number): number => {
    const x = Math.floor(((lon + 180) / 360) * n);
    return ((x % n) + n) % n;
  };

  const yMin = latToTileY(bounds.north);
  const yMax = latToTileY(bounds.south);

  const tiles: TileCoord[] = [];
  if (bounds.east - bounds.west >= 350 || z <= 2) {
    for (let y = yMin; y <= yMax && tiles.length < maxTiles; y++) {
      for (let x = 0; x < n && tiles.length < maxTiles; x++) {
        tiles.push({ z, x, y });
      }
    }
    return tiles;
  }

  const xStart = lonToTileX(bounds.west);
  const xEnd = lonToTileX(bounds.east);
  const xList: number[] = [];
  if (xStart <= xEnd) {
    for (let x = xStart; x <= xEnd; x++) xList.push(x);
  } else {
    for (let x = xStart; x < n; x++) xList.push(x);
    for (let x = 0; x <= xEnd; x++) xList.push(x);
  }

  for (let y = yMin; y <= yMax && tiles.length < maxTiles; y++) {
    for (const x of xList) {
      if (tiles.length >= maxTiles) break;
      tiles.push({ z, x, y });
    }
  }
  return tiles;
}

/**
 * Converts a Web Mercator tile (z, x, y) into the exact EPSG:3857 BBOX string
 * used by MapLibre's {bbox-epsg-3857} template so prefetched WMS tiles hit cache 100%.
 */
export function tileCoordToEpsg3857Bbox(z: number, x: number, y: number): string {
  const n = 1 << z;
  const tileSpan = (EARTH_HALF_CIRCUMFERENCE_M * 2) / n;
  const minX = -EARTH_HALF_CIRCUMFERENCE_M + x * tileSpan;
  const maxX = minX + tileSpan;
  const maxY = EARTH_HALF_CIRCUMFERENCE_M - y * tileSpan;
  const minY = maxY - tileSpan;
  return `${Math.round(minX)},${Math.round(minY)},${Math.round(maxX)},${Math.round(maxY)}`;
}

/**
 * Returns the next `lookaheadCount` forecast step indices to preload ahead of the playhead.
 */
export function buildLookaheadStepIndices(
  currentStep: number,
  totalSteps: number,
  lookaheadCount = 4
): number[] {
  if (totalSteps <= 1 || lookaheadCount <= 0) return [];
  const count = Math.min(lookaheadCount, totalSteps - 1);
  const indices: number[] = [];
  for (let offset = 1; offset <= count; offset++) {
    indices.push((currentStep + offset) % totalSteps);
  }
  return indices;
}

/**
 * Maps any ISO UTC timestamp to the closest forecast step index in a grid's times[] array.
 */
export function resolveClosestStepIndex(targetIso: string | undefined, gridTimes: string[]): number {
  if (!targetIso || gridTimes.length === 0) return 0;
  const targetMs = Date.parse(targetIso.endsWith('Z') ? targetIso : `${targetIso}Z`);
  if (!Number.isFinite(targetMs)) return 0;
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < gridTimes.length; i++) {
    const raw = gridTimes[i];
    const ms = Date.parse(raw.endsWith('Z') ? raw : `${raw}Z`);
    if (!Number.isFinite(ms)) continue;
    const diff = Math.abs(ms - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function expandTimelineTo1Hour(times: string[], maxHours = 73): string[] {
  if (times.length < 2) return times;
  const startMs = Date.parse(times[0]);
  const endMs = Date.parse(times[times.length - 1]);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return times;
  }
  const totalSteps = Math.min(maxHours, Math.floor((endMs - startMs) / 3600_000) + 1);
  const out: string[] = [];
  for (let i = 0; i < totalSteps; i++) {
    out.push(new Date(startMs + i * 3600_000).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  }
  return out;
}

/**
 * Builds a unified synchronized 1-hour step timeline across all active atmospheric & orbital layers.
 * Always produces strict 1-hour increments so temperature, wind, clouds, rain, and orbital kinematics
 * advance smoothly hour-by-hour in lockstep.
 */
export function buildUnifiedForecastTimeline(
  geometTimesMap: Record<string, { times: string[]; stepHours: number }>,
  activeWmsLayers: string[],
  fallbackTimeline: string[],
  _forceUnified3h = false
): { times: string[]; stepHours: number } {
  // 1. Prefer any active layer natively published at 1-hour cadence
  const oneHourLayer = activeWmsLayers.find(
    (w) => geometTimesMap[w]?.stepHours === 1 && geometTimesMap[w].times.length > 1
  );
  if (oneHourLayer) {
    return { times: geometTimesMap[oneHourLayer].times, stepHours: 1 };
  }

  // 2. Otherwise expand any coarser published layer (e.g. 3-hour) cleanly to strict 1-hour increments
  for (const wms of activeWmsLayers) {
    const meta = geometTimesMap[wms];
    if (meta && meta.times.length > 1) {
      return { times: expandTimelineTo1Hour(meta.times), stepHours: 1 };
    }
  }

  // 3. Fallback timeline normalized to 1-hour steps
  return {
    times: fallbackTimeline.length > 1 ? expandTimelineTo1Hour(fallbackTimeline) : fallbackTimeline,
    stepHours: 1,
  };
}

export interface WindArrowFeature {
  type: 'Feature';
  properties: { color: string; speed: number };
  geometry: {
    type: 'LineString';
    coordinates: Array<[number, number]>;
  };
}

export interface WindArrowFeatureCollection {
  type: 'FeatureCollection';
  features: WindArrowFeature[];
}

export interface WeatherSymbolFeature {
  type: 'Feature';
  properties: {
    label: string;
    value: number;
    color: string;
    scale: number;
    kind: 'raindrop' | 'raindrop-heavy' | 'uv-sun' | 'pressure-h' | 'pressure-l' | 'lightning';
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
}

export interface WeatherSymbolFeatureCollection {
  type: 'FeatureCollection';
  features: WeatherSymbolFeature[];
}

/**
 * Resolves the target forecast timestamp for an atmospheric layer depending on
 * whether 'Sync Temporelle Automatique' is enabled.
 * - When enabled: forces EVERY layer onto the exact master timeline step (ignoring individual upstream lags).
 * - When disabled: allows each layer to snap independently to its own source's native cadence.
 */
export function resolveLayerTimestamp(
  masterIso: string,
  sourcePublishedTimes: string[],
  autoTimeSync: boolean
): string {
  if (!masterIso) return sourcePublishedTimes[0] ?? '';
  if (!sourcePublishedTimes || sourcePublishedTimes.length === 0) return masterIso;
  // Always snap to the closest valid published timestamp when the upstream WMS publishes discrete steps
  // (e.g. GeoMet 1h steps up to +48h, then 3h steps) — prevents 400/XML misses while staying in lockstep!
  const targetMs = Date.parse(masterIso);
  if (!Number.isFinite(targetMs)) return autoTimeSync ? masterIso : sourcePublishedTimes[0];
  let best = sourcePublishedTimes[0];
  let bestDiff = Infinity;
  for (const iso of sourcePublishedTimes) {
    const diff = Math.abs(Date.parse(iso) - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = iso;
    }
  }
  // If masterIso is within 45 min of a published time, or autoTimeSync is off, return the exact valid published ISO
  if (!autoTimeSync || bestDiff <= 6 * 3_600_000) {
    return best;
  }
  return masterIso;
}

/**
 * Samples interpolated (u, v) wind vector in km/h (eastward u, northward v) at any (lat, lon)
 * using the dual-resolution seamless field so streamlines curve naturally across every zoom scale!
 */
function sampleWindVectorAtLatLon(
  lat: number,
  lon: number,
  globalGrid: RegionalForecastGridResponse | null,
  globalU: Array<number | null> | null,
  globalV: Array<number | null> | null,
  regionalGrid: RegionalForecastGridResponse | null,
  regionalU: Array<number | null> | null,
  regionalV: Array<number | null> | null
): { u: number; v: number; speed: number } | null {
  const u = sampleWeatherFieldAtLatLon(lat, lon, globalGrid, globalU, regionalGrid, regionalU);
  const v = sampleWeatherFieldAtLatLon(lat, lon, globalGrid, globalV, regionalGrid, regionalV);
  if (u === null || v === null) return null;
  return { u, v, speed: Math.hypot(u, v) };
}

function extractWindUV(
  grid: RegionalForecastGridResponse | null,
  stepIdx: number
): { u: Array<number | null>; v: Array<number | null> } | null {
  if (!grid || grid.points.length === 0) return null;
  const t = Math.max(0, Math.min(stepIdx, Math.max(0, grid.times.length - 1)));
  const u: Array<number | null> = [];
  const v: Array<number | null> = [];
  for (const pt of grid.points) {
    const spd = pt.windSpeeds[t];
    const dirFrom = pt.windDirections[t];
    if (spd === null || spd === undefined || dirFrom === null || dirFrom === undefined) {
      u.push(null);
      v.push(null);
    } else {
      // Wind blows FROM dirFrom -> flow direction is dirFrom + 180°
      const flowRad = (((dirFrom + 180) % 360) * Math.PI) / 180;
      u.push(Math.sin(flowRad) * spd);
      v.push(Math.cos(flowRad) * spd);
    }
  }
  return { u, v };
}

/**
 * Generates graceful, scale-adaptive curved aerodynamic wind streamlines (RK2 advected along
 * the continuous wind field + sleek chevron tip) that adapt seamlessly from planetary view
 * (z=1.5) down to local valley view (z=11)!
 */
export function buildWindArrowsGeoJson(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  zoom: number,
  bounds?: ViewportBounds | null
): WindArrowFeatureCollection {
  if (!globalGrid && !regionalGrid) {
    return { type: 'FeatureCollection', features: [] };
  }

  const gUV = extractWindUV(globalGrid, stepIdx);
  const rUV = zoom >= 2.8 ? extractWindUV(regionalGrid, stepIdx) : null;
  const features: WindArrowFeature[] = [];

  // Scale-adaptive streamline seed grid over visible viewport (scales cleanly from planetary down to street zoom!)
  const south = bounds ? Math.max(-72, bounds.south) : -62;
  const north = bounds ? Math.min(72, bounds.north) : 62;
  const west = bounds ? bounds.west : -175;
  const east = bounds ? bounds.east : 175;
  const latSpan = Math.max(0.04, north - south);
  const lonSpan = Math.max(0.04, Math.min(360, east - west));

  const cols = zoom < 3 ? 17 : zoom < 6 ? 14 : 12;
  const rows = zoom < 3 ? 10 : zoom < 6 ? 9 : 8;
  const stepDegBase = Math.max(0.008, Math.min(2.1, (latSpan / rows) * 0.24));

  for (let r = 0; r < rows; r++) {
    const lat0 = south + ((r + 0.5) / rows) * latSpan;
    const stagger = (r % 2) * 0.42;
    for (let c = 0; c < cols; c++) {
      const lon0 = west + ((c + 0.25 + stagger) / cols) * lonSpan;
      const first = sampleWindVectorAtLatLon(
        lat0,
        lon0,
        globalGrid,
        gUV?.u ?? null,
        gUV?.v ?? null,
        regionalGrid,
        rUV?.u ?? null,
        rUV?.v ?? null
      );
      if (!first || first.speed < 6) continue;

      const coords: Array<[number, number]> = [[lon0, lat0]];
      let curLat = lat0;
      let curLon = lon0;
      let lastDirRad = Math.atan2(first.u, first.v);
      const speedScale = Math.max(0.6, Math.min(1.65, first.speed / 30));
      const segStep = stepDegBase * speedScale;
      const segments = 4;

      for (let s = 0; s < segments; s++) {
        const w1 = sampleWindVectorAtLatLon(
          curLat,
          curLon,
          globalGrid,
          gUV?.u ?? null,
          gUV?.v ?? null,
          regionalGrid,
          rUV?.u ?? null,
          rUV?.v ?? null
        );
        if (!w1 || w1.speed < 4) break;
        const cosLat = Math.max(0.25, Math.cos((curLat * Math.PI) / 180));
        const ux1 = w1.u / w1.speed;
        const vy1 = w1.v / w1.speed;

        // RK2 midpoint advection for organic curved streamlines
        const midLat = Math.max(-83, Math.min(83, curLat + vy1 * segStep * 0.5));
        const midLon = curLon + (ux1 * segStep * 0.5) / cosLat;
        const w2 =
          sampleWindVectorAtLatLon(
            midLat,
            midLon,
            globalGrid,
            gUV?.u ?? null,
            gUV?.v ?? null,
            regionalGrid,
            rUV?.u ?? null,
            rUV?.v ?? null
          ) ?? w1;
        const ux2 = w2.u / Math.max(1e-3, w2.speed);
        const vy2 = w2.v / Math.max(1e-3, w2.speed);

        curLat = Math.max(-83, Math.min(83, curLat + vy2 * segStep));
        curLon = curLon + (ux2 * segStep) / cosLat;
        lastDirRad = Math.atan2(ux2, vy2);
        coords.push([curLon, curLat]);
      }

      if (coords.length < 2) continue;

      // Sleek subtle chevron arrowhead at streamline tip
      const [tipLon, tipLat] = coords[coords.length - 1];
      const cosTip = Math.max(0.25, Math.cos((tipLat * Math.PI) / 180));
      const wingLen = segStep * 0.92;
      const leftRad = lastDirRad + (148 * Math.PI) / 180;
      const rightRad = lastDirRad - (148 * Math.PI) / 180;

      coords.push(
        [tipLon + (Math.sin(leftRad) * wingLen) / cosTip, tipLat + Math.cos(leftRad) * wingLen],
        [tipLon, tipLat],
        [tipLon + (Math.sin(rightRad) * wingLen) / cosTip, tipLat + Math.cos(rightRad) * wingLen]
      );

      // Clean aerodynamic palette: airy white-ice (light) -> sea-mint (moderate) -> amber (strong) -> coral (gale)
      const color =
        first.speed >= 62
          ? '#fb7185'
          : first.speed >= 42
            ? '#fde047'
            : first.speed >= 22
              ? '#5eead4'
              : '#f1f5f9';

      features.push({
        type: 'Feature',
        properties: { color, speed: first.speed },
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
      });
    }
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Generates scale-adaptive translucent raindrop glyphs over active precipitation cells
 * (paired with the soft organic cloud-rain gradient underneath).
 */
export function buildRainDropsGeoJson(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  zoom: number,
  bounds?: ViewportBounds | null
): WeatherSymbolFeatureCollection {
  if (!globalGrid && !regionalGrid) return { type: 'FeatureCollection', features: [] };

  const gVals = globalGrid ? extractGridLayerValues(globalGrid, 'precipitation', stepIdx) : null;
  const rVals =
    zoom >= 2.8 && regionalGrid
      ? extractGridLayerValues(regionalGrid, 'precipitation', stepIdx)
      : null;

  const south = bounds ? Math.max(-72, bounds.south) : -60;
  const north = bounds ? Math.min(72, bounds.north) : 60;
  const west = bounds ? bounds.west : -175;
  const east = bounds ? bounds.east : 175;
  const latSpan = Math.max(0.04, north - south);
  const lonSpan = Math.max(0.04, Math.min(360, east - west));

  const cols = zoom < 3 ? 24 : zoom < 6 ? 17 : 13;
  const rows = zoom < 3 ? 13 : zoom < 6 ? 10 : 9;
  const features: WeatherSymbolFeature[] = [];

  for (let r = 0; r < rows; r++) {
    const lat = south + ((r + 0.5) / rows) * latSpan;
    const jitterLon = (r % 2) * 0.38;
    for (let c = 0; c < cols; c++) {
      const lon = west + ((c + 0.28 + jitterLon) / cols) * lonSpan;
      const val = sampleWeatherFieldAtLatLon(
        lat,
        lon,
        globalGrid,
        gVals,
        regionalGrid,
        rVals,
        'sparse-rain'
      );
      // Place raindrop glyphs strictly inside real active precipitation cores (>= 0.22 mm/h)
      if (val === null || val < 0.22) continue;

      const heavy = val >= 1.5;
      const scale = Math.max(0.62, Math.min(1.22, 0.65 + Math.log1p(val * 1.4) * 0.32));
      const color = heavy ? '#c084fc' : val >= 0.5 ? '#38bdf8' : '#bae6fd';
      features.push({
        type: 'Feature',
        properties: {
          label: `${val.toFixed(1)} mm/h`,
          value: val,
          color,
          scale,
          kind: heavy ? 'raindrop-heavy' : 'raindrop',
        },
        geometry: {
          type: 'Point',
          coordinates: [lon, lat],
        },
      });
    }
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Generates clean daylight UV radiation sun-markers at significant solar UV zones
 * (paired with the smooth luminous golden-violet UV radiance field).
 */
export function buildUvSunMarkersGeoJson(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  zoom: number,
  bounds?: ViewportBounds | null
): WeatherSymbolFeatureCollection {
  if (!globalGrid && !regionalGrid) return { type: 'FeatureCollection', features: [] };

  const gVals = globalGrid ? extractGridLayerValues(globalGrid, 'uv', stepIdx) : null;
  const rVals =
    zoom >= 2.8 && regionalGrid ? extractGridLayerValues(regionalGrid, 'uv', stepIdx) : null;

  const south = bounds ? Math.max(-68, bounds.south) : -58;
  const north = bounds ? Math.min(68, bounds.north) : 58;
  const west = bounds ? bounds.west : -170;
  const east = bounds ? bounds.east : 170;
  const latSpan = Math.max(0.04, north - south);
  const lonSpan = Math.max(0.04, Math.min(360, east - west));

  const cols = zoom < 3 ? 9 : zoom < 6 ? 7 : 6;
  const rows = zoom < 3 ? 5 : 5;
  const features: WeatherSymbolFeature[] = [];

  for (let r = 0; r < rows; r++) {
    const lat = south + ((r + 0.5) / rows) * latSpan;
    for (let c = 0; c < cols; c++) {
      const lon = west + ((c + 0.5) / cols) * lonSpan;
      const val = sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gVals, regionalGrid, rVals);
      if (val === null || val < 2.2) continue;

      const rounded = Math.round(val);
      const color = rounded >= 8 ? '#e879f9' : rounded >= 6 ? '#fb923c' : '#fde047';
      features.push({
        type: 'Feature',
        properties: {
          label: `UV ${rounded}`,
          value: val,
          color,
          scale: Math.max(0.65, Math.min(1.1, 0.6 + rounded * 0.045)),
          kind: 'uv-sun',
        },
        geometry: {
          type: 'Point',
          coordinates: [lon, lat],
        },
      });
    }
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Generates clean synoptic High ('H' Anticyclone) and Low ('L' Dépression) pressure center markers
 * when the Pression MSL extra layer is active.
 */
export function buildPressureCentersGeoJson(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  zoom: number
): WeatherSymbolFeatureCollection {
  const grid = zoom >= 2.8 && regionalGrid ? regionalGrid : globalGrid;
  if (!grid || grid.points.length === 0) return { type: 'FeatureCollection', features: [] };

  const t = Math.max(0, Math.min(stepIdx, Math.max(0, grid.times.length - 1)));
  const rows = grid.rows ?? grid.gridSize;
  const cols = grid.cols ?? grid.gridSize;
  const features: WeatherSymbolFeature[] = [];

  for (let r = 1; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const pt = grid.points[idx];
      const p = pt?.pressures[t];
      if (p === null || p === undefined) continue;

      let isMax = true;
      let isMin = true;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nc = (c + dc + cols) % cols;
          const np = grid.points[(r + dr) * cols + nc]?.pressures[t];
          if (np === null || np === undefined) continue;
          if (np > p) isMax = false;
          if (np < p) isMin = false;
        }
      }

      if (isMax && p >= 1020) {
        features.push({
          type: 'Feature',
          properties: {
            label: `H ${Math.round(p)}`,
            value: p,
            color: '#60a5fa',
            scale: 1,
            kind: 'pressure-h',
          },
          geometry: { type: 'Point', coordinates: [pt.longitude, pt.latitude] },
        });
      } else if (isMin && p <= 1005) {
        features.push({
          type: 'Feature',
          properties: {
            label: `L ${Math.round(p)}`,
            value: p,
            color: '#f87171',
            scale: 1,
            kind: 'pressure-l',
          },
          geometry: { type: 'Point', coordinates: [pt.longitude, pt.latitude] },
        });
      }
    }
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Generates convective lightning markers where CAPE instability is elevated (>= 350 J/kg).
 */
export function buildStormLightningGeoJson(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  zoom: number
): WeatherSymbolFeatureCollection {
  const grid = zoom >= 2.8 && regionalGrid ? regionalGrid : globalGrid;
  if (!grid || grid.points.length === 0) return { type: 'FeatureCollection', features: [] };

  const t = Math.max(0, Math.min(stepIdx, Math.max(0, grid.times.length - 1)));
  const features: WeatherSymbolFeature[] = [];

  for (const pt of grid.points) {
    const cape = pt.capes[t];
    if (cape === null || cape === undefined || cape < 350) continue;
    features.push({
      type: 'Feature',
      properties: {
        label: `${Math.round(cape)} J/kg`,
        value: cape,
        color: cape >= 1200 ? '#f43f5e' : '#facc15',
        scale: cape >= 1200 ? 1.05 : 0.85,
        kind: 'lightning',
      },
      geometry: { type: 'Point', coordinates: [pt.longitude, pt.latitude] },
    });
  }

  return { type: 'FeatureCollection', features };
}

