import { buildContinuousForecastTimeline } from '../utils/mapHeatmap.ts';
import { isValidIsoUtcTimestamp } from './securityGuard.ts';
import { enhanceRealCloudTilePng } from './cloudTileShader.ts';

export interface GeometTimesPayload {
  layer: string;
  defaultTime: string | null;
  times: string[];
  stepHours: number;
  fetchedAt: string;
}

const ALLOWED_GEOMET_LAYERS = new Set<string>([
  'GDPS_15km_AirTemp_2m',
  'GDPS_15km_Precip-Accum3h',
  'GDPS_15km_WindSpeed_10m',
  'GDPS_15km_UVIndex',
  'GDPS_15km_Pressure_MSL',
  'GDPS_15km_TotalCloudCover',
  'GDPS_15km_CAPE',
]);

// Calibrated ECCC GeoMet styles so colors match true physical ranges:
// - TEMPSUMMER-LINEAR: 0°C=blue, +10°C=green, +20°C=yellow, +30°C=red, +40°C=dark crimson
//   (fixes default TEMPERATURE-LINEAR which painted +15°C..+20°C bright red!)
// - UVIndex_0to16_Dis: 100% transparent on the night side (UV < 1) for clean globe superposition
const LAYER_DEFAULT_STYLES: Record<string, string> = {
  GDPS_15km_AirTemp_2m: 'TEMPSUMMER-LINEAR',
  GDPS_15km_UVIndex: 'UVIndex_0to16_Dis',
};

const ALLOWED_STYLES = new Set<string>([
  '',
  'TEMPSUMMER-LINEAR',
  'TEMPERATURE-LINEAR',
  'TEMPERATURE',
  'UVIndex_0to16_Dis',
  'UVIndex_LowtoExtreme_Dis',
]);

const CAPABILITIES_TTL_MS = 20 * 60 * 1000;
const capabilitiesCache = new Map<string, { expiresAt: number; data: GeometTimesPayload }>();
const capabilitiesInFlight = new Map<string, Promise<GeometTimesPayload>>();

const TILE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHED_TILES = 600;
const tileCache = new Map<string, { expiresAt: number; contentType: string; buffer: Buffer }>();
const tileInFlight = new Map<string, Promise<{ contentType: string; buffer: Buffer }>>();
let geometCircuitOpenUntilMs = 0;

/**
 * Parses the exact ISO8601 forecast time list from ECCC GeoMet WMS GetCapabilities XML.
 * Handles both explicit comma-separated lists and ISO start/end/period intervals.
 */
export function parseGeometCapabilitiesTimes(xml: string): {
  defaultTime: string | null;
  times: string[];
} {
  const dimMatch = xml.match(/<Dimension[^>]*name="time"[^>]*>([\s\S]*?)<\/Dimension>/i);
  if (!dimMatch) {
    return { defaultTime: null, times: [] };
  }
  const fullTag = dimMatch[0];
  const defaultMatch = fullTag.match(/default="([^"]+)"/i);
  const defaultTime = defaultMatch ? defaultMatch[1].trim() : null;
  const body = dimMatch[1].trim();
  if (!body) return { defaultTime, times: [] };

  const rawTokens = body
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const times: string[] = [];
  for (const tok of rawTokens) {
    if (tok.includes('/')) {
      const [startStr, endStr, periodStr] = tok.split('/');
      const startMs = Date.parse(startStr);
      const endMs = Date.parse(endStr);
      const stepMatch = periodStr?.match(/PT(\d+)H/i);
      const stepH = stepMatch ? Number(stepMatch[1]) : 3;
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && stepH > 0) {
        const stepMs = stepH * 3600_000;
        for (let t = startMs; t <= endMs && times.length < 240; t += stepMs) {
          times.push(new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z'));
        }
      }
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(tok)) {
      times.push(tok);
    }
  }

  return { defaultTime, times };
}

/**
 * Selects a clean chronological forecast timeline from GeoMet's published times
 * starting at/near the current time (or defaultTime) for up to 5 days (+120 h).
 */
export function selectActiveForecastTimeline(
  publishedTimes: string[],
  defaultTime: string | null,
  nowMs = Date.now(),
  maxHorizonHours = 120
): { times: string[]; stepHours: number } {
  if (publishedTimes.length === 0) {
    return { times: buildContinuousForecastTimeline(nowMs, 41), stepHours: 3 };
  }

  // Anchor at the nearest valid timestamp >= now - 90min (or defaultTime if clock differs)
  const sorted = [...publishedTimes].sort();
  let startIdx = 0;

  if (defaultTime) {
    const defIdx = sorted.indexOf(defaultTime);
    if (defIdx >= 0) startIdx = defIdx;
  } else {
    const threshold = nowMs - 90 * 60_000;
    const found = sorted.findIndex((t) => Date.parse(t) >= threshold);
    if (found >= 0) startIdx = found;
  }

  const startMs = Date.parse(sorted[startIdx]);
  const endMs = startMs + maxHorizonHours * 3600_000;
  const sliced = sorted.filter((t, i) => i >= startIdx && Date.parse(t) <= endMs);

  let stepHours = 3;
  if (sliced.length >= 2) {
    const diffH = Math.round((Date.parse(sliced[1]) - Date.parse(sliced[0])) / 3600_000);
    if (diffH >= 1 && diffH <= 12) stepHours = diffH;
  }

  return {
    times: sliced.length > 0 ? sliced : sorted.slice(0, 41),
    stepHours,
  };
}

export function isAllowedGeometLayer(layer: string): boolean {
  return ALLOWED_GEOMET_LAYERS.has(layer);
}

/**
 * Fetches & caches the exact published valid TIME steps for a GeoMet GDPS layer.
 */
export async function fetchGeometLayerTimes(layer: string): Promise<GeometTimesPayload> {
  if (!isAllowedGeometLayer(layer)) {
    throw new Error('Couche GeoMet non autorisée.');
  }

  const cached = capabilitiesCache.get(layer);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const pending = capabilitiesInFlight.get(layer);
  if (pending) return pending;

  const task = (async (): Promise<GeometTimesPayload> => {
    const url = `https://geo.weather.gc.ca/geomet?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities&LAYER=${encodeURIComponent(
      layer
    )}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'MeteoScope/2.0 (geomet-capabilities)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const parsed = parseGeometCapabilitiesTimes(xml);
      const selected = selectActiveForecastTimeline(parsed.times, parsed.defaultTime);
      const payload: GeometTimesPayload = {
        layer,
        defaultTime: parsed.defaultTime,
        times: selected.times,
        stepHours: selected.stepHours,
        fetchedAt: new Date().toISOString(),
      };
      capabilitiesCache.set(layer, { expiresAt: Date.now() + CAPABILITIES_TTL_MS, data: payload });
      return payload;
    } catch {
      const fallback: GeometTimesPayload = {
        layer,
        defaultTime: null,
        times: buildContinuousForecastTimeline(Date.now(), 41),
        stepHours: 3,
        fetchedAt: new Date().toISOString(),
      };
      return fallback;
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    capabilitiesInFlight.delete(layer);
  });

  capabilitiesInFlight.set(layer, task);
  return task;
}

/**
 * Fast LRU-cached + in-flight-deduplicated WMS tile proxy for ECCC GeoMet GDPS 15 km.
 * Uses 512x512 tiles (4x fewer requests per screen than 256x256!) and caches PNGs in RAM.
 */
export async function fetchCachedGeometTile(
  layer: string,
  timeIso: string,
  bbox: string,
  size = 512,
  requestedStyle?: string
): Promise<{ contentType: string; buffer: Buffer }> {
  if (!isAllowedGeometLayer(layer)) {
    throw new Error('Couche WMS invalide.');
  }
  const safeSize = size === 256 ? 256 : 512;
  // Normalize bbox precision slightly to maximize cache hit rate across minor float noise
  const bboxParts = bbox.split(',').map((n) => Number(n));
  if (bboxParts.length !== 4 || bboxParts.some((n) => !Number.isFinite(n))) {
    throw new Error('BBOX invalide.');
  }
  const normBbox = bboxParts.map((n) => Math.round(n)).join(',');
  const cleanTime = timeIso.trim();
  if (!isValidIsoUtcTimestamp(cleanTime)) {
    throw new Error('Horodatage WMS invalide.');
  }
  const trimmedStyle = (requestedStyle ?? '').trim();
  const effectiveStyle =
    trimmedStyle && ALLOWED_STYLES.has(trimmedStyle)
      ? trimmedStyle
      : LAYER_DEFAULT_STYLES[layer] ?? '';
  const key = `${layer}|${effectiveStyle}|${cleanTime}|${safeSize}|${normBbox}`;

  const hit = tileCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    // Refresh LRU order
    tileCache.delete(key);
    tileCache.set(key, hit);
    return { contentType: hit.contentType, buffer: hit.buffer };
  }

  const inflight = tileInFlight.get(key);
  if (inflight) return inflight;

  if (Date.now() < geometCircuitOpenUntilMs) {
    throw new Error('GeoMet temporairement indisponible (circuit-breaker)');
  }

  const task = (async () => {
    const upstreamUrl =
      `https://geo.weather.gc.ca/geomet?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap` +
      `&LAYERS=${encodeURIComponent(layer)}&STYLES=${encodeURIComponent(effectiveStyle)}&CRS=EPSG:3857` +
      `&BBOX=${encodeURIComponent(normBbox)}&WIDTH=${safeSize}&HEIGHT=${safeSize}` +
      `&FORMAT=image/png&TRANSPARENT=true&TIME=${encodeURIComponent(cleanTime)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(upstreamUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'MeteoScope/2.0 (wms-tile-cache)' },
      });
      if (!res.ok) {
        if (res.status >= 500) {
          geometCircuitOpenUntilMs = Date.now() + 180_000;
        }
        throw new Error(`Upstream WMS HTTP ${res.status}`);
      }
      const contentType = res.headers.get('content-type') || 'image/png';
      if (!contentType.includes('image/')) {
        throw new Error('Réponse WMS non-image (échéance indisponible)');
      }
      const arrBuf = await res.arrayBuffer();
      const rawBuffer = Buffer.from(arrBuf);
      const buffer =
        layer === 'GDPS_15km_TotalCloudCover' && contentType.includes('png')
          ? enhanceRealCloudTilePng(rawBuffer, [
              bboxParts[0],
              bboxParts[1],
              bboxParts[2],
              bboxParts[3],
            ])
          : rawBuffer;

      // Evict oldest entry when LRU capacity reached
      if (tileCache.size >= MAX_CACHED_TILES) {
        const oldestKey = tileCache.keys().next().value;
        if (oldestKey) tileCache.delete(oldestKey);
      }
      tileCache.set(key, {
        expiresAt: Date.now() + TILE_TTL_MS,
        contentType,
        buffer,
      });
      return { contentType, buffer };
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    tileInFlight.delete(key);
  });

  tileInFlight.set(key, task);
  return task;
}
