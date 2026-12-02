import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOBILE_BOTTOM_NAV_HEIGHT_PX,
  MOBILE_OVERFLOW_TABS,
  MOBILE_PRIMARY_TABS,
  MOBILE_STICKY_MAX_RATIO,
  MOBILE_TOP_BAR_HEIGHT_PX,
  computeMobileStickyRatio,
  getInitialMobilePanelState,
  isCompactPhoneWidth,
  isMobileViewportWidth,
  isOverflowMobileTab,
  isWithinMobileStickyBudget,
  resolveMobileNavSlot,
} from './mobileViewport';

test('aggregate mobile sticky chrome stays under 15% across common smartphone viewports', () => {
  const phoneHeights = [667, 740, 800, 844, 896, 915, 932];
  for (const height of phoneHeights) {
    const ratio = computeMobileStickyRatio(
      height,
      MOBILE_TOP_BAR_HEIGHT_PX,
      MOBILE_BOTTOM_NAV_HEIGHT_PX
    );
    assert.ok(
      ratio <= MOBILE_STICKY_MAX_RATIO,
      `Expected sticky ratio <= 0.15 for height ${height}px, got ${ratio.toFixed(4)}`
    );
    assert.equal(isWithinMobileStickyBudget(height), true);
  }
});

test('sticky budget flags oversized chrome accurately', () => {
  assert.equal(isWithinMobileStickyBudget(667, 64, 68), false);
});

test('viewport width helpers distinguish phones, tablets, and desktops', () => {
  assert.equal(isCompactPhoneWidth(360), true);
  assert.equal(isCompactPhoneWidth(390), true);
  assert.equal(isCompactPhoneWidth(640), false);

  assert.equal(isMobileViewportWidth(390), true);
  assert.equal(isMobileViewportWidth(767), true);
  assert.equal(isMobileViewportWidth(768), false);
  assert.equal(isMobileViewportWidth(1440), false);
});

test('secondary panels start collapsed on phones and expanded on desktop', () => {
  assert.equal(getInitialMobilePanelState(360), false);
  assert.equal(getInitialMobilePanelState(390), false);
  assert.equal(getInitialMobilePanelState(430), false);
  assert.equal(getInitialMobilePanelState(768), true);
  assert.equal(getInitialMobilePanelState(1440), true);
});

test('unified 4-tab mobile navigation exposes all primary tabs directly with zero overflow', () => {
  assert.deepEqual(MOBILE_PRIMARY_TABS, ['overview', 'map', 'analysis', 'planet']);
  assert.equal(MOBILE_OVERFLOW_TABS.length, 0);

  assert.equal(resolveMobileNavSlot('overview'), 'overview');
  assert.equal(resolveMobileNavSlot('map'), 'map');
  assert.equal(resolveMobileNavSlot('analysis'), 'analysis');
  assert.equal(resolveMobileNavSlot('planet'), 'planet');

  assert.equal(isOverflowMobileTab('overview'), false);
  assert.equal(isOverflowMobileTab('map'), false);
  assert.equal(isOverflowMobileTab('analysis'), false);
  assert.equal(isOverflowMobileTab('planet'), false);
});
