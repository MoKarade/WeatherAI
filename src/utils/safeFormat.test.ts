import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdaptiveWxTileBudget,
  safeFixed,
  safeFormatDateFr,
  sanitizeCssHexColor,
  sanitizeExternalHttpUrl,
  sanitizeGeoLocation,
  sanitizeSavedLocations,
} from './safeFormat';

test('safeFixed handles numbers, null, undefined, NaN, and Infinity safely', () => {
  assert.equal(safeFixed(12.345, 1), '12.3');
  assert.equal(safeFixed(0, 2), '0.00');
  assert.equal(safeFixed(null, 1), '—');
  assert.equal(safeFixed(undefined, 1, '0.0'), '0.0');
  assert.equal(safeFixed(Number.NaN, 1), '—');
  assert.equal(safeFixed(Number.POSITIVE_INFINITY, 1), '—');
});

test('safeFormatDateFr formats valid dates and never throws on invalid timestamps', () => {
  const formatted = safeFormatDateFr(
    '2026-07-14T14:30:00Z',
    { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' },
    'N/A'
  );
  assert.match(formatted, /14[h:]30/);

  const spaceUtc = safeFormatDateFr(
    '2026-07-14 09:15:00',
    { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' },
    'N/A'
  );
  assert.match(spaceUtc, /09[h:]15/);

  assert.equal(safeFormatDateFr('not-a-valid-date', { hour: '2-digit' }, '—'), '—');
  assert.equal(safeFormatDateFr('', { hour: '2-digit' }, '—'), '—');
  assert.equal(safeFormatDateFr(null, { hour: '2-digit' }, '—'), '—');
  assert.equal(safeFormatDateFr(Number.NaN, { hour: '2-digit' }, '—'), '—');
});

test('sanitizeGeoLocation accepts valid coordinates and rejects corrupted records', () => {
  const valid = sanitizeGeoLocation({
    name: '  Lyon  ',
    country: 'France',
    latitude: '45.764',
    longitude: 4.8357,
    elevation: 175,
  });
  assert.deepEqual(valid, {
    name: 'Lyon',
    country: 'France',
    admin1: undefined,
    latitude: 45.764,
    longitude: 4.8357,
    elevation: 175,
    isCurrentPosition: false,
  });

  assert.equal(sanitizeGeoLocation(null), null);
  assert.equal(sanitizeGeoLocation({ name: '', latitude: 48.8, longitude: 2.3 }), null);
  assert.equal(sanitizeGeoLocation({ name: 'BadLat', latitude: 'abc', longitude: 2.3 }), null);
  assert.equal(sanitizeGeoLocation({ name: 'OutOfBounds', latitude: 125, longitude: 2.3 }), null);
});

test('sanitizeSavedLocations filters corrupted entries and deduplicates near-identical cities', () => {
  const rawJson = JSON.stringify([
    null,
    { name: 'Paris', country: 'France', latitude: 48.8566, longitude: 2.3522 },
    { name: 'Paris Bis', country: 'France', latitude: 48.857, longitude: 2.353 },
    { name: 'Corrupted', latitude: null, longitude: 'NaN' },
    { name: 'Montréal', country: 'Canada', latitude: '45.5017', longitude: '-73.5673' },
  ]);

  const cleaned = sanitizeSavedLocations(rawJson);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].name, 'Paris');
  assert.equal(cleaned[1].name, 'Montréal');
  assert.equal(sanitizeSavedLocations('{invalid-json').length, 0);
});

test('computeAdaptiveWxTileBudget enforces compact mobile memory limits and non-blocking idle lookahead', () => {
  const mobilePaused = computeAdaptiveWxTileBudget(390, false);
  assert.equal(mobilePaused.tileSize, 128);
  assert.equal(mobilePaused.maxBufferEntries, 96);
  assert.equal(mobilePaused.lookaheadSteps, 0);

  const mobilePlaying = computeAdaptiveWxTileBudget(390, true);
  assert.equal(mobilePlaying.tileSize, 96);
  assert.equal(mobilePlaying.lookaheadSteps, 2);

  const desktopPaused = computeAdaptiveWxTileBudget(1440, false);
  assert.equal(desktopPaused.tileSize, 192);
  assert.equal(desktopPaused.maxBufferEntries, 180);
  assert.equal(desktopPaused.lookaheadSteps, 1);
});

test('sanitizeExternalHttpUrl allows only http/https and rejects javascript/data URIs', () => {
  assert.equal(sanitizeExternalHttpUrl('https://eonet.gsfc.nasa.gov/event/1'), 'https://eonet.gsfc.nasa.gov/event/1');
  assert.equal(sanitizeExternalHttpUrl('http://example.com/feed'), 'http://example.com/feed');
  assert.equal(sanitizeExternalHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalHttpUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeExternalHttpUrl(''), null);
  assert.equal(sanitizeExternalHttpUrl(null), null);
});

test('sanitizeCssHexColor validates hex codes and falls back safely on injected CSS', () => {
  assert.equal(sanitizeCssHexColor('#38bdf8'), '#38bdf8');
  assert.equal(sanitizeCssHexColor('#fff'), '#fff');
  assert.equal(sanitizeCssHexColor('#38bdf8cc'), '#38bdf8cc');
  assert.equal(sanitizeCssHexColor('red; background:url(javascript:alert(1))', '#0ea5e9'), '#0ea5e9');
  assert.equal(sanitizeCssHexColor(null, '#0ea5e9'), '#0ea5e9');
});

