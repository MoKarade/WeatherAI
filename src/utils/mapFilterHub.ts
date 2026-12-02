import type { GlobalEventCategory } from '../types/weather';
import type { SpaceCategoryFilters, SpaceCategoryKey } from './space3dGeometry';

export type EventCategoryFilters = Record<GlobalEventCategory, boolean>;

export interface EventCategoryMetaItem {
  id: GlobalEventCategory;
  label: string;
  color: string;
}

export const ALL_EVENT_CATEGORIES: EventCategoryMetaItem[] = [
  { id: 'earthquake', label: 'Séismes', color: '#f97316' },
  { id: 'tsunami', label: 'Tsunamis', color: '#06b6d4' },
  { id: 'cyclone', label: 'Cyclones', color: '#a855f7' },
  { id: 'volcano', label: 'Volcans', color: '#ef4444' },
  { id: 'tornado', label: 'Tornades', color: '#ec4899' },
  { id: 'storm', label: 'Tempêtes & Orages', color: '#eab308' },
  { id: 'flood', label: 'Inondations', color: '#3b82f6' },
  { id: 'wildfire', label: 'Feux de forêt', color: '#f43f5e' },
  { id: 'heatwave', label: 'Canicules', color: '#fb923c' },
  { id: 'coldwave', label: 'Vagues de froid', color: '#38bdf8' },
  { id: 'drought', label: 'Sécheresses', color: '#d97706' },
  { id: 'ice', label: 'Glace & Banquise', color: '#67e8f9' },
  { id: 'dust', label: 'Tempêtes de poussière', color: '#ca8a04' },
];

export function createEventCategoryFilters(initialValue = true): EventCategoryFilters {
  const out = {} as EventCategoryFilters;
  for (const item of ALL_EVENT_CATEGORIES) {
    out[item.id] = initialValue;
  }
  return out;
}

export interface OceanItemFilters {
  currents: boolean;
  tides: boolean;
  rogueWaves: boolean;
}

export type OceanItemKey = keyof OceanItemFilters;

/**
 * Smart 1-click item toggle inside a master-controlled category:
 * - If master is OFF: turns master ON with ONLY the clicked item enabled (instant 1-click isolation!).
 * - If master is ON: toggles the clicked item; if no items remain active, cleanly turns master OFF.
 */
export function toggleCategorizedItem<T extends Record<string, boolean>>(
  masterEnabled: boolean,
  items: T,
  targetKey: keyof T
): { masterEnabled: boolean; items: T } {
  const keys = Object.keys(items) as Array<keyof T>;
  if (!masterEnabled) {
    const next = {} as T;
    for (const k of keys) {
      next[k] = (k === targetKey) as T[keyof T];
    }
    return { masterEnabled: true, items: next };
  }

  const next = { ...items, [targetKey]: !items[targetKey] } as T;
  const anyActive = keys.some((k) => next[k]);
  if (!anyActive) {
    // Restore all sub-items to true in standby so next master switch click turns the full category ON
    const standby = {} as T;
    for (const k of keys) {
      standby[k] = true as T[keyof T];
    }
    return { masterEnabled: false, items: standby };
  }
  return { masterEnabled: true, items: next };
}

/**
 * Smart category master toggle:
 * - Turning ON ensures at least all items are active if all were previously false.
 * - Turning OFF disables the category cleanly.
 */
export function toggleCategoryMaster<T extends Record<string, boolean>>(
  masterEnabled: boolean,
  items: T
): { masterEnabled: boolean; items: T } {
  const keys = Object.keys(items) as Array<keyof T>;
  if (!masterEnabled) {
    const anyActive = keys.some((k) => items[k]);
    if (anyActive) {
      return { masterEnabled: true, items };
    }
    const allOn = {} as T;
    for (const k of keys) {
      allOn[k] = true as T[keyof T];
    }
    return { masterEnabled: true, items: allOn };
  }
  return { masterEnabled: false, items };
}

export function countTotalActiveFilters(params: {
  activeCoreCount: number;
  hasExtraOverlay: boolean;
  showAtmosphericDepth: boolean;
  showStations: boolean;
  showOceanLayer: boolean;
  oceanItems: OceanItemFilters;
  showEvents: boolean;
  eventCategories: EventCategoryFilters;
  showSpaceOnGlobe: boolean;
  spaceCategories: SpaceCategoryFilters;
}): number {
  let total = params.activeCoreCount;
  if (params.hasExtraOverlay) total += 1;
  if (params.showAtmosphericDepth) total += 1;
  if (params.showStations) total += 1;
  if (params.showOceanLayer) {
    if (params.oceanItems.currents) total += 1;
    if (params.oceanItems.tides) total += 1;
    if (params.oceanItems.rogueWaves) total += 1;
  }
  if (params.showEvents) {
    for (const cat of ALL_EVENT_CATEGORIES) {
      if (params.eventCategories[cat.id]) total += 1;
    }
  }
  if (params.showSpaceOnGlobe) {
    for (const key of Object.keys(params.spaceCategories) as SpaceCategoryKey[]) {
      if (params.spaceCategories[key]) total += 1;
    }
  }
  return total;
}
