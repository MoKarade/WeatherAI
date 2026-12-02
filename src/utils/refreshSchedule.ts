/**
 * Centralized auto-refresh cadences and visibility-aware freshness checks.
 * Ensures live meteorological, seismic, space, and radar feeds stay automatically
 * up to date while never wasting background requests on hidden tabs.
 */

export const LOCAL_WEATHER_REFRESH_MS = 5 * 60 * 1000; // 5 min
export const GLOBAL_ANALYSIS_REFRESH_MS = 5 * 60 * 1000; // 5 min
export const SPACE_WEATHER_REFRESH_MS = 5 * 60 * 1000; // 5 min
export const RADAR_TIMELINE_REFRESH_MS = 5 * 60 * 1000; // 5 min
export const GLOBAL_GRID_REFRESH_MS = 25 * 60 * 1000; // 25 min

/**
 * Returns true if the document is visible, no request is already running,
 * and enough time has elapsed since the previous successful fetch.
 */
export function shouldTriggerStaleRefresh(
  lastFetchedAtMs: number,
  nowMs: number,
  intervalMs: number,
  isVisible: boolean,
  isBusy: boolean = false,
): boolean {
  if (!isVisible || isBusy) return false;
  if (!Number.isFinite(lastFetchedAtMs) || lastFetchedAtMs <= 0) return false;
  return nowMs - lastFetchedAtMs >= intervalMs;
}
