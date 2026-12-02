import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SlidingWindowRateLimiter,
  DailyBudgetTracker,
  AiResponseCache,
  sanitizeAiChatPayload,
  isAllowedSameOriginRequest,
  sanitizeQueryString,
  isValidRegionId,
  isValidIsoUtcTimestamp,
  sanitizePublicError,
  setBoundedCache,
} from './securityGuard.ts';

describe('SlidingWindowRateLimiter', () => {
  it('allows requests up to limit and blocks excess with retryAfterSec', () => {
    const limiter = new SlidingWindowRateLimiter({ windowMs: 10_000, maxRequests: 3 });
    const t0 = 1_000_000;
    assert.equal(limiter.check('1.2.3.4', t0).allowed, true);
    assert.equal(limiter.check('1.2.3.4', t0 + 1000).allowed, true);
    assert.equal(limiter.check('1.2.3.4', t0 + 2000).allowed, true);

    const blocked = limiter.check('1.2.3.4', t0 + 3000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal(blocked.retryAfterSec, 7);

    // After window passes oldest entry, request is allowed again
    const allowedAgain = limiter.check('1.2.3.4', t0 + 10_001);
    assert.equal(allowedAgain.allowed, true);
  });

  it('bounds memory when flooded by many unique IP addresses', () => {
    const limiter = new SlidingWindowRateLimiter({
      windowMs: 60_000,
      maxRequests: 5,
      maxTrackedKeys: 120,
    });
    for (let i = 0; i < 300; i += 1) {
      limiter.check(`10.0.${Math.floor(i / 255)}.${i % 255}`, 1000 + i);
    }
    assert.ok(limiter.size() <= 120);
  });
});

describe('DailyBudgetTracker', () => {
  it('enforces concurrency cap and daily UTC cap, then resets on next UTC day', () => {
    const tracker = new DailyBudgetTracker(3, 2);
    const day1 = Date.UTC(2026, 4, 10, 12, 0, 0);

    const r1 = tracker.tryAcquire(day1);
    assert.equal(r1.allowed, true);
    assert.equal(r1.remainingDaily, 2);

    const r2 = tracker.tryAcquire(day1);
    assert.equal(r2.allowed, true);

    // 3rd concurrent request blocked by concurrency cap
    const r3 = tracker.tryAcquire(day1);
    assert.equal(r3.allowed, false);
    assert.equal(r3.reason, 'concurrency_cap');

    tracker.release();
    const r4 = tracker.tryAcquire(day1);
    assert.equal(r4.allowed, true);
    assert.equal(r4.remainingDaily, 0);
    tracker.release();
    tracker.release();

    // 4th total request blocked by daily cap
    const r5 = tracker.tryAcquire(day1);
    assert.equal(r5.allowed, false);
    assert.equal(r5.reason, 'daily_cap');
    assert.ok(r5.retryAfterSec >= 60);

    // Next UTC day resets budget
    const day2 = Date.UTC(2026, 4, 11, 0, 0, 1);
    const r6 = tracker.tryAcquire(day2);
    assert.equal(r6.allowed, true);
    assert.equal(r6.remainingDaily, 2);
    tracker.release();
  });
});

describe('AiResponseCache', () => {
  it('normalizes accents/whitespace, expires after TTL, and respects LRU cap', () => {
    const cache = new AiResponseCache<string>(5000, 10);
    const k1 = AiResponseCache.buildKey('  Météo   à   Montréal ? ', 'Montréal, Canada');
    const k2 = AiResponseCache.buildKey('meteo a montreal ?', 'montréal, canada');
    assert.equal(k1, k2);

    cache.set(k1, 'Ensoleillé 22°C', 1000);
    assert.equal(cache.get(k2, 3000), 'Ensoleillé 22°C');
    assert.equal(cache.get(k2, 6500), null);

    for (let i = 0; i < 20; i += 1) {
      cache.set(`key-${i}`, `val-${i}`, 10_000 + i);
    }
    assert.equal(cache.size(), 10);
    assert.equal(cache.get('key-0', 11_000), null);
    assert.equal(cache.get('key-19', 11_000), 'val-19');
  });
});

describe('sanitizeAiChatPayload', () => {
  it('rejects missing, empty, or oversized messages', () => {
    assert.equal(sanitizeAiChatPayload(null).ok, false);
    assert.equal(sanitizeAiChatPayload({ message: '   ' }).ok, false);
    assert.equal(sanitizeAiChatPayload({ message: 'a'.repeat(801) }).ok, false);
  });

  it('clamps history turns, context length, and strips control characters', () => {
    const result = sanitizeAiChatPayload({
      message: 'Quel temps fait-il ?\u0000',
      history: [
        { role: 'user', content: 'old 1' },
        { role: 'assistant', content: 'old 2' },
        { role: 'user', content: 'old 3' },
        { role: 'assistant', content: 'old 4' },
        { role: 'user', content: 'recent 5' },
        { role: 'assistant', content: 'x'.repeat(900) },
      ],
      weatherContext: 'Lieu: Paris\n' + 'D'.repeat(6000),
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.message, 'Quel temps fait-il ?');
      assert.equal(result.data.history.length, 4);
      assert.equal(result.data.history[3].content.length, 600);
      assert.equal(result.data.weatherContext.length, 4500);
      assert.equal(result.data.contextFingerprint, 'Lieu: Paris');
    }
  });
});

describe('isAllowedSameOriginRequest', () => {
  it('allows matching Origin or Referer and blocks cross-site requests', () => {
    assert.equal(
      isAllowedSameOriginRequest({
        origin: 'https://meteoscope.example.com',
        host: 'meteoscope.example.com',
      }),
      true,
    );
    assert.equal(
      isAllowedSameOriginRequest({
        origin: 'https://evil-site.example.net',
        host: 'meteoscope.example.com',
      }),
      false,
    );
    assert.equal(
      isAllowedSameOriginRequest({
        origin: 'https://meteoscope.example.com',
        'x-forwarded-host': 'meteoscope.example.com',
        host: '127.0.0.1:3000',
      }),
      true,
    );
    assert.equal(
      isAllowedSameOriginRequest({
        referer: 'https://evil.example.org/phish',
        host: 'meteoscope.example.com',
      }),
      false,
    );
  });
});

describe('input and error helpers', () => {
  it('validates query strings, region ids, ISO UTC timestamps, and redacts prod errors', () => {
    assert.equal(sanitizeQueryString('  Montréal\u0007   QC  ', 20), 'Montréal QC');
    assert.equal(isValidRegionId('north-atlantic_01'), true);
    assert.equal(isValidRegionId('../etc/passwd'), false);
    assert.equal(isValidIsoUtcTimestamp('2026-05-10T14:30:00Z'), true);
    assert.equal(isValidIsoUtcTimestamp('2026-05-10T14:30Z'), true);
    assert.equal(isValidIsoUtcTimestamp('2026-05-10&BBOX=0,0,1,1'), false);

    const err = new Error('Upstream failed with key=AIzaSySecretKey123456789012345');
    assert.equal(sanitizePublicError(err, 'Erreur générique', true), 'Erreur générique');
    const devErr = sanitizePublicError(err, 'Erreur générique', false);
    assert.ok(!devErr.includes('AIzaSySecretKey'));

    const map = new Map<string, number>();
    for (let i = 0; i < 6; i += 1) setBoundedCache(map, `k${i}`, i, 3);
    assert.deepEqual([...map.keys()], ['k3', 'k4', 'k5']);
  });
});
