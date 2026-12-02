import type { ActiveTab } from '../types/weather';

export const MOBILE_BREAKPOINT_PX = 768;
export const COMPACT_MOBILE_BREAKPOINT_PX = 640;
export const MOBILE_STICKY_MAX_RATIO = 0.15;
export const MOBILE_TOP_BAR_HEIGHT_PX = 44;
export const MOBILE_BOTTOM_NAV_HEIGHT_PX = 52;

export const MOBILE_PRIMARY_TABS: ReadonlyArray<ActiveTab> = [
  'overview',
  'map',
  'analysis',
  'planet',
];

export const MOBILE_OVERFLOW_TABS: ReadonlyArray<ActiveTab> = [];

export type MobileNavSlot = ActiveTab;

export function isMobileViewportWidth(widthPx: number): boolean {
  if (!Number.isFinite(widthPx) || widthPx <= 0) return false;
  return widthPx < MOBILE_BREAKPOINT_PX;
}

export function isCompactPhoneWidth(widthPx: number): boolean {
  if (!Number.isFinite(widthPx) || widthPx <= 0) return false;
  return widthPx < COMPACT_MOBILE_BREAKPOINT_PX;
}

export function computeMobileStickyRatio(
  viewportHeightPx: number,
  topBarHeightPx: number = MOBILE_TOP_BAR_HEIGHT_PX,
  bottomNavHeightPx: number = MOBILE_BOTTOM_NAV_HEIGHT_PX
): number {
  if (!Number.isFinite(viewportHeightPx) || viewportHeightPx <= 0) return 0;
  const stickyTotal = Math.max(0, topBarHeightPx) + Math.max(0, bottomNavHeightPx);
  return stickyTotal / viewportHeightPx;
}

export function isWithinMobileStickyBudget(
  viewportHeightPx: number,
  topBarHeightPx: number = MOBILE_TOP_BAR_HEIGHT_PX,
  bottomNavHeightPx: number = MOBILE_BOTTOM_NAV_HEIGHT_PX
): boolean {
  return (
    computeMobileStickyRatio(viewportHeightPx, topBarHeightPx, bottomNavHeightPx) <=
    MOBILE_STICKY_MAX_RATIO
  );
}

/**
 * Heavy secondary drawers/panels (such as the 3D map layer drawer or 42-variable chart picker)
 * open by default on desktop (>= 768px) where horizontal space is abundant, and start collapsed
 * on smartphones (< 768px) so the primary visual canvas or chart is unobstructed above the fold.
 */
export function getInitialMobilePanelState(viewportWidthPx: number): boolean {
  return !isMobileViewportWidth(viewportWidthPx);
}

export function isOverflowMobileTab(tab: ActiveTab): boolean {
  return (MOBILE_OVERFLOW_TABS as ReadonlyArray<string>).includes(tab);
}

export function resolveMobileNavSlot(activeTab: ActiveTab): MobileNavSlot {
  return activeTab;
}
