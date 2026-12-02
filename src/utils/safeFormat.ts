import type { GeoLocation } from '../types/weather.ts';

export interface AdaptiveWxTileBudget {
  tileSize: number;
  maxBufferEntries: number;
  lookaheadSteps: number;
  maxVisibleTiles: number;
}

/**
 * Computes safe CPU/VRAM weather tile budgets according to device viewport width
 * and animation state so mobile GPUs never run out of memory and the main UI
 * thread never freezes when opening or scrubbing the 3D Globe.
 */
export function computeAdaptiveWxTileBudget(
  viewportWidth: number,
  isPlaying: boolean
): AdaptiveWxTileBudget {
  const isCompactMobile = Number.isFinite(viewportWidth) && viewportWidth < 768;
  if (isCompactMobile) {
    return {
      tileSize: isPlaying ? 96 : 128,
      maxBufferEntries: 96,
      lookaheadSteps: isPlaying ? 2 : 0,
      maxVisibleTiles: 6,
    };
  }
  return {
    tileSize: isPlaying ? 128 : 192,
    maxBufferEntries: 180,
    lookaheadSteps: isPlaying ? 3 : 1,
    maxVisibleTiles: 8,
  };
}

/**
 * Formats a nullable/optional number safely without ever throwing TypeError on
 * null, undefined, or NaN.
 */
export function safeFixed(
  value: number | null | undefined,
  digits = 1,
  fallback = '—'
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return value.toFixed(digits);
}

/**
 * Formats any date input in French (`fr-FR`) without ever throwing
 * `RangeError: Invalid time value` on malformed external feed timestamps.
 */
export function safeFormatDateFr(
  raw: string | number | Date | null | undefined,
  options: Intl.DateTimeFormatOptions,
  fallback = '—'
): string {
  if (raw === null || raw === undefined || raw === '') return fallback;

  let dt: Date;
  if (raw instanceof Date) {
    dt = raw;
  } else if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return fallback;
    dt = new Date(raw);
  } else {
    const trimmed = String(raw).trim();
    if (!trimmed) return fallback;
    dt = new Date(trimmed);
    if (Number.isNaN(dt.getTime()) && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)) {
      dt = new Date(`${trimmed.replace(/\s+/, 'T')}Z`);
    }
  }

  if (Number.isNaN(dt.getTime())) {
    return fallback;
  }

  try {
    return new Intl.DateTimeFormat('fr-FR', options).format(dt);
  } catch {
    return fallback;
  }
}

/**
 * Validates and normalizes a potentially corrupted GeoLocation object (from
 * legacy localStorage entries or partial API payloads).
 */
export function sanitizeGeoLocation(raw: unknown): GeoLocation | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!rawName) return null;

  const lat = typeof obj.latitude === 'number' ? obj.latitude : Number(obj.latitude);
  const lon = typeof obj.longitude === 'number' ? obj.longitude : Number(obj.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  const country = typeof obj.country === 'string' ? obj.country.trim() : '';
  const admin1 =
    typeof obj.admin1 === 'string' && obj.admin1.trim().length > 0
      ? obj.admin1.trim()
      : undefined;
  const rawElev = obj.elevation;
  const elevation =
    typeof rawElev === 'number' && Number.isFinite(rawElev) ? rawElev : undefined;

  return {
    name: rawName,
    country,
    admin1,
    latitude: lat,
    longitude: lon,
    elevation,
    isCurrentPosition: Boolean(obj.isCurrentPosition),
  };
}

/**
 * Sanitizes and deduplicates an array of saved locations from localStorage.
 */
export function sanitizeSavedLocations(raw: unknown): GeoLocation[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const valid: GeoLocation[] = [];
  for (const item of parsed) {
    const clean = sanitizeGeoLocation(item);
    if (!clean) continue;
    const duplicate = valid.some(
      (existing) =>
        Math.abs(existing.latitude - clean.latitude) < 0.03 &&
        Math.abs(existing.longitude - clean.longitude) < 0.03
    );
    if (!duplicate) {
      valid.push(clean);
    }
  }
  return valid;
}

/**
 * Validates that an external link from an upstream feed uses strictly http: or https:
 * so compromised feeds cannot inject javascript: or data: URIs into href attributes.
 */
export function sanitizeExternalHttpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates a hex color string before injecting into inline CSS styles.
 */
export function sanitizeCssHexColor(raw: unknown, fallback = '#38bdf8'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed) ? trimmed : fallback;
}

