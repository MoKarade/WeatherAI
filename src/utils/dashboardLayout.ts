export type DashboardBlockId =
  | 'summaryWidget'
  | 'hourlyStrip'
  | 'practicalApps'
  | 'forecastAndBrief'
  | 'quickExplore';

export interface DashboardLayoutConfig {
  summaryWidget: boolean;
  hourlyStrip: boolean;
  practicalApps: boolean;
  forecastAndBrief: boolean;
  quickExplore: boolean;
}

export interface DashboardBlockMeta {
  id: DashboardBlockId;
  label: string;
  description: string;
}

export const DASHBOARD_LAYOUT_STORAGE_KEY = 'meteoscope_dashboard_layout_v1';

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutConfig = {
  summaryWidget: true,
  hourlyStrip: true,
  practicalApps: true,
  forecastAndBrief: true,
  quickExplore: true,
};

export const DASHBOARD_BLOCKS_META: DashboardBlockMeta[] = [
  {
    id: 'summaryWidget',
    label: 'Widget Synthèse (Météo · Air · UV)',
    description: 'Résumé compact des conditions actuelles, qualité de l’air (EAQI) et indice UV.',
  },
  {
    id: 'hourlyStrip',
    label: 'Évolution 24 h / 15 min',
    description: 'Courbe thermique et créneaux détaillés au clic.',
  },
  {
    id: 'practicalApps',
    label: 'Analyse & applications pratiques',
    description: 'Créneaux optimaux, risques pluie, aération et jardinage sur 24–48 h.',
  },
  {
    id: 'forecastAndBrief',
    label: 'Prévisions 7–16 jours & En bref',
    description: 'Tendances quotidiennes et accès rapide aux mesures clés.',
  },
  {
    id: 'quickExplore',
    label: 'Accès rapide & modules experts',
    description: 'Raccourcis vers le globe 3D, graphiques, historique et 10 modules scientifiques.',
  },
];

export function sanitizeDashboardLayout(raw: unknown): DashboardLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DASHBOARD_LAYOUT };
  }
  const obj = raw as Record<string, unknown>;
  return {
    summaryWidget:
      typeof obj.summaryWidget === 'boolean'
        ? obj.summaryWidget
        : DEFAULT_DASHBOARD_LAYOUT.summaryWidget,
    hourlyStrip:
      typeof obj.hourlyStrip === 'boolean'
        ? obj.hourlyStrip
        : DEFAULT_DASHBOARD_LAYOUT.hourlyStrip,
    practicalApps:
      typeof obj.practicalApps === 'boolean'
        ? obj.practicalApps
        : DEFAULT_DASHBOARD_LAYOUT.practicalApps,
    forecastAndBrief:
      typeof obj.forecastAndBrief === 'boolean'
        ? obj.forecastAndBrief
        : DEFAULT_DASHBOARD_LAYOUT.forecastAndBrief,
    quickExplore:
      typeof obj.quickExplore === 'boolean'
        ? obj.quickExplore
        : DEFAULT_DASHBOARD_LAYOUT.quickExplore,
  };
}

export function loadDashboardLayout(): DashboardLayoutConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_DASHBOARD_LAYOUT };
    const raw = localStorage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DASHBOARD_LAYOUT };
    return sanitizeDashboardLayout(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DASHBOARD_LAYOUT };
  }
}

export function saveDashboardLayout(config: DashboardLayoutConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function toggleDashboardBlock(
  current: DashboardLayoutConfig,
  id: DashboardBlockId
): DashboardLayoutConfig {
  return {
    ...current,
    [id]: !current[id],
  };
}

export function countVisibleDashboardBlocks(config: DashboardLayoutConfig): number {
  return Object.values(config).filter(Boolean).length;
}
