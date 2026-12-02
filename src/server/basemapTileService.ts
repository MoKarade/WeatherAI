import zlib from 'node:zlib';

export type BasemapProvider =
  | 'earth'
  | 'topo'
  | 'osm'
  | 'roads'
  | 'labels'
  | 'terrarium'
  | 'nasa'
  | 'rainviewer';

export interface BasemapTileOptions {
  layerId?: string;
  matrixSet?: string;
  ext?: string;
  date?: string;
  rvPath?: string;
  scheme?: string;
  smooth?: string;
}

export interface BasemapTileResult {
  contentType: string;
  buffer: Buffer;
  isFallback: boolean;
}

const ALLOWED_PROVIDERS = new Set<BasemapProvider>([
  'earth',
  'topo',
  'osm',
  'roads',
  'labels',
  'terrarium',
  'nasa',
  'rainviewer',
]);

const ALLOWED_NASA_LAYERS = new Set<string>([
  'MODIS_Terra_CorrectedReflectance_TrueColor',
  'GHRSST_L4_MUR_Sea_Surface_Temperature',
  'IMERG_Precipitation_Rate',
]);

const ALLOWED_NASA_MATRIX_SETS = new Set<string>([
  'GoogleMapsCompatible_Level9',
  'GoogleMapsCompatible_Level7',
  'GoogleMapsCompatible_Level6',
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Encodes a solid-color RGBA PNG of arbitrary dimensions using Node's built-in zlib.
 */
export function createSolidRgbaPng(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a: number
): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowBytes = 1 + width * 4;
  const raw = Buffer.alloc(rowBytes * height);
  const singleRow = Buffer.alloc(rowBytes);
  singleRow[0] = 0; // filter None
  for (let x = 0; x < width; x++) {
    const off = 1 + x * 4;
    singleRow[off] = r;
    singleRow[off + 1] = g;
    singleRow[off + 2] = b;
    singleRow[off + 3] = a;
  }
  for (let y = 0; y < height; y++) {
    singleRow.copy(raw, y * rowBytes);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const TRANSPARENT_PNG = createSolidRgbaPng(1, 1, 0, 0, 0, 0);
const DEEP_OCEAN_256_PNG = createSolidRgbaPng(256, 256, 7, 22, 44, 255);
// Terrarium encoding: elevation = (R * 256 + G + B / 256) - 32768 => (128 * 256 + 0 + 0) - 32768 = 0m
const TERRARIUM_SEA_LEVEL_256_PNG = createSolidRgbaPng(256, 256, 128, 0, 0, 255);

const BASEMAP_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_CACHED_BASEMAP_TILES = 450;
const basemapCache = new Map<string, { expiresAt: number; contentType: string; buffer: Buffer }>();
const basemapInFlight = new Map<string, Promise<BasemapTileResult>>();

export function isValidBasemapProvider(raw: string): raw is BasemapProvider {
  return ALLOWED_PROVIDERS.has(raw as BasemapProvider);
}

/**
 * Validates tile coordinates and constructs strictly allowlisted HTTPS upstream mirror URLs.
 * Never accepts arbitrary hostnames or URLs (eliminates SSRF by design).
 */
export function resolveBasemapUpstreamUrls(
  provider: string,
  zRaw: number,
  xRaw: number,
  yRaw: number,
  opts: BasemapTileOptions = {}
): string[] | null {
  if (!isValidBasemapProvider(provider)) return null;
  if (!Number.isInteger(zRaw) || zRaw < 0 || zRaw > 19) return null;
  const maxCoord = Math.pow(2, zRaw);
  if (!Number.isInteger(xRaw) || xRaw < 0 || xRaw >= maxCoord) return null;
  if (!Number.isInteger(yRaw) || yRaw < 0 || yRaw >= maxCoord) return null;

  const z = zRaw;
  const x = xRaw;
  const y = yRaw;

  switch (provider) {
    case 'earth':
      return [
        `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`,
      ];
    case 'topo':
      return [
        `https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`,
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`,
        `https://a.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`,
      ];
    case 'osm':
      return [
        `https://a.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`,
        `https://b.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`,
        `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      ];
    case 'roads':
      return [
        `https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`,
        `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`,
      ];
    case 'labels':
      return [
        `https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`,
        `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`,
        `https://a.basemaps.cartocdn.com/dark_only_labels/${z}/${x}/${y}.png`,
      ];
    case 'terrarium':
      if (z > 15) return [];
      return [`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`];
    case 'nasa': {
      const layerId = String(opts.layerId ?? '');
      const matrixSet = String(opts.matrixSet ?? '');
      const ext = opts.ext === 'jpg' ? 'jpg' : opts.ext === 'png' ? 'png' : '';
      const date = String(opts.date ?? '');
      if (
        !ALLOWED_NASA_LAYERS.has(layerId) ||
        !ALLOWED_NASA_MATRIX_SETS.has(matrixSet) ||
        !ext ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ) {
        return null;
      }
      return [
        `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layerId}/default/${date}/${matrixSet}/${z}/${y}/${x}.${ext}`,
      ];
    }
    case 'rainviewer': {
      const rvPath = String(opts.rvPath ?? '');
      const scheme = String(opts.scheme ?? '2');
      const smooth = String(opts.smooth ?? '1_1');
      if (
        !rvPath ||
        rvPath.includes('..') ||
        !/^\/v2\/(radar|satellite)\/[a-zA-Z0-9_/-]+$/.test(rvPath) ||
        !/^[0-8]$/.test(scheme) ||
        !/^[01]_[01]$/.test(smooth)
      ) {
        return null;
      }
      return [`https://tilecache.rainviewer.com${rvPath}/256/${z}/${x}/${y}/${scheme}/${smooth}.png`];
    }
  }
}

export function getFallbackBasemapTile(provider: BasemapProvider): BasemapTileResult {
  if (provider === 'terrarium') {
    return {
      contentType: 'image/png',
      buffer: TERRARIUM_SEA_LEVEL_256_PNG,
      isFallback: true,
    };
  }
  if (provider === 'earth' || provider === 'topo' || provider === 'osm') {
    return {
      contentType: 'image/png',
      buffer: DEEP_OCEAN_256_PNG,
      isFallback: true,
    };
  }
  return {
    contentType: 'image/png',
    buffer: TRANSPARENT_PNG,
    isFallback: true,
  };
}

/**
 * Fetches a map tile through our same-origin server proxy with automatic multi-mirror failover,
 * LRU RAM caching, in-flight deduplication, and guaranteed valid image fallback (zero AJAXError).
 */
export async function fetchCachedBasemapTile(
  provider: string,
  z: number,
  x: number,
  y: number,
  opts: BasemapTileOptions = {}
): Promise<BasemapTileResult | null> {
  const urls = resolveBasemapUpstreamUrls(provider, z, x, y, opts);
  if (urls === null) return null;

  const typedProvider = provider as BasemapProvider;
  if (urls.length === 0) {
    return getFallbackBasemapTile(typedProvider);
  }

  const optKey =
    typedProvider === 'nasa'
      ? `${opts.layerId}|${opts.date}|${opts.matrixSet}|${opts.ext}`
      : typedProvider === 'rainviewer'
        ? `${opts.rvPath}|${opts.scheme}|${opts.smooth}`
        : '';
  const cacheKey = `${typedProvider}|${z}/${x}/${y}|${optKey}`;

  const hit = basemapCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    basemapCache.delete(cacheKey);
    basemapCache.set(cacheKey, hit);
    return { contentType: hit.contentType, buffer: hit.buffer, isFallback: false };
  }

  const inflight = basemapInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<BasemapTileResult> => {
    for (const url of urls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            Accept: 'image/webp,image/avif,image/png,image/jpeg,image/*;q=0.8',
            'User-Agent': 'MeteoScope/3.1 (https://meteoscope.app; tile-proxy)',
          },
        });
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.startsWith('image/')) continue;
        const arrBuf = await res.arrayBuffer();
        if (arrBuf.byteLength < 42) continue;
        const buffer = Buffer.from(arrBuf);

        if (basemapCache.size >= MAX_CACHED_BASEMAP_TILES) {
          const oldest = basemapCache.keys().next().value;
          if (oldest) basemapCache.delete(oldest);
        }
        basemapCache.set(cacheKey, {
          expiresAt: Date.now() + BASEMAP_TTL_MS,
          contentType: ct,
          buffer,
        });
        return { contentType: ct, buffer, isFallback: false };
      } catch {
        // try next mirror
      } finally {
        clearTimeout(timer);
      }
    }

    return getFallbackBasemapTile(typedProvider);
  })().finally(() => {
    basemapInFlight.delete(cacheKey);
  });

  basemapInFlight.set(cacheKey, task);
  return task;
}
