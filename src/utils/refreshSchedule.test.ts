import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_WEATHER_REFRESH_MS,
  GLOBAL_ANALYSIS_REFRESH_MS,
  SPACE_WEATHER_REFRESH_MS,
  RADAR_TIMELINE_REFRESH_MS,
  GLOBAL_GRID_REFRESH_MS,
  shouldTriggerStaleRefresh,
} from './refreshSchedule.ts';

describe('refreshSchedule', () => {
  it('defines sensible positive refresh intervals for every live feed', () => {
    assert.equal(LOCAL_WEATHER_REFRESH_MS, 5 * 60 * 1000);
    assert.equal(GLOBAL_ANALYSIS_REFRESH_MS, 5 * 60 * 1000);
    assert.equal(SPACE_WEATHER_REFRESH_MS, 5 * 60 * 1000);
    assert.equal(RADAR_TIMELINE_REFRESH_MS, 5 * 60 * 1000);
    assert.equal(GLOBAL_GRID_REFRESH_MS, 25 * 60 * 1000);
  });

  it('triggers refresh only when visible, idle, initialized, and stale', () => {
    const t0 = 1_700_000_000_000;
    assert.equal(shouldTriggerStaleRefresh(0, t0, 300_000, true, false), false);
    assert.equal(shouldTriggerStaleRefresh(t0, t0 + 299_999, 300_000, true, false), false);
    assert.equal(shouldTriggerStaleRefresh(t0, t0 + 300_000, 300_000, false, false), false);
    assert.equal(shouldTriggerStaleRefresh(t0, t0 + 300_000, 300_000, true, true), false);
    assert.equal(shouldTriggerStaleRefresh(t0, t0 + 300_000, 300_000, true, false), true);
  });
});
