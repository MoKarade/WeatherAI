// Real-Time Global Geostationary Satellite Cloud & Precipitation Atlas (SSEC/NOAA GOES-19 + GOES-18 + Meteosat + Himawari + CMORPH2)
// Packs live global IR (R), daytime Visible (G), Visible valid mask (B), and satellite CMORPH2 precipitation core (A)
// into a crisp Web Mercator GPU texture for photorealistic NOAA GeoColor clouds & satellite-matched precipitation.

export type LiveSatelliteProduct =
  | 'globalir'
  | 'globalvis-tsp'
  | 'global1kmvis'
  | 'c2accum1hr'
  | 'globalir-rr';

export interface SatelliteTimesResponse {
  fetchedAt: string;
  latestIrTime: string | null;
  latestVisTime: string | null;
  latestPrecipTime: string | null;
  irTimes: string[];
  visTimes: string[];
  precipTimes: string[];
}

export interface PackedSatelliteCloudAtlas {
  width: number;
  height: number;
  /**
   * RGBA Uint8Array in Web Mercator [0..1]x[0..1] (y=0 North +85.05°, y=height-1 South -85.05°):
   * - R: Real-time Global IR 10.7µm brightness (0..255, higher = colder/higher cloud tops)
   * - G: Real-time Global Visible cloud luminance (0..255, sharp daytime cumulus & marine stratocumulus)
   * - B: Daytime Visible validity mask (0..255, 255 = sunlit valid visible data, 0 = night)
   * - A: Real-time NOAA CMORPH2 satellite precipitation intensity (0..255, highlights deep convective cores)
   */
  data: Uint8Array;
  irTime: string | null;
  visTime: string | null;
  precipTime: string | null;
  fetchedAtMs: number;
}

/**
 * Parses SSEC RealEarth UTC timestamp string "YYYYMMDD.HHMMSS" into epoch milliseconds.
 */
export function parseSatelliteTimestampMs(ts: string | null | undefined): number | null {
  if (!ts) return null;
  const m = /^(\d{4})(\d{2})(\d{2})\.(\d{2})(\d{2})(\d{2})$/.exec(ts.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const ms = Date.UTC(year, month, day, hour, minute, second);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Builds same-origin cached satellite tile proxy URL.
 */
export function buildSatelliteTileUrl(
  product: LiveSatelliteProduct,
  z: number | string,
  x: number | string,
  y: number | string,
  time?: string | null
): string {
  const base = `/api/weather/satellite-tile/${product}/${z}/${x}/${y}`;
  if (time && /^\d{8}\.\d{6}$/.test(time)) {
    return `${base}?time=${encodeURIComponent(time)}`;
  }
  return base;
}

/**
 * Computes how strongly live satellite observation anchors the cloud field vs future forecast evolution.
 * - At Direct (t = 0h): 1.0 (100% locked to real live satellite imagery)
 * - From t = 0h to +14h: smooth C1 hermite transition as satellite clouds advect & morph into forecast
 * - Beyond +14h: 0.0 (pure advected real Open-Meteo hourly forecast)
 */
export function computeSatelliteBlendWeight(forecastHourOffset: number): number {
  const h = Math.max(0, forecastHourOffset);
  if (h <= 0.01) return 1.0;
  if (h >= 14.0) return 0.0;
  const t = h / 14.0;
  const smooth = t * t * (3 - 2 * t);
  return 1.0 - smooth;
}

/**
 * Decodes CMORPH2 RGBA pixel into a normalized [0..255] satellite precipitation intensity byte.
 * CMORPH2 renders transparent pixels for dry areas, cyan/blue for light rain, green/yellow for moderate,
 * and orange/red/magenta for intense convective rain bands.
 */
export function decodeCmorphPrecipIntensity(r: number, g: number, b: number, a: number): number {
  if (a < 24) return 0;
  // Estimate rain intensity from CMORPH2 spectral ramp:
  // Cyan/light-blue -> low (~65), green -> moderate (~135), yellow/orange -> heavy (~200), red/magenta -> extreme (~250)
  const alphaNorm = a / 255;
  let score = 0.25;
  if (r > 180 && g < 120) {
    // Red / magenta intense convective core
    score = 0.96;
  } else if (r > 180 && g >= 120) {
    // Yellow / orange heavy rain
    score = 0.78;
  } else if (g > 150 && r < 140 && b < 140) {
    // Green moderate rain
    score = 0.56;
  } else {
    // Cyan / blue light-to-moderate rain
    score = 0.34;
  }
  return Math.max(0, Math.min(255, Math.round(score * alphaNorm * 255)));
}

/**
 * Packs live IR, Daytime Visible, and CMORPH2 Precipitation RGBA buffers into a single GPU atlas buffer.
 */
export function packGeoColorSatelliteRgba(
  irRgba: Uint8ClampedArray,
  visRgba: Uint8ClampedArray | null,
  precipRgba: Uint8ClampedArray | null,
  width: number,
  height: number
): Uint8Array {
  const pixelCount = width * height;
  const out = new Uint8Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const irA = irRgba[o + 3];
    // Luminance of Global IR tile (higher = colder cloud top)
    const irLum =
      irA > 16 ? Math.round(irRgba[o] * 0.299 + irRgba[o + 1] * 0.587 + irRgba[o + 2] * 0.114) : 0;

    let visLum = 0;
    let visValid = 0;
    if (visRgba) {
      const va = visRgba[o + 3];
      if (va > 20) {
        visLum = Math.round(
          visRgba[o] * 0.299 + visRgba[o + 1] * 0.587 + visRgba[o + 2] * 0.114
        );
        visValid = va;
      }
    }

    const precipByte = precipRgba
      ? decodeCmorphPrecipIntensity(
          precipRgba[o],
          precipRgba[o + 1],
          precipRgba[o + 2],
          precipRgba[o + 3]
        )
      : 0;

    out[o] = irLum;
    out[o + 1] = visLum;
    out[o + 2] = visValid;
    out[o + 3] = precipByte;
  }
  return out;
}

function loadTileImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      resolve(null);
    }, 8500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 1 && img.naturalHeight > 1 ? img : null);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function stitchProductTilesToRgba(
  product: LiveSatelliteProduct,
  zoom: number,
  time: string | null | undefined
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number; loadedCount: number } | null> {
  if (typeof document === 'undefined') return null;
  const grid = 1 << zoom;
  const tileSize = 256;
  const size = grid * tileSize;

  const jobs: Array<{ x: number; y: number; promise: Promise<HTMLImageElement | null> }> = [];
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      jobs.push({
        x,
        y,
        promise: loadTileImage(buildSatelliteTileUrl(product, zoom, x, y, time)),
      });
    }
  }

  const results = await Promise.all(jobs.map((j) => j.promise));
  let loadedCount = 0;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  for (let i = 0; i < jobs.length; i++) {
    const img = results[i];
    if (!img) continue;
    loadedCount += 1;
    ctx.drawImage(img, jobs[i].x * tileSize, jobs[i].y * tileSize, tileSize, tileSize);
  }

  if (loadedCount === 0) return null;
  const imgData = ctx.getImageData(0, 0, size, size);
  return { rgba: imgData.data, width: size, height: size, loadedCount };
}

/**
 * Downloads and packs a real-time 1024×1024 (z=2) global geostationary satellite atlas
 * combining SSEC Global IR + Global Daytime Visible + NOAA CMORPH2 Satellite Precipitation.
 */
export async function fetchGlobalSatelliteCloudAtlas(
  times: SatelliteTimesResponse | null,
  zoom: 1 | 2 = 2
): Promise<PackedSatelliteCloudAtlas | null> {
  const irTime = times?.latestIrTime ?? null;
  const visTime = times?.latestVisTime ?? null;
  const precipTime = times?.latestPrecipTime ?? null;

  const [irRes, visRes, precipRes] = await Promise.all([
    stitchProductTilesToRgba('globalir', zoom, irTime),
    stitchProductTilesToRgba('globalvis-tsp', zoom, visTime),
    stitchProductTilesToRgba('c2accum1hr', zoom, precipTime),
  ]);

  if (!irRes || irRes.loadedCount < Math.max(1, (1 << zoom))) {
    return null;
  }

  const packed = packGeoColorSatelliteRgba(
    irRes.rgba,
    visRes && visRes.width === irRes.width ? visRes.rgba : null,
    precipRes && precipRes.width === irRes.width ? precipRes.rgba : null,
    irRes.width,
    irRes.height
  );

  return {
    width: irRes.width,
    height: irRes.height,
    data: packed,
    irTime,
    visTime,
    precipTime,
    fetchedAtMs: Date.now(),
  };
}
