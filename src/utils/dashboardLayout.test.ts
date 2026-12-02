import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DASHBOARD_LAYOUT,
  countVisibleDashboardBlocks,
  sanitizeDashboardLayout,
  toggleDashboardBlock,
} from './dashboardLayout';

test('sanitizeDashboardLayout preserves booleans and falls back safely on invalid input', () => {
  assert.deepEqual(sanitizeDashboardLayout(null), DEFAULT_DASHBOARD_LAYOUT);
  assert.deepEqual(sanitizeDashboardLayout('corrupt'), DEFAULT_DASHBOARD_LAYOUT);

  const partial = sanitizeDashboardLayout({ summaryWidget: false, practicalApps: false });
  assert.equal(partial.summaryWidget, false);
  assert.equal(partial.practicalApps, false);
  assert.equal(partial.hourlyStrip, true);
  assert.equal(partial.forecastAndBrief, true);
});

test('toggleDashboardBlock toggles target block immutably and counts visible blocks', () => {
  const start = { ...DEFAULT_DASHBOARD_LAYOUT };
  assert.equal(countVisibleDashboardBlocks(start), 5);

  const hidden = toggleDashboardBlock(start, 'summaryWidget');
  assert.equal(hidden.summaryWidget, false);
  assert.equal(start.summaryWidget, true);
  assert.equal(countVisibleDashboardBlocks(hidden), 4);

  const restored = toggleDashboardBlock(hidden, 'summaryWidget');
  assert.equal(restored.summaryWidget, true);
  assert.equal(countVisibleDashboardBlocks(restored), 5);
});
