import type { RegionalForecastGridPoint, RegionalForecastGridResponse } from '../types/weather.ts';
import { latLonToSunVector, sampleRealisticCloudPixel } from './cloudTexture.ts';
import { computeSubsolarPoint } from './orbitalSpace.ts';

export type HeatmapLayerKey =
  | 'temperature'
  | 'wind'
  | 'precipitation'
  | 'pressure'
  | 'clouds'
  | 'uv'
  | 'cape'
  | 'aqi';

export interface ColorStop {
  v: number;
  rgba: [number, number, number, number];
}

export interface LayerLegendConfig {
  label: string;
  unit: string;
  stops: ColorStop[];
  ticks: Array<{ label: string; color: string }>;
}

export const HEATMAP_LEGENDS: Record<HeatmapLayerKey, LayerLegendConfig> = {
  temperature: {
    label: 'Température (°C)',
    unit: '°C',
    stops: [
      { v: -15, rgba: [0, 0, 139, 190] },
      { v: 0, rgba: [0, 128, 255, 175] },
      { v: 5, rgba: [0, 229, 255, 165] },
      { v: 10, rgba: [74, 222, 128, 160] },
      { v: 15, rgba: [163, 230, 53, 160] },
      { v: 20, rgba: [250, 204, 21, 165] },
      { v: 25, rgba: [249, 115, 22, 175] },
      { v: 30, rgba: [239, 68, 68, 185] },
      { v: 40, rgba: [127, 29, 29, 200] },
    ],
    // Exact match to ECCC GeoMet TEMPSUMMER-LINEAR scale (+10°C = green, +20°C = yellow, +30°C = red, +40°C = dark crimson)
    ticks: [
      { label: '-15°', color: '#00008b' },
      { label: '0°', color: '#0080ff' },
      { label: '10°', color: '#4ade80' },
      { label: '20°', color: '#facc15' },
      { label: '30°', color: '#ef4444' },
      { label: '40°+', color: '#7f1d1d' },
    ],
  },
  wind: {
    label: 'Vitesse du vent (km/h)',
    unit: 'km/h',
    stops: [
      { v: 0, rgba: [0, 0, 153, 60] },
      { v: 28, rgba: [0, 200, 255, 135] },
      { v: 46, rgba: [74, 222, 128, 155] },
      { v: 65, rgba: [249, 115, 22, 175] },
      { v: 83, rgba: [239, 68, 68, 195] },
      { v: 102, rgba: [127, 29, 29, 210] },
    ],
    // Exact match to ECCC GeoMet GDPS_15km_WindSpeed_10m (knots converted to km/h)
    ticks: [
      { label: '0', color: '#000099' },
      { label: '28', color: '#00c8ff' },
      { label: '46', color: '#4ade80' },
      { label: '65', color: '#f97316' },
      { label: '100+', color: '#7f1d1d' },
    ],
  },
  precipitation: {
    label: 'Précipitations (mm / 3 h)',
    unit: 'mm',
    stops: [
      { v: 0, rgba: [191, 215, 255, 0] },
      { v: 0.1, rgba: [191, 215, 255, 110] },
      { v: 5.0, rgba: [79, 149, 255, 155] },
      { v: 20.0, rgba: [0, 224, 208, 175] },
      { v: 60.0, rgba: [250, 204, 21, 195] },
      { v: 90.0, rgba: [220, 38, 38, 215] },
    ],
    // Exact match to ECCC GeoMet GDPS_15km_Precip-Accum3h
    ticks: [
      { label: '0.1', color: '#bfd7ff' },
      { label: '5', color: '#4f95ff' },
      { label: '20', color: '#00e0d0' },
      { label: '60', color: '#facc15' },
      { label: '90+', color: '#dc2626' },
    ],
  },
  pressure: {
    label: 'Pression MSL (hPa)',
    unit: 'hPa',
    stops: [
      { v: 970, rgba: [124, 58, 237, 185] },
      { v: 995, rgba: [37, 99, 235, 155] },
      { v: 1012, rgba: [16, 185, 129, 115] },
      { v: 1024, rgba: [245, 158, 11, 145] },
      { v: 1038, rgba: [220, 38, 38, 175] },
    ],
    ticks: [
      { label: '975', color: '#7c3aed' },
      { label: '1000', color: '#2563eb' },
      { label: '1013', color: '#10b981' },
      { label: '1025', color: '#f59e0b' },
      { label: '1038+', color: '#dc2626' },
    ],
  },
  clouds: {
    label: 'Nébulosité (%)',
    unit: '%',
    stops: [
      { v: 0, rgba: [226, 232, 240, 0] },
      { v: 25, rgba: [148, 163, 184, 70] },
      { v: 60, rgba: [100, 116, 139, 130] },
      { v: 100, rgba: [51, 65, 85, 175] },
    ],
    ticks: [
      { label: '0%', color: '#f1f5f9' },
      { label: '35%', color: '#94a3b8' },
      { label: '70%', color: '#64748b' },
      { label: '100%', color: '#334155' },
    ],
  },
  uv: {
    label: 'Indice UV',
    unit: 'UV',
    stops: [
      { v: 0, rgba: [187, 247, 208, 0] },
      { v: 1, rgba: [187, 247, 208, 120] },
      { v: 4, rgba: [250, 204, 21, 155] },
      { v: 7, rgba: [249, 115, 22, 175] },
      { v: 9, rgba: [239, 68, 68, 190] },
      { v: 11, rgba: [147, 51, 234, 205] },
    ],
    // Exact match to ECCC GeoMet GDPS_15km_UVIndex (UVIndex_0to16_Dis, transparent at night)
    ticks: [
      { label: '1–2', color: '#bbf7d0' },
      { label: '3–5', color: '#facc15' },
      { label: '6–7', color: '#f97316' },
      { label: '8–10', color: '#ef4444' },
      { label: '11+', color: '#9333ea' },
    ],
  },
  cape: {
    label: 'Convection CAPE (J/kg)',
    unit: 'J/kg',
    stops: [
      { v: 0, rgba: [14, 165, 233, 0] },
      { v: 150, rgba: [56, 189, 248, 85] },
      { v: 600, rgba: [245, 158, 11, 145] },
      { v: 1400, rgba: [234, 88, 12, 175] },
      { v: 2500, rgba: [220, 38, 38, 200] },
    ],
    ticks: [
      { label: '0', color: '#e2e8f0' },
      { label: '300', color: '#38bdf8' },
      { label: '800', color: '#f59e0b' },
      { label: '1500+', color: '#dc2626' },
    ],
  },
  aqi: {
    label: 'Qualité de l’air (EAQI)',
    unit: 'EAQI',
    stops: [
      { v: 10, rgba: [22, 163, 74, 110] },
      { v: 30, rgba: [14, 165, 233, 125] },
      { v: 55, rgba: [234, 179, 8, 150] },
      { v: 80, rgba: [234, 88, 12, 175] },
      { v: 110, rgba: [220, 38, 38, 195] },
    ],
    ticks: [
      { label: '20 Bon', color: '#16a34a' },
      { label: '40', color: '#0ea5e9' },
      { label: '60 Mod.', color: '#eab308' },
      { label: '80+', color: '#dc2626' },
    ],
  },
};

export function interpolateColor(
  value: number,
  stops: ColorStop[]
): [number, number, number, number] {
  if (stops.length === 0) return [0, 0, 0, 0];
  if (value <= stops[0].v) return stops[0].rgba;
  const last = stops[stops.length - 1];
  if (value >= last.v) return last.rgba;

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (value >= a.v && value <= b.v) {
      const t = (value - a.v) / Math.max(1e-6, b.v - a.v);
      return [
        Math.round(a.rgba[0] + (b.rgba[0] - a.rgba[0]) * t),
        Math.round(a.rgba[1] + (b.rgba[1] - a.rgba[1]) * t),
        Math.round(a.rgba[2] + (b.rgba[2] - a.rgba[2]) * t),
        Math.round(a.rgba[3] + (b.rgba[3] - a.rgba[3]) * t),
      ];
    }
  }
  return last.rgba;
}

/**
 * Bilinear interpolation over a rectangular rows x cols grid (row 0 = south, row rows-1 = north).
 * Supports both square grids (cols === rows) and planetary grids with wrapLon=true.
 */
export function sampleBilinearRectGrid(
  values: Array<number | null>,
  rows: number,
  cols: number,
  normX: number, // 0..1 west->east
  normY: number, // 0..1 south->north
  wrapLon = false
): number | null {
  if (rows < 2 || cols < 2 || values.length < rows * cols) return null;

  const gy = Math.max(0, Math.min(rows - 1, normY * (rows - 1)));
  const y0 = Math.floor(gy);
  const y1 = Math.min(rows - 1, y0 + 1);
  const ty = gy - y0;

  let x0: number;
  let x1: number;
  let tx: number;

  if (wrapLon) {
    const gx = (((normX % 1) + 1) % 1) * cols;
    x0 = Math.floor(gx) % cols;
    x1 = (x0 + 1) % cols;
    tx = gx - Math.floor(gx);
  } else {
    const gx = Math.max(0, Math.min(cols - 1, normX * (cols - 1)));
    x0 = Math.floor(gx);
    x1 = Math.min(cols - 1, x0 + 1);
    tx = gx - x0;
  }

  const v00 = values[y0 * cols + x0];
  const v10 = values[y0 * cols + x1];
  const v01 = values[y1 * cols + x0];
  const v11 = values[y1 * cols + x1];

  // Zero-allocation fast path (99.9% of pixels): eliminates millions of GC array allocations during zoom!
  if (
    v00 !== null &&
    v10 !== null &&
    v01 !== null &&
    v11 !== null &&
    !Number.isNaN(v00) &&
    !Number.isNaN(v10) &&
    !Number.isNaN(v01) &&
    !Number.isNaN(v11)
  ) {
    const invTx = 1 - tx;
    const top = v00 * invTx + v10 * tx;
    const bot = v01 * invTx + v11 * tx;
    return top * (1 - ty) + bot * ty;
  }

  let sum = 0;
  let count = 0;
  const ok00 = v00 !== null && !Number.isNaN(v00);
  const ok10 = v10 !== null && !Number.isNaN(v10);
  const ok01 = v01 !== null && !Number.isNaN(v01);
  const ok11 = v11 !== null && !Number.isNaN(v11);
  if (ok00) { sum += v00; count++; }
  if (ok10) { sum += v10; count++; }
  if (ok01) { sum += v01; count++; }
  if (ok11) { sum += v11; count++; }
  if (count === 0) return null;
  const avg = sum / count;

  const a = ok00 ? v00 : avg;
  const b = ok10 ? v10 : avg;
  const c = ok01 ? v01 : avg;
  const d = ok11 ? v11 : avg;

  const invTx = 1 - tx;
  const top = a * invTx + b * tx;
  const bot = c * invTx + d * tx;
  return top * (1 - ty) + bot * ty;
}

/**
 * Backward-compatible square grid helper.
 */
export function sampleBilinearGrid(
  values: Array<number | null>,
  gridSize: number,
  normX: number,
  normY: number
): number | null {
  return sampleBilinearRectGrid(values, gridSize, gridSize, normX, normY, false);
}

export function renderGridHeatmapDataUrl(
  values: Array<number | null>,
  rows: number,
  cols: number,
  layer: HeatmapLayerKey,
  width = 240,
  height = 140,
  wrapLon = false
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(width, height);
  const stops = HEATMAP_LEGENDS[layer].stops;

  for (let py = 0; py < height; py++) {
    const normY = 1 - py / Math.max(1, height - 1);
    for (let px = 0; px < width; px++) {
      const normX = px / Math.max(1, width - 1);
      const val = sampleBilinearRectGrid(values, rows, cols, normX, normY, wrapLon);
      const offset = (py * width + px) * 4;
      if (val === null) {
        img.data[offset + 3] = 0;
        continue;
      }
      const [r, g, b, a] = interpolateColor(val, stops);
      img.data[offset] = r;
      img.data[offset + 1] = g;
      img.data[offset + 2] = b;
      img.data[offset + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Extracts the array of values for a specific heatmap layer & timestep from a forecast grid.
 */
export function extractGridLayerValues(
  grid: RegionalForecastGridResponse,
  layer: HeatmapLayerKey,
  stepIndex: number
): Array<number | null> {
  const maxIdx = Math.max(0, grid.times.length - 1);
  const clamped = Math.max(0, Math.min(stepIndex, maxIdx));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxIdx, Math.ceil(clamped));
  const frac = clamped - i0;

  const pickArr = (pt: RegionalForecastGridPoint): Array<number | null> => {
    switch (layer) {
      case 'temperature':
        return pt.temperatures;
      case 'wind':
        return pt.windSpeeds;
      case 'precipitation':
        return pt.precipitations;
      case 'pressure':
        return pt.pressures;
      case 'clouds':
        return pt.cloudCovers;
      case 'uv':
        return pt.uvIndices;
      case 'cape':
        return pt.capes;
      case 'aqi':
        return pt.eaqis;
    }
  };

  if (frac < 0.001 || i0 === i1) {
    return grid.points.map((pt) => pickArr(pt)[i0] ?? null);
  }

  return grid.points.map((pt) => {
    const arr = pickArr(pt);
    const v0 = arr[i0];
    const v1 = arr[i1];
    if (v0 === null || v0 === undefined) return v1 ?? null;
    if (v1 === null || v1 === undefined) return v0;
    return v0 + (v1 - v0) * frac;
  });
}

/**
 * Converts a Web Mercator slippy tile pixel (z, x, y, px, py) to WGS84 (lat, lon).
 */
export function tilePixelToLatLon(
  z: number,
  x: number,
  y: number,
  px: number,
  py: number,
  tileSize: number
): { lat: number; lon: number } {
  const n = Math.pow(2, z);
  const fx = (x + (px + 0.5) / tileSize) / n;
  const fy = (y + (py + 0.5) / tileSize) / n;
  const lon = fx * 360 - 180;
  const mercY = Math.PI * (1 - 2 * fy);
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercY) - Math.exp(-mercY)));
  return { lat, lon };
}

/**
 * Smooth Catmull-Rom 1D cubic interpolation helper (clamped to prevent overshoot on precipitation/UV).
 */
function cubicHermite(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const val =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  const lo = Math.min(p1, p2);
  const hi = Math.max(p1, p2);
  return Math.max(lo, Math.min(hi, val));
}

/**
 * Smooth C1 bicubic interpolation over a rectangular rows x cols grid (eliminates diamond/square artifacts).
 */
export function sampleBicubicRectGrid(
  values: Array<number | null>,
  rows: number,
  cols: number,
  normX: number,
  normY: number,
  wrapLon = false
): number | null {
  if (rows < 3 || cols < 3 || values.length < rows * cols) {
    return sampleBilinearRectGrid(values, rows, cols, normX, normY, wrapLon);
  }

  const gy = Math.max(0, Math.min(rows - 1, normY * (rows - 1)));
  const y1 = Math.floor(gy);
  const ty = gy - y1;

  const gx = wrapLon
    ? (((normX % 1) + 1) % 1) * cols
    : Math.max(0, Math.min(cols - 1, normX * (cols - 1)));
  const x1 = Math.floor(gx);
  const tx = gx - x1;

  const getCell = (r: number, c: number): number | null => {
    const cr = Math.max(0, Math.min(rows - 1, r));
    const cc = wrapLon ? ((c % cols) + cols) % cols : Math.max(0, Math.min(cols - 1, c));
    const v = values[cr * cols + cc];
    return typeof v === 'number' && !Number.isNaN(v) ? v : null;
  };

  // Fallback average if any neighbor is null (zero heap allocations per pixel)
  const c00 = getCell(y1, x1);
  const c10 = getCell(y1, x1 + 1);
  const c01 = getCell(y1 + 1, x1);
  const c11 = getCell(y1 + 1, x1 + 1);
  let sum = 0;
  let cnt = 0;
  if (c00 !== null) {
    sum += c00;
    cnt++;
  }
  if (c10 !== null) {
    sum += c10;
    cnt++;
  }
  if (c01 !== null) {
    sum += c01;
    cnt++;
  }
  if (c11 !== null) {
    sum += c11;
    cnt++;
  }
  if (cnt === 0) return null;
  const fallback = sum / cnt;

  const r0 = cubicHermite(
    getCell(y1 - 1, x1 - 1) ?? fallback,
    getCell(y1 - 1, x1) ?? fallback,
    getCell(y1 - 1, x1 + 1) ?? fallback,
    getCell(y1 - 1, x1 + 2) ?? fallback,
    tx
  );
  const r1 = cubicHermite(
    getCell(y1, x1 - 1) ?? fallback,
    c00 ?? fallback,
    c10 ?? fallback,
    getCell(y1, x1 + 2) ?? fallback,
    tx
  );
  const r2 = cubicHermite(
    getCell(y1 + 1, x1 - 1) ?? fallback,
    c01 ?? fallback,
    c11 ?? fallback,
    getCell(y1 + 1, x1 + 2) ?? fallback,
    tx
  );
  const r3 = cubicHermite(
    getCell(y1 + 2, x1 - 1) ?? fallback,
    getCell(y1 + 2, x1) ?? fallback,
    getCell(y1 + 2, x1 + 1) ?? fallback,
    getCell(y1 + 2, x1 + 2) ?? fallback,
    tx
  );

  return cubicHermite(r0, r1, r2, r3, ty);
}

export type FieldSamplingMode = 'continuous' | 'sparse-rain' | 'sparse-cape';

/**
 * Zero-preserving meteorological front sampler for sparse fields (precipitation, CAPE).
 * Prevents a single isolated wet grid node from bleeding across 95% of adjacent dry cells
 * while preserving continuous, razor-sharp frontal rainbands between adjacent wet nodes.
 */
export function sampleSparseRectGrid(
  values: Array<number | null>,
  rows: number,
  cols: number,
  normX: number,
  normY: number,
  wrapLon = false,
  dryCut = 0.12
): number | null {
  if (rows < 2 || cols < 2 || values.length < rows * cols) return null;

  const gy = Math.max(0, Math.min(rows - 1, normY * (rows - 1)));
  const y0 = Math.floor(gy);
  const y1 = Math.min(rows - 1, y0 + 1);
  const ty = gy - y0;

  let x0: number;
  let x1: number;
  let tx: number;
  if (wrapLon) {
    const gx = (((normX % 1) + 1) % 1) * cols;
    x0 = Math.floor(gx) % cols;
    x1 = (x0 + 1) % cols;
    tx = gx - Math.floor(gx);
  } else {
    const gx = Math.max(0, Math.min(cols - 1, normX * (cols - 1)));
    x0 = Math.floor(gx);
    x1 = Math.min(cols - 1, x0 + 1);
    tx = gx - x0;
  }

  const v00 = values[y0 * cols + x0];
  const v10 = values[y0 * cols + x1];
  const v01 = values[y1 * cols + x0];
  const v11 = values[y1 * cols + x1];

  const ok00 = v00 !== null && !Number.isNaN(v00);
  const ok10 = v10 !== null && !Number.isNaN(v10);
  const ok01 = v01 !== null && !Number.isNaN(v01);
  const ok11 = v11 !== null && !Number.isNaN(v11);
  if (!ok00 && !ok10 && !ok01 && !ok11) return null;

  // Bilinear wet-corner support: 0 in completely dry cell, ~0.25 near isolated wet corner, >=0.5 along frontal bands
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const wetSupport =
    ((v00 ?? 0) >= dryCut ? w00 : 0) +
    ((v10 ?? 0) >= dryCut ? w10 : 0) +
    ((v01 ?? 0) >= dryCut ? w01 : 0) +
    ((v11 ?? 0) >= dryCut ? w11 : 0);

  if (wetSupport <= 0.3) return 0;

  const raw = sampleBicubicRectGrid(values, rows, cols, normX, normY, wrapLon);
  if (raw === null || raw <= 0) return 0;

  const edgeT = Math.max(0, Math.min(1, (wetSupport - 0.3) / 0.36));
  const frontMask = edgeT * edgeT * (3 - 2 * edgeT);
  return raw * frontMask;
}

/**
 * Computes the adaptive regional/micro-local HD grid half-span (in degrees) from map zoom and viewport latitude span.
 * Activates continuously from continental zoom (z >= 2.8, span up to 26°) all the way down to hyper-local city/valley
 * zoom (z >= 13, span down to 0.04° = ~750 m node spacing on the 13x13 grid!).
 */
export function computeZoomDetailSpan(zoom: number, viewportLatSpan: number): number | null {
  if (zoom < 2.8) return null;
  const rawSpan = Math.max(0.04, Math.min(26, viewportLatSpan * 1.18));
  return Number(rawSpan.toFixed(3));
}

/**
 * Dual-resolution seamless sampler: uses smooth bicubic interpolation (or zero-preserving sparse front
 * sampling for precipitation/CAPE) with a wide elliptical quintic Hermite radial feather so regional HD
 * detail melts invisibly into the global field with zero straight horizontal/vertical box seams.
 */
export function sampleWeatherFieldAtLatLon(
  lat: number,
  lon: number,
  globalGrid: RegionalForecastGridResponse | null,
  globalValues: Array<number | null> | null,
  regionalGrid: RegionalForecastGridResponse | null,
  regionalValues: Array<number | null> | null,
  samplingMode: FieldSamplingMode = 'continuous'
): number | null {
  const sampleGrid = (
    vals: Array<number | null>,
    rows: number,
    cols: number,
    nx: number,
    ny: number,
    wrapLon: boolean
  ): number | null => {
    if (samplingMode === 'sparse-rain') {
      return sampleSparseRectGrid(vals, rows, cols, nx, ny, wrapLon, 0.12);
    }
    if (samplingMode === 'sparse-cape') {
      return sampleSparseRectGrid(vals, rows, cols, nx, ny, wrapLon, 120);
    }
    return sampleBicubicRectGrid(vals, rows, cols, nx, ny, wrapLon);
  };

  let globalVal: number | null = null;
  if (globalGrid && globalValues && globalValues.length > 0) {
    const rows = globalGrid.rows ?? globalGrid.gridSize;
    const cols = globalGrid.cols ?? globalGrid.gridSize;
    const { south, north } = globalGrid.bounds;
    const normY = Math.max(0, Math.min(1, (lat - south) / Math.max(1e-6, north - south)));
    const normX = ((((lon + 180) % 360) + 360) % 360) / 360;
    globalVal = sampleGrid(globalValues, rows, cols, normX, normY, true);
  }

  if (regionalGrid && regionalValues && regionalValues.length > 0) {
    const { south, north, west, east } = regionalGrid.bounds;
    if (lat >= south && lat <= north && lon >= west && lon <= east) {
      const rows = regionalGrid.rows ?? regionalGrid.gridSize;
      const cols = regionalGrid.cols ?? regionalGrid.gridSize;
      const normY = (lat - south) / Math.max(1e-6, north - south);
      const normX = (lon - west) / Math.max(1e-6, east - west);

      // Elliptical radial distance from regional center (0 at center, 1 at inscribed ellipse edge)
      const dx = (normX - 0.5) * 2;
      const dy = (normY - 0.5) * 2;
      const radial = Math.hypot(dx, dy);

      if (radial < 0.98) {
        const regVal = sampleGrid(regionalValues, rows, cols, normX, normY, false);
        if (regVal !== null) {
          if (globalVal === null) return regVal;
          // Quintic C2 smoothstep from r=0.55 (100% HD across viewport) to r=0.98 (0% HD): invisible transition!
          const t = Math.max(0, Math.min(1, (0.98 - radial) / 0.43));
          const smoothBlend = t * t * t * (t * (t * 6 - 15) + 10);
          return globalVal * (1 - smoothBlend) + regVal * smoothBlend;
        }
      }
    }
  }

  return globalVal;
}

export type LayerVisualPattern = 'smooth' | 'rain-clouds' | 'uv-glow' | 'wind-isotach' | 'clouds-veil';

export interface CloudTileDynamicsGrids {
  globalWindU: Array<number | null> | null;
  globalWindV: Array<number | null> | null;
  regionalWindU: Array<number | null> | null;
  regionalWindV: Array<number | null> | null;
  globalPrecip: Array<number | null> | null;
  regionalPrecip: Array<number | null> | null;
  globalPress: Array<number | null> | null;
  regionalPress: Array<number | null> | null;
}

/**
 * Extracts zonal (U, km/h eastward) and meridional (V, km/h northward) wind components
 * from a forecast grid at any integer or fractional stepIdx.
 */
export function extractGridWindUvValues(
  grid: RegionalForecastGridResponse,
  stepIdx: number
): { u: Array<number | null>; v: Array<number | null> } {
  const DEG2RAD = Math.PI / 180;
  const u: Array<number | null> = [];
  const v: Array<number | null> = [];
  for (const pt of grid.points) {
    const maxIdx = Math.max(0, pt.windSpeeds.length - 1);
    const clamped = Math.max(0, Math.min(maxIdx, stepIdx));
    const i0 = Math.floor(clamped);
    const i1 = Math.min(maxIdx, Math.ceil(clamped));
    const f = clamped - i0;
    const spd0 = pt.windSpeeds[i0] ?? 0;
    const dir0 = ((pt.windDirections[i0] ?? 0) + 180) * DEG2RAD;
    const u0 = Math.sin(dir0) * spd0;
    const v0 = Math.cos(dir0) * spd0;
    if (f < 0.001 || i0 === i1) {
      u.push(u0);
      v.push(v0);
    } else {
      const spd1 = pt.windSpeeds[i1] ?? spd0;
      const dir1 = ((pt.windDirections[i1] ?? pt.windDirections[i0] ?? 0) + 180) * DEG2RAD;
      const u1 = Math.sin(dir1) * spd1;
      const v1 = Math.cos(dir1) * spd1;
      u.push(u0 + (u1 - u0) * f);
      v.push(v0 + (v1 - v0) * f);
    }
  }
  return { u, v };
}

/**
 * Renders a crisp, artifact-free Web Mercator weather tile canvas for MapLibre GL JS.
 * Uses pure continuous bicubic gradients (ZERO blocky pixel hatches, ZERO 1px staircase borders)
 * paired with dedicated atmospheric color & translucency physics per layer:
 * - smooth: silky thermal / barometric / AQI / CAPE gradient
 * - rain-clouds: soft cloud-mist & deep aquatic rain-band gradient (paired with WebGL raindrops!)
 * - uv-glow: luminous warm-gold to ultraviolet daylight sheen, 100% transparent at night (paired with sun badges!)
 * - clouds-veil: photorealistic wind-aligned, convective-aware satellite cloud cover layer
 * - wind-isotach: subtle sea-glass isotach field (used solo beneath flowing curved WebGL streamlines)
 */
export function renderWeatherTileCanvas(
  z: number,
  x: number,
  y: number,
  globalGrid: RegionalForecastGridResponse | null,
  globalValues: Array<number | null> | null,
  regionalGrid: RegionalForecastGridResponse | null,
  regionalValues: Array<number | null> | null,
  layer: HeatmapLayerKey,
  tileSize = 256,
  customStops?: ColorStop[],
  pattern: LayerVisualPattern = 'smooth',
  referenceTimeMs?: number,
  forecastHourOffset = 0,
  cloudDynamics?: CloudTileDynamicsGrids
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = tileSize;
  canvas.height = tileSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(tileSize, tileSize);
  const stops = customStops && customStops.length >= 2 ? customStops : HEATMAP_LEGENDS[layer].stops;
  const samplingMode: FieldSamplingMode =
    layer === 'precipitation'
      ? 'sparse-rain'
      : layer === 'cape'
        ? 'sparse-cape'
        : 'continuous';

  const invN = 1 / Math.pow(2, z);
  const rowLats = new Float64Array(tileSize);
  const colLons = new Float64Array(tileSize);
  for (let py = 0; py < tileSize; py++) {
    const fy = (y + (py + 0.5) / tileSize) * invN;
    const mercY = Math.PI * (1 - 2 * fy);
    rowLats[py] = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercY) - Math.exp(-mercY)));
  }
  for (let px = 0; px < tileSize; px++) {
    const fx = (x + (px + 0.5) / tileSize) * invN;
    colLons[px] = fx * 360 - 180;
  }

  // Exact astronomical subsolar vector for the active forecast timestamp (day/twilight/night cloud lighting!)
  let cloudSunVec = latLonToSunVector(12, 0);
  const DYN_SUB = 13;
  let dynU: Float32Array | null = null;
  let dynV: Float32Array | null = null;
  let dynP: Float32Array | null = null;
  let dynPr: Float32Array | null = null;
  const dynScratch = { windUKmh: 0, windVKmh: 0, precipMm: 0, pressureHpa: 1013.25 };

  if (pattern === 'clouds-veil') {
    const sub = computeSubsolarPoint(referenceTimeMs ?? Date.now());
    cloudSunVec = latLonToSunVector(sub.lat, sub.lon);
    if (cloudDynamics) {
      // Pre-sample synoptic wind, precip & pressure on a 13x13 per-tile subgrid (169 samples instead of 57,600!)
      const total = DYN_SUB * DYN_SUB;
      dynU = new Float32Array(total);
      dynV = new Float32Array(total);
      dynP = new Float32Array(total);
      dynPr = new Float32Array(total);
      for (let sy = 0; sy < DYN_SUB; sy++) {
        const pyIdx = Math.min(tileSize - 1, Math.round((sy / (DYN_SUB - 1)) * (tileSize - 1)));
        const sLat = rowLats[pyIdx];
        for (let sx = 0; sx < DYN_SUB; sx++) {
          const pxIdx = Math.min(tileSize - 1, Math.round((sx / (DYN_SUB - 1)) * (tileSize - 1)));
          const sLon = colLons[pxIdx];
          const k = sy * DYN_SUB + sx;
          dynU[k] =
            sampleWeatherFieldAtLatLon(
              sLat,
              sLon,
              globalGrid,
              cloudDynamics.globalWindU,
              regionalGrid,
              cloudDynamics.regionalWindU,
              'continuous'
            ) ?? 0;
          dynV[k] =
            sampleWeatherFieldAtLatLon(
              sLat,
              sLon,
              globalGrid,
              cloudDynamics.globalWindV,
              regionalGrid,
              cloudDynamics.regionalWindV,
              'continuous'
            ) ?? 0;
          dynP[k] =
            sampleWeatherFieldAtLatLon(
              sLat,
              sLon,
              globalGrid,
              cloudDynamics.globalPrecip,
              regionalGrid,
              cloudDynamics.regionalPrecip,
              'sparse-rain'
            ) ?? 0;
          dynPr[k] =
            sampleWeatherFieldAtLatLon(
              sLat,
              sLon,
              globalGrid,
              cloudDynamics.globalPress,
              regionalGrid,
              cloudDynamics.regionalPress,
              'continuous'
            ) ?? 1013.25;
        }
      }
    }
  }

  const invTileSpan = tileSize > 1 ? (DYN_SUB - 1) / (tileSize - 1) : 0;

  for (let py = 0; py < tileSize; py++) {
    const lat = rowLats[py];
    const gy = py * invTileSpan;
    const y0 = Math.min(DYN_SUB - 2, Math.floor(gy));
    const ty = gy - y0;
    const row0 = y0 * DYN_SUB;
    const row1 = row0 + DYN_SUB;

    for (let px = 0; px < tileSize; px++) {
      const offset = (py * tileSize + px) * 4;
      const lon = colLons[px];
      const val = sampleWeatherFieldAtLatLon(
        lat,
        lon,
        globalGrid,
        globalValues,
        regionalGrid,
        regionalValues,
        samplingMode
      );
      if (val === null || (pattern === 'clouds-veil' && val < 4)) {
        img.data[offset + 3] = 0;
        continue;
      }

      let [r, g, b, a] = interpolateColor(val, stops);

      if (pattern === 'rain-clouds') {
        // Meteorologically realistic rain fronts: strictly transparent below 0.12 mm/h,
        // crisp luminous cloud-rim (0.12..0.30 mm/h), vibrant blue/violet/magenta core above 0.30 mm/h.
        if (val < 0.12) {
          a = 0;
        } else if (val < 0.30) {
          const mistT = (val - 0.12) / 0.18;
          const soft = mistT * mistT * (3 - 2 * mistT);
          r = Math.round(212 * (1 - soft) + r * soft);
          g = Math.round(236 * (1 - soft) + g * soft);
          b = Math.round(255 * (1 - soft) + b * soft);
          a = Math.round(Math.max(140, a) * soft);
        }
      } else if (pattern === 'uv-glow') {
        // Silky solar radiance fade at twilight terminator (UV 0.6 -> 1.8)
        if (val < 0.6) {
          a = 0;
        } else if (val < 1.8) {
          const sunT = (val - 0.6) / 1.2;
          a = Math.round(a * sunT * sunT * (3 - 2 * sunT));
        }
      } else if (pattern === 'clouds-veil') {
        const absLat = Math.abs(lat);
        if (absLat >= 84.2) {
          img.data[offset + 3] = 0;
          continue;
        }
        // Photorealistic spherical FBM + REAL wind-aligned & precipitation-thickened satellite clouds
        let localDynamics: typeof dynScratch | undefined;
        if (dynU && dynV && dynP && dynPr) {
          const gx = px * invTileSpan;
          const x0 = Math.min(DYN_SUB - 2, Math.floor(gx));
          const tx = gx - x0;
          const i00 = row0 + x0;
          const i10 = i00 + 1;
          const i01 = row1 + x0;
          const i11 = i01 + 1;
          const w00 = (1 - tx) * (1 - ty);
          const w10 = tx * (1 - ty);
          const w01 = (1 - tx) * ty;
          const w11 = tx * ty;
          dynScratch.windUKmh = dynU[i00] * w00 + dynU[i10] * w10 + dynU[i01] * w01 + dynU[i11] * w11;
          dynScratch.windVKmh = dynV[i00] * w00 + dynV[i10] * w10 + dynV[i01] * w01 + dynV[i11] * w11;
          dynScratch.precipMm = dynP[i00] * w00 + dynP[i10] * w10 + dynP[i01] * w01 + dynP[i11] * w11;
          dynScratch.pressureHpa = dynPr[i00] * w00 + dynPr[i10] * w10 + dynPr[i01] * w01 + dynPr[i11] * w11;
          localDynamics = dynScratch;
        }
        const [cr, cg, cb, ca] = sampleRealisticCloudPixel(
          lat,
          lon,
          val,
          cloudSunVec,
          z,
          forecastHourOffset,
          localDynamics
        );
        const polarFade =
          absLat > 80.0
            ? (() => {
                const t = (84.2 - absLat) / 4.2;
                return t * t * (3 - 2 * t);
              })()
            : 1;
        r = cr;
        g = cg;
        b = cb;
        a = Math.round(ca * polarFade);
      }

      img.data[offset] = r;
      img.data[offset + 1] = g;
      img.data[offset + 2] = b;
      img.data[offset + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Official Environment Canada GeoMet GDPS 15 km continuous global WMS forecast layers.
 * Continuous across all continents & oceans at every zoom level with native TIME= forecasting!
 */
export const GEOMET_WMS_LAYERS: Partial<
  Record<HeatmapLayerKey, { wmsLayer: string; style?: string; label: string; description: string }>
> = {
  temperature: {
    wmsLayer: 'GDPS_15km_AirTemp_2m',
    style: 'TEMPSUMMER-LINEAR',
    label: 'Températures (GDPS 15 km)',
    description:
      'Champ thermique mondial continu à 2 m (échelle calibrée : 0°C bleu, 10°C vert, 20°C jaune, 30–40°C rouge).',
  },
  precipitation: {
    wmsLayer: 'GDPS_15km_Precip-Accum3h',
    label: 'Précipitations (GDPS 15 km)',
    description:
      'Précipitations mondiales continues sur 3 h (modèle global GDPS 15 km — ECCC GeoMet) : fronts, pluies et tempêtes sans coupure.',
  },
  wind: {
    wmsLayer: 'GDPS_15km_WindSpeed_10m',
    label: 'Vent 10 m (GDPS 15 km)',
    description:
      'Vitesse continue des vents à 10 m sur le globe (modèle global GDPS 15 km — ECCC GeoMet).',
  },
  uv: {
    wmsLayer: 'GDPS_15km_UVIndex',
    style: 'UVIndex_0to16_Dis',
    label: 'Indices UV (GDPS 15 km)',
    description:
      'Indice UV solaire mondial continu (GDPS 15 km — ECCC GeoMet), transparent la nuit pour une superposition directe.',
  },
  pressure: {
    wmsLayer: 'GDPS_15km_Pressure_MSL',
    label: 'Pression MSL (GDPS 15 km)',
    description:
      'Pression atmosphérique continue au niveau de la mer et isobares mondiaux (GDPS 15 km — ECCC GeoMet).',
  },
  clouds: {
    wmsLayer: 'GDPS_15km_TotalCloudCover',
    label: 'Nébulosité (GDPS 15 km)',
    description:
      'Couverture nuageuse mondiale continue (GDPS 15 km — ECCC GeoMet) synchronisée avec la chronologie.',
  },
  cape: {
    wmsLayer: 'GDPS_15km_CAPE',
    label: 'Orages CAPE (GDPS 15 km)',
    description:
      'Énergie convective potentielle disponible (CAPE) continue à 15 km pour repérer les zones orageuses mondiales.',
  },
};

/**
 * Snaps a desired forecast ISO timestamp to the closest valid published timestamp for a WMS layer.
 * Allows combining 1-hour layers (Temp, Wind, UV) with 3-hour layers (Precip) cleanly without 400s.
 */
export function resolveClosestPublishedTime(targetIso: string, publishedTimes: string[]): string {
  if (!publishedTimes || publishedTimes.length === 0) return targetIso;
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) return publishedTimes[0];
  let best = publishedTimes[0];
  let bestDiff = Infinity;
  for (const iso of publishedTimes) {
    const diff = Math.abs(Date.parse(iso) - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = iso;
    }
  }
  return best;
}

/**
 * Generates clean 1-hour UTC ISO timestamps (HH:00Z) for 72 hours (73 steps).
 */
export function buildContinuousForecastTimeline(nowMs = Date.now(), steps = 73): string[] {
  const dt = new Date(nowMs);
  const startUtcMs = Date.UTC(
    dt.getUTCFullYear(),
    dt.getUTCMonth(),
    dt.getUTCDate(),
    dt.getUTCHours(),
    0,
    0
  );

  const list: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = new Date(startUtcMs + i * 3600_000);
    list.push(t.toISOString().replace(/\.\d{3}Z$/, 'Z'));
  }
  return list;
}

/**
 * Builds a MapLibre GL JS compatible WMS tile URL template using {bbox-epsg-3857} for ECCC GeoMet GDPS.
 */
export function buildGeometWmsTileUrl(wmsLayer: string, isoTimeUtc: string, style = ''): string {
  const normalizedTime = isoTimeUtc.endsWith('Z')
    ? isoTimeUtc
    : isoTimeUtc.length === 16
      ? `${isoTimeUtc}:00Z`
      : `${isoTimeUtc}Z`;
  return `https://geo.weather.gc.ca/geomet?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${encodeURIComponent(
    wmsLayer
  )}&STYLES=${encodeURIComponent(style)}&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=true&TIME=${encodeURIComponent(
    normalizedTime
  )}`;
}

/**
 * Builds a fast server-cached 512px WMS tile URL (/api/weather/wms-tile) for MapLibre GL JS.
 * Cuts tile count by 4x vs 256px and serves cached frames in <15ms during time-lapse playback.
 */
export function buildCachedGeometProxyTileUrl(
  wmsLayer: string,
  isoTimeUtc: string,
  size: 256 | 512 = 512,
  style = ''
): string {
  const normalizedTime = isoTimeUtc.endsWith('Z')
    ? isoTimeUtc
    : isoTimeUtc.length === 16
      ? `${isoTimeUtc}:00Z`
      : `${isoTimeUtc}Z`;
  const styleQuery = style ? `&style=${encodeURIComponent(style)}` : '';
  return `/api/weather/wms-tile?layer=${encodeURIComponent(
    wmsLayer
  )}&time=${encodeURIComponent(normalizedTime)}&size=${size}${styleQuery}&bbox={bbox-epsg-3857}`;
}

/**
 * Estimates realistic Google Earth-style camera altitude (in km) from MapLibre zoom level and latitude.
 */
export function estimateCameraAltitudeKm(zoom: number, lat: number): number {
  const cosLat = Math.max(0.25, Math.cos((Math.abs(lat) * Math.PI) / 180));
  // Earth circumference / 2^zoom calibrated to orbital view (~17,000 km at z1.8 -> ~12 km at z12)
  const km = (59_000 * cosLat) / Math.pow(2, zoom);
  return Math.max(0.3, Number(km.toFixed(km >= 100 ? 0 : 1)));
}

