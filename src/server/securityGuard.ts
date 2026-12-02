/**
 * Pure server-side security, rate-limiting, AI budget, and input-validation helpers.
 * Designed for public internet exposure with zero external dependencies and bounded memory.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  maxTrackedKeys?: number;
}

/**
 * Bounded LRU sliding-window rate limiter keyed by client IP (or IP+bucket).
 * Evicts the least recently seen keys if unique clients exceed maxTrackedKeys,
 * preventing memory exhaustion during distributed request floods.
 */
export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxTrackedKeys: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: RateLimiterOptions) {
    this.windowMs = Math.max(1000, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.maxTrackedKeys = Math.max(100, options.maxTrackedKeys ?? 5000);
  }

  check(key: string, nowMs: number = Date.now()): RateLimitResult {
    const normalizedKey = (key || 'unknown').slice(0, 128);
    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(normalizedKey);
    const active = existing ? existing.filter((ts) => ts > cutoff) : [];

    // LRU refresh
    if (this.buckets.has(normalizedKey)) {
      this.buckets.delete(normalizedKey);
    }

    if (active.length >= this.maxRequests) {
      this.buckets.set(normalizedKey, active);
      const oldestActive = active[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestActive + this.windowMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    active.push(nowMs);
    this.buckets.set(normalizedKey, active);
    this.evictIfNeeded(cutoff);

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSec: 0,
    };
  }

  size(): number {
    return this.buckets.size;
  }

  private evictIfNeeded(cutoff: number): void {
    if (this.buckets.size <= this.maxTrackedKeys) return;
    // First remove expired entries from the oldest side
    for (const [k, timestamps] of this.buckets) {
      if (this.buckets.size <= this.maxTrackedKeys) break;
      const latest = timestamps[timestamps.length - 1] ?? 0;
      if (latest <= cutoff) {
        this.buckets.delete(k);
      }
    }
    // If still over cap, evict oldest entries (LRU)
    while (this.buckets.size > this.maxTrackedKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}

export interface DailyBudgetResult {
  allowed: boolean;
  reason?: 'daily_cap' | 'concurrency_cap';
  remainingDaily: number;
  retryAfterSec: number;
}

/**
 * Enforces a hard global daily cap on AI requests (UTC day reset) and a concurrency cap
 * so public traffic can never cause runaway Gemini API billing.
 */
export class DailyBudgetTracker {
  private readonly maxDailyRequests: number;
  private readonly maxConcurrent: number;
  private currentUtcDay = '';
  private countToday = 0;
  private inFlight = 0;

  constructor(maxDailyRequests: number = 250, maxConcurrent: number = 4) {
    this.maxDailyRequests = Math.max(1, Math.floor(maxDailyRequests));
    this.maxConcurrent = Math.max(1, Math.floor(maxConcurrent));
  }

  private syncDay(nowMs: number): void {
    const dayKey = new Date(nowMs).toISOString().slice(0, 10);
    if (dayKey !== this.currentUtcDay) {
      this.currentUtcDay = dayKey;
      this.countToday = 0;
    }
  }

  tryAcquire(nowMs: number = Date.now()): DailyBudgetResult {
    this.syncDay(nowMs);
    if (this.countToday >= this.maxDailyRequests) {
      const nextUtcMidnight = Date.UTC(
        new Date(nowMs).getUTCFullYear(),
        new Date(nowMs).getUTCMonth(),
        new Date(nowMs).getUTCDate() + 1,
        0,
        0,
        0,
      );
      const retryAfterSec = Math.max(60, Math.ceil((nextUtcMidnight - nowMs) / 1000));
      return {
        allowed: false,
        reason: 'daily_cap',
        remainingDaily: 0,
        retryAfterSec,
      };
    }
    if (this.inFlight >= this.maxConcurrent) {
      return {
        allowed: false,
        reason: 'concurrency_cap',
        remainingDaily: Math.max(0, this.maxDailyRequests - this.countToday),
        retryAfterSec: 5,
      };
    }
    this.countToday += 1;
    this.inFlight += 1;
    return {
      allowed: true,
      remainingDaily: Math.max(0, this.maxDailyRequests - this.countToday),
      retryAfterSec: 0,
    };
  }

  release(): void {
    if (this.inFlight > 0) this.inFlight -= 1;
  }

  getSnapshot(nowMs: number = Date.now()): { usedToday: number; maxDaily: number; inFlight: number } {
    this.syncDay(nowMs);
    return {
      usedToday: this.countToday,
      maxDaily: this.maxDailyRequests,
      inFlight: this.inFlight,
    };
  }
}

export interface CachedAiReply<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded LRU TTL cache for single-turn AI responses (e.g., suggested quick-prompts
 * or repeated city questions), serving repeat requests at $0 Gemini API cost.
 */
export class AiResponseCache<T> {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly store = new Map<string, CachedAiReply<T>>();

  constructor(ttlMs: number = 10 * 60 * 1000, maxEntries: number = 200) {
    this.ttlMs = Math.max(1000, ttlMs);
    this.maxEntries = Math.max(10, maxEntries);
  }

  static buildKey(message: string, contextFingerprint: string): string {
    const normalizedMsg = message
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);
    const normalizedCtx = contextFingerprint.toLowerCase().trim().slice(0, 120);
    return `${normalizedCtx}||${normalizedMsg}`;
  }

  get(key: string, nowMs: number = Date.now()): T | null {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= nowMs) {
      this.store.delete(key);
      return null;
    }
    // LRU touch
    this.store.delete(key);
    this.store.set(key, hit);
    return hit.value;
  }

  set(key: string, value: T, nowMs: number = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, { value, expiresAt: nowMs + this.ttlMs });
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  size(): number {
    return this.store.size;
  }
}

export interface SanitizedHistoryEntry {
  role: 'user' | 'assistant';
  content: string;
}

export interface SanitizedAiPayload {
  message: string;
  history: SanitizedHistoryEntry[];
  weatherContext: string;
  contextFingerprint: string;
}

export type SanitizeAiResult =
  | { ok: true; data: SanitizedAiPayload }
  | { ok: false; error: string };

const MAX_MESSAGE_CHARS = 800;
const MAX_HISTORY_TURNS = 4;
const MAX_HISTORY_ENTRY_CHARS = 600;
const MAX_WEATHER_CONTEXT_CHARS = 4500;

function stripControlChars(input: string, allowNewlines: boolean): string {
  // Remove NUL and non-printable ASCII control characters while preserving UTF-8 accents/symbols
  const pattern = allowNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
    : /[\u0000-\u001F\u007F]/g;
  return input.replace(pattern, '');
}

/**
 * Validates and clamps incoming `/api/ai/chat` request bodies to prevent
 * token-exhaustion attacks and oversized payloads.
 */
export function sanitizeAiChatPayload(body: unknown): SanitizeAiResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const raw = body as Record<string, unknown>;
  if (typeof raw.message !== 'string') {
    return { ok: false, error: 'Le message doit être une chaîne de caractères.' };
  }

  const cleanedMessage = stripControlChars(raw.message, true).trim();
  if (!cleanedMessage) {
    return { ok: false, error: 'Le message ne peut pas être vide.' };
  }
  if (cleanedMessage.length > MAX_MESSAGE_CHARS) {
    return {
      ok: false,
      error: `Le message est trop long (maximum ${MAX_MESSAGE_CHARS} caractères).`,
    };
  }

  const history: SanitizedHistoryEntry[] = [];
  if (Array.isArray(raw.history)) {
    const recent = raw.history.slice(-MAX_HISTORY_TURNS);
    for (const item of recent) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const role = entry.role === 'assistant' ? 'assistant' : entry.role === 'user' ? 'user' : null;
      if (!role || typeof entry.content !== 'string') continue;
      const content = stripControlChars(entry.content, true).trim().slice(0, MAX_HISTORY_ENTRY_CHARS);
      if (content) {
        history.push({ role, content });
      }
    }
  }

  let weatherContext = '';
  if (typeof raw.weatherContext === 'string') {
    weatherContext = stripControlChars(raw.weatherContext, true).trim().slice(0, MAX_WEATHER_CONTEXT_CHARS);
  }

  // Extract a stable location+hour fingerprint from weatherContext for cache keying
  const firstLine = weatherContext.split('\n')[0]?.trim().slice(0, 100) || 'no-context';

  return {
    ok: true,
    data: {
      message: cleanedMessage,
      history,
      weatherContext,
      contextFingerprint: firstLine,
    },
  };
}

/**
 * Verifies that state-changing / AI API requests come from the same origin
 * when browser Origin or Referer headers are present.
 * Blocks cross-site automated abuse from third-party websites while allowing
 * normal same-origin browser usage, reverse proxies, and local development.
 */
export function isAllowedSameOriginRequest(
  headers: Record<string, string | string[] | undefined>,
): boolean {
  const firstHeader = (name: string): string => {
    const val = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(val)) return val[0] ?? '';
    return typeof val === 'string' ? val : '';
  };

  const origin = firstHeader('origin').trim();
  const referer = firstHeader('referer').trim();

  // No browser origin metadata (e.g. same-origin non-CORS or internal health check)
  if (!origin && !referer) return true;

  const rawHost = (firstHeader('x-forwarded-host') || firstHeader('host')).split(',')[0]?.trim().toLowerCase();
  if (!rawHost) return false;

  const extractHost = (urlStr: string): string | null => {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.host.toLowerCase();
    } catch {
      return null;
    }
  };

  if (origin) {
    const originHost = extractHost(origin);
    if (!originHost) return false;
    return originHost === rawHost;
  }

  if (referer) {
    const refererHost = extractHost(referer);
    if (!refererHost) return false;
    return refererHost === rawHost;
  }

  return true;
}

/**
 * Sanitizes free-text query strings (city names, search queries) with strict max length.
 */
export function sanitizeQueryString(raw: unknown, maxLen: number = 100): string {
  if (typeof raw !== 'string') return '';
  return stripControlChars(raw, false).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Validates climate region identifiers against an explicit alphanumeric slug allowlist.
 */
export function isValidRegionId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-z0-9_-]{2,48}$/.test(raw);
}

/**
 * Validates strict UTC ISO-8601 timestamps accepted by upstream WMS/GeoMet services.
 */
export function isValidIsoUtcTimestamp(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/.test(raw);
}

/**
 * Prevents leaking internal stack traces, upstream hostnames, or SDK errors to public users.
 */
export function sanitizePublicError(err: unknown, fallbackMessage: string, isProd: boolean): string {
  if (isProd) return fallbackMessage;
  if (err instanceof Error && err.message) {
    // Even in dev, keep concise and strip potential API keys
    const cleaned = err.message
      .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]')
      .replace(/key=[0-9A-Za-z_-]+/gi, 'key=[REDACTED]')
      .slice(0, 220);
    return cleaned || fallbackMessage;
  }
  return fallbackMessage;
}

/**
 * Bounded LRU write helper for server-side in-memory Maps.
 */
export function setBoundedCache<K, V>(
  cache: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}
