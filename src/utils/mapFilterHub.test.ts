import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_EVENT_CATEGORIES,
  countTotalActiveFilters,
  createEventCategoryFilters,
  toggleCategorizedItem,
  toggleCategoryMaster,
} from './mapFilterHub';
import { DEFAULT_SPACE_CATEGORY_FILTERS } from './space3dGeometry';

test('ALL_EVENT_CATEGORIES covers all 13 global disaster & hazard event types', () => {
  assert.equal(ALL_EVENT_CATEGORIES.length, 13);
  const ids = new Set(ALL_EVENT_CATEGORIES.map((c) => c.id));
  for (const expected of [
    'earthquake',
    'tsunami',
    'cyclone',
    'volcano',
    'tornado',
    'storm',
    'flood',
    'wildfire',
    'heatwave',
    'coldwave',
    'drought',
    'ice',
    'dust',
  ] as const) {
    assert.ok(ids.has(expected), `Missing event category: ${expected}`);
  }
});

test('toggleCategorizedItem isolates clicked item in 1 click when category master is OFF', () => {
  const initial = createEventCategoryFilters(true);
  const res = toggleCategorizedItem(false, initial, 'tsunami');
  assert.equal(res.masterEnabled, true);
  assert.equal(res.items.tsunami, true);
  assert.equal(res.items.earthquake, false);
  assert.equal(res.items.volcano, false);
});

test('toggleCategorizedItem turns category master OFF and restores standby items when last active item is disabled', () => {
  const onlyTsunami = createEventCategoryFilters(false);
  onlyTsunami.tsunami = true;
  const res = toggleCategorizedItem(true, onlyTsunami, 'tsunami');
  assert.equal(res.masterEnabled, false);
  assert.equal(res.items.tsunami, true);
  assert.equal(res.items.earthquake, true);
});

test('toggleCategoryMaster cleanly enables and disables entire categories', () => {
  const allOff = createEventCategoryFilters(false);
  const on = toggleCategoryMaster(false, allOff);
  assert.equal(on.masterEnabled, true);
  assert.equal(on.items.earthquake, true);
  assert.equal(on.items.tsunami, true);

  const off = toggleCategoryMaster(true, on.items);
  assert.equal(off.masterEnabled, false);
});

test('countTotalActiveFilters accurately counts across all 5 categories', () => {
  const zero = countTotalActiveFilters({
    activeCoreCount: 0,
    hasExtraOverlay: false,
    showAtmosphericDepth: false,
    showStations: false,
    showOceanLayer: false,
    oceanItems: { currents: true, tides: true, rogueWaves: true },
    showEvents: false,
    eventCategories: createEventCategoryFilters(true),
    showSpaceOnGlobe: false,
    spaceCategories: { ...DEFAULT_SPACE_CATEGORY_FILTERS },
  });
  assert.equal(zero, 0);

  const eventsOnlyTsunami = createEventCategoryFilters(false);
  eventsOnlyTsunami.tsunami = true;
  const spaceOnlyAsteroids = { ...DEFAULT_SPACE_CATEGORY_FILTERS };
  for (const key of Object.keys(spaceOnlyAsteroids) as Array<keyof typeof spaceOnlyAsteroids>) {
    spaceOnlyAsteroids[key] = key === 'asteroids';
  }

  const active = countTotalActiveFilters({
    activeCoreCount: 2,
    hasExtraOverlay: true,
    showAtmosphericDepth: true,
    showStations: false,
    showOceanLayer: true,
    oceanItems: { currents: true, tides: false, rogueWaves: true },
    showEvents: true,
    eventCategories: eventsOnlyTsunami,
    showSpaceOnGlobe: true,
    spaceCategories: spaceOnlyAsteroids,
  });
  // 2 core + 1 extra + 1 depth + 2 ocean + 1 event + 1 space = 8
  assert.equal(active, 8);
});
