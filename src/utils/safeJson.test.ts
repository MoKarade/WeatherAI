import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SafeJsonError,
  fetchJsonSafe,
  looksLikeHtmlPayload,
  safeParseJson,
  safeReadErrorMessage,
} from './safeJson';

test('looksLikeHtmlPayload detects HTML/XML error pages cleanly without false positives on JSON', () => {
  assert.equal(looksLikeHtmlPayload('<!doctype html><html><body>502</body></html>'), true);
  assert.equal(looksLikeHtmlPayload('   <!DOCTYPE html><html></html>'), true);
  assert.equal(looksLikeHtmlPayload('<html><body>Not Found</body></html>'), true);
  assert.equal(looksLikeHtmlPayload('<?xml version="1.0"?><error/>'), true);
  assert.equal(looksLikeHtmlPayload('{"status":"ok"}'), false);
  assert.equal(looksLikeHtmlPayload('[1,2,3]'), false);
});

test('safeParseJson parses valid JSON and throws friendly SafeJsonError on HTML doctype', async () => {
  const okRes = new Response(JSON.stringify({ ok: true, count: 42 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsed = await safeParseJson<{ ok: boolean; count: number }>(okRes);
  assert.deepEqual(parsed, { ok: true, count: 42 });

  const htmlRes = new Response('<!doctype html><html><body>Index</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => safeParseJson(htmlRes),
    (err: unknown) =>
      err instanceof SafeJsonError &&
      err.isHtmlFallback === true &&
      !err.message.includes('Unexpected token')
  );
});

test('safeReadErrorMessage extracts JSON error or returns clean French fallback on HTML 502', async () => {
  const jsonErr = new Response(JSON.stringify({ error: 'Ville introuvable.' }), { status: 404 });
  assert.equal(await safeReadErrorMessage(jsonErr), 'Ville introuvable.');

  const html502 = new Response('<!doctype html><html>502 Bad Gateway</html>', { status: 502 });
  const msg = await safeReadErrorMessage(html502, 'Erreur par défaut');
  assert.ok(!msg.includes('<!doctype'), 'Must never expose raw HTML');
  assert.ok(msg.length > 10);
});

test('fetchJsonSafe automatically retries once when server briefly returns HTML before JSON', async () => {
  const origFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('<!doctype html><html>Loading</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    return new Response(JSON.stringify({ value: 'ok' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const data = await fetchJsonSafe<{ value: string }>('/api/test', { retries: 1 });
    assert.deepEqual(data, { value: 'ok' });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});
