import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudRain,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Link2,
  Mountain,
  Navigation,
  Orbit,
  Play,
  Satellite,
  Sun,
  Thermometer,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { GlobalEventCategory, GlobalWeatherEvent, OceanLiveResponse } from '../types/weather';
import {
  SPACE_CATEGORY_META,
  type SpaceCategoryFilters,
  type SpaceCategoryKey,
  type SpaceEventFilterItem,
} from '../utils/space3dGeometry';
import {
  ALL_EVENT_CATEGORIES,
  type EventCategoryFilters,
  type OceanItemFilters,
  type OceanItemKey,
} from '../utils/mapFilterHub';

export type UnifiedCoreOverlayKey = 'temperature' | 'clouds' | 'precipitation' | 'wind' | 'uv';
export type UnifiedExtraOverlayKey =
  | 'pressure'
  | 'cape'
  | 'aqi'
  | 'nasa_truecolor'
  | 'nasa_sst'
  | 'nasa_imerg'
  | 'radar'
  | 'satellite';
export type UnifiedBaseMapStyle = 'earth' | 'topo' | 'plan' | 'dark';

export interface UnifiedCoreOverlayMeta {
  id: UnifiedCoreOverlayKey;
  label: string;
  shortLabel: string;
  activeCardClass: string;
  checkboxClass: string;
  iconActiveClass: string;
  sliderAccent: string;
}

export interface UnifiedExtraOverlayOption {
  id: UnifiedExtraOverlayKey;
  label: string;
  group: 'geomet' | 'grid' | 'nasa' | 'live';
}

export interface UnifiedQuickLandmark {
  label: string;
  lat: number;
  lon: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

interface ScaleTick {
  label: string;
  color: string;
}

interface UnifiedMapFilterPanelProps {
  totalActiveFiltersCount: number;
  isEarthPure: boolean;
  onClose: () => void;
  onShowEverything: () => void;
  onClearAll: () => void;

  // Base map & scene tools
  baseStyle: UnifiedBaseMapStyle;
  baseStyleLabels: Record<UnifiedBaseMapStyle, { label: string }>;
  onSelectBaseStyle: (style: UnifiedBaseMapStyle) => void;
  terrain3D: boolean;
  onToggleTerrain3D: () => void;
  liveSpaceAnim: boolean;
  onToggleLiveAnim: () => void;
  guidedTourActive: boolean;
  onToggleGuidedTour: () => void;
  onFlyToOrbit: () => void;
  autoTimeSync: boolean;
  onToggleAutoTimeSync: () => void;
  hasZoneAnalysis: boolean;
  onToggleZoneAnalysis: () => void;
  quickViews: UnifiedQuickLandmark[];
  onFlyToLandmark: (lm: UnifiedQuickLandmark) => void;

  // 1. Météo & Atmosphère
  coreOverlayMeta: UnifiedCoreOverlayMeta[];
  activeCoreOverlays: Record<UnifiedCoreOverlayKey, boolean>;
  overlayOpacities: Record<UnifiedCoreOverlayKey, number>;
  dynamicScales: Record<UnifiedCoreOverlayKey, { ticks: ScaleTick[] }>;
  onToggleWeatherMaster: () => void;
  onToggleCoreOverlay: (key: UnifiedCoreOverlayKey) => void;
  onChangeOverlayOpacity: (key: UnifiedCoreOverlayKey, opacity: number) => void;
  showPrecipVectors: boolean;
  precipVectorCount: number;
  onTogglePrecipVectors: () => void;
  showAtmosphericDepth: boolean;
  atmosphericDepthOpacity: number;
  localAirDensityKgM3: number;
  onToggleAtmosphericDepth: () => void;
  onChangeAtmosphericDepthOpacity: (val: number) => void;
  showStations: boolean;
  onToggleStations: () => void;

  // 2. Satellite, Radar & Avancé
  extraOptions: UnifiedExtraOverlayOption[];
  extraOverlay: UnifiedExtraOverlayKey | null;
  extraOpacity: number;
  onToggleExtraMaster: () => void;
  onSelectExtraOverlay: (key: UnifiedExtraOverlayKey) => void;
  onChangeExtraOpacity: (val: number) => void;

  // 3. Marin & Océan
  showOceanLayer: boolean;
  oceanItems: OceanItemFilters;
  oceanLive: OceanLiveResponse | null;
  onToggleOceanMaster: () => void;
  onToggleOceanItem: (key: OceanItemKey) => void;

  // 4. Événements & Catastrophes
  showEvents: boolean;
  eventCategories: EventCategoryFilters;
  allGlobalEvents: GlobalWeatherEvent[];
  onToggleEventsMaster: () => void;
  onToggleEventCategory: (cat: GlobalEventCategory) => void;

  // 5. Spatial & Orbite
  showSpaceOnGlobe: boolean;
  spaceCategories: SpaceCategoryFilters;
  spaceEventCatalog: SpaceEventFilterItem[];
  disabledSpaceEventIds: Set<string>;
  enabledSpaceEventCount: number;
  activeBolideId: string | null;
  onHoverBolideId: (id: string | null) => void;
  onToggleSpaceMaster: () => void;
  onToggleSpaceCategory: (cat: SpaceCategoryKey) => void;
  onToggleSpaceEvent: (ev: SpaceEventFilterItem) => void;
  onSetAllSpaceEvents: (enableAll: boolean) => void;
  onFocusSpaceEvent: (ev: SpaceEventFilterItem) => void;
}

type FilterSectionId = 'weather' | 'ocean' | 'events' | 'space' | 'satellite';

function CoreIcon({ id, className }: { id: UnifiedCoreOverlayKey; className?: string }) {
  switch (id) {
    case 'temperature':
      return <Thermometer className={className} aria-hidden="true" />;
    case 'clouds':
      return <Cloud className={className} aria-hidden="true" />;
    case 'precipitation':
      return <CloudRain className={className} aria-hidden="true" />;
    case 'wind':
      return <Wind className={className} aria-hidden="true" />;
    case 'uv':
      return <Sun className={className} aria-hidden="true" />;
  }
}

function CategorySwitch({
  checked,
  label,
  testId,
  accentClass,
  onClick,
}: {
  checked: boolean;
  label: string;
  testId: string;
  accentClass: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? accentClass : 'bg-slate-700'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export const UnifiedMapFilterPanel: React.FC<UnifiedMapFilterPanelProps> = ({
  totalActiveFiltersCount,
  isEarthPure,
  onClose,
  onShowEverything,
  onClearAll,
  baseStyle,
  baseStyleLabels,
  onSelectBaseStyle,
  terrain3D,
  onToggleTerrain3D,
  liveSpaceAnim,
  onToggleLiveAnim,
  guidedTourActive,
  onToggleGuidedTour,
  onFlyToOrbit,
  autoTimeSync,
  onToggleAutoTimeSync,
  hasZoneAnalysis,
  onToggleZoneAnalysis,
  quickViews,
  onFlyToLandmark,
  coreOverlayMeta,
  activeCoreOverlays,
  overlayOpacities,
  dynamicScales,
  onToggleWeatherMaster,
  onToggleCoreOverlay,
  onChangeOverlayOpacity,
  showPrecipVectors,
  precipVectorCount,
  onTogglePrecipVectors,
  showAtmosphericDepth,
  atmosphericDepthOpacity,
  localAirDensityKgM3,
  onToggleAtmosphericDepth,
  onChangeAtmosphericDepthOpacity,
  showStations,
  onToggleStations,
  extraOptions,
  extraOverlay,
  extraOpacity,
  onToggleExtraMaster,
  onSelectExtraOverlay,
  onChangeExtraOpacity,
  showOceanLayer,
  oceanItems,
  oceanLive,
  onToggleOceanMaster,
  onToggleOceanItem,
  showEvents,
  eventCategories,
  allGlobalEvents,
  onToggleEventsMaster,
  onToggleEventCategory,
  showSpaceOnGlobe,
  spaceCategories,
  spaceEventCatalog,
  disabledSpaceEventIds,
  enabledSpaceEventCount,
  activeBolideId,
  onHoverBolideId,
  onToggleSpaceMaster,
  onToggleSpaceCategory,
  onToggleSpaceEvent,
  onSetAllSpaceEvents,
  onFocusSpaceEvent,
}) => {
  const [openSections, setOpenSections] = useState<Record<FilterSectionId, boolean>>({
    weather: true,
    ocean: true,
    events: true,
    space: true,
    satellite: false,
  });
  const [spaceListExpanded, setSpaceListExpanded] = useState<boolean>(false);

  const toggleSection = (id: FilterSectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Counts per category
  const activeWeatherCount =
    coreOverlayMeta.filter((m) => activeCoreOverlays[m.id]).length +
    (showAtmosphericDepth ? 1 : 0) +
    (showStations ? 1 : 0);
  const weatherMasterOn = activeWeatherCount > 0;

  const activeOceanCount = showOceanLayer
    ? (oceanItems.currents ? 1 : 0) + (oceanItems.tides ? 1 : 0) + (oceanItems.rogueWaves ? 1 : 0)
    : 0;

  const eventCountsByCat: Partial<Record<GlobalEventCategory, number>> = {};
  for (const ev of allGlobalEvents) {
    eventCountsByCat[ev.category] = (eventCountsByCat[ev.category] ?? 0) + 1;
  }
  const activeEventCatCount = showEvents
    ? ALL_EVENT_CATEGORIES.filter((c) => eventCategories[c.id]).length
    : 0;

  const activeSpaceCatCount = showSpaceOnGlobe
    ? SPACE_CATEGORY_META.filter((c) => spaceCategories[c.id]).length
    : 0;

  const satelliteMasterOn = extraOverlay !== null;

  return (
    <div
      data-testid="map-layer-panel"
      className="fixed inset-x-3 bottom-[62px] z-30 max-h-[70dvh] sm:static sm:inset-auto sm:mt-2 sm:w-[336px] sm:max-h-[min(520px,calc(100dvh-250px))] overflow-y-auto rounded-2xl sm:rounded-xl bg-[#050b18]/96 backdrop-blur-md border border-white/16 shadow-2xl p-3 sm:p-2.5 text-white space-y-2 animate-sheet-up sm:animate-none"
    >
      {/* Unified Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
            Filtres
          </span>
          <span className="text-[10px] font-mono tabular-nums text-sky-300">
            {totalActiveFiltersCount} actif{totalActiveFiltersCount > 1 ? 's' : ''}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onShowEverything}
            data-testid="show-everything-globe-btn"
            className="text-[10px] font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
          >
            Tout
          </button>
          {totalActiveFiltersCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              data-testid="clear-all-filters-btn"
              className="text-[10px] font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Aucun
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le panneau des filtres"
            className="w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 1. MÉTÉO & ATMOSPHÈRE */}
      <section
        data-testid="filter-category-weather"
        className={`rounded-lg border transition-colors ${
          weatherMasterOn
            ? 'bg-sky-500/8 border-sky-400/40'
            : 'bg-white/[0.025] border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => toggleSection('weather')}
            aria-expanded={openSections.weather}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <Cloud
              className={`w-3.5 h-3.5 shrink-0 ${weatherMasterOn ? 'text-sky-300' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-white truncate">Météo & Atmosphère</span>
            {activeWeatherCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-sky-300">
                {activeWeatherCount}
              </span>
            )}
            {openSections.weather ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            )}
          </button>
          <CategorySwitch
            checked={weatherMasterOn}
            label="Activer ou masquer la catégorie Météo et Atmosphère"
            testId="filter-master-weather"
            accentClass="bg-sky-500"
            onClick={onToggleWeatherMaster}
          />
        </div>

        {openSections.weather && (
          <div className="px-2 pb-2 pt-1.5 border-t border-white/10 space-y-1.5">
            {coreOverlayMeta.map((layer) => {
              const isActive = activeCoreOverlays[layer.id];
              const scale = dynamicScales[layer.id];
              const op = overlayOpacities[layer.id];
              return (
                <div
                  key={layer.id}
                  className={`rounded-md border transition-colors p-1.5 ${
                    isActive
                      ? layer.activeCardClass
                      : 'bg-white/[0.025] border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid={`filter-weather-${layer.id}`}
                      onClick={() => onToggleCoreOverlay(layer.id)}
                      aria-pressed={isActive}
                      className="flex-1 flex items-center gap-1.5 text-left cursor-pointer min-w-0"
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border shrink-0 transition-colors ${
                          isActive ? layer.checkboxClass : 'border-white/30 bg-transparent'
                        }`}
                      >
                        {isActive && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                      </span>
                      <CoreIcon
                        id={layer.id}
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? layer.iconActiveClass : 'text-slate-400'
                        }`}
                      />
                      <span className="text-[11px] font-medium text-white truncate">
                        {layer.label}
                      </span>
                    </button>
                    {isActive && (
                      <span className="text-[10px] font-mono tabular-nums text-slate-300 shrink-0">
                        {Math.round(op * 100)}%
                      </span>
                    )}
                  </div>

                  {isActive && layer.id === 'precipitation' && (
                    <div className="mt-1.5 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        data-testid="panel-toggle-precip-vectors"
                        onClick={onTogglePrecipVectors}
                        aria-pressed={showPrecipVectors}
                        className="flex-1 flex items-center gap-1.5 text-left cursor-pointer py-0.5"
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border shrink-0 transition-colors ${
                            showPrecipVectors
                              ? 'border-sky-400 bg-sky-500/30 text-sky-200'
                              : 'border-white/25 bg-transparent text-transparent'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" aria-hidden="true" />
                        </span>
                        <Navigation className="w-3 h-3 text-sky-300 rotate-45 shrink-0" aria-hidden="true" />
                        <span className="text-[10.5px] font-medium text-sky-100 truncate">
                          Vecteurs trajectoire +30 min
                        </span>
                      </button>
                      {showPrecipVectors && (
                        <span className="text-[10px] font-mono tabular-nums text-sky-300 shrink-0">
                          {precipVectorCount}
                        </span>
                      )}
                    </div>
                  )}

                  {isActive && (
                    <div className="mt-1.5 pt-1.5 border-t border-white/10 space-y-1">
                      <input
                        type="range"
                        min={0.15}
                        max={0.95}
                        step={0.05}
                        value={op}
                        onChange={(e) => onChangeOverlayOpacity(layer.id, Number(e.target.value))}
                        aria-label={`Opacité du calque ${layer.label}`}
                        className={`w-full h-1.5 cursor-pointer ${layer.sliderAccent}`}
                      />
                      <div className="space-y-0.5" data-testid={`legend-${layer.id}`}>
                        <div
                          className="h-1.5 w-full rounded-full"
                          style={{
                            background: `linear-gradient(90deg, ${scale.ticks
                              .map((t) => t.color)
                              .join(', ')})`,
                          }}
                        />
                        <div className="flex items-center justify-between text-[9px] font-mono text-slate-300">
                          {scale.ticks.map((tick, idx) => (
                            <span key={`${tick.label}-${idx}`}>{tick.label}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Profondeur atmosphérique + Valeurs chiffrées */}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                data-testid="filter-weather-depth"
                onClick={onToggleAtmosphericDepth}
                aria-pressed={showAtmosphericDepth}
                className={`px-2 py-1.5 rounded-md border text-[10.5px] font-medium flex items-center gap-1.5 text-left transition-colors cursor-pointer ${
                  showAtmosphericDepth
                    ? 'bg-cyan-500/18 border-cyan-400/55 text-cyan-100'
                    : 'bg-white/[0.025] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Layers className="w-3 h-3 shrink-0 text-cyan-300" aria-hidden="true" />
                <span className="truncate">Profondeur 3D</span>
              </button>

              <button
                type="button"
                data-testid="filter-weather-stations"
                onClick={onToggleStations}
                aria-pressed={showStations}
                className={`px-2 py-1.5 rounded-md border text-[10.5px] font-medium flex items-center gap-1.5 text-left transition-colors cursor-pointer ${
                  showStations
                    ? 'bg-sky-500/18 border-sky-400/55 text-sky-100'
                    : 'bg-white/[0.025] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                {showStations ? (
                  <Eye className="w-3 h-3 shrink-0 text-sky-300" aria-hidden="true" />
                ) : (
                  <EyeOff className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
                )}
                <span className="truncate">Valeurs carte</span>
              </button>
            </div>

            {showAtmosphericDepth && (
              <div className="rounded-md bg-cyan-500/10 border border-cyan-400/35 p-1.5 space-y-1">
                <div className="flex items-center justify-between text-[10px] text-cyan-200">
                  <span>Opacité profondeur</span>
                  <span className="font-mono tabular-nums">
                    {Math.round(atmosphericDepthOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.95}
                  step={0.05}
                  value={atmosphericDepthOpacity}
                  onChange={(e) => onChangeAtmosphericDepthOpacity(Number(e.target.value))}
                  aria-label="Opacité du calque Profondeur atmosphérique"
                  className="w-full h-1.5 cursor-pointer accent-cyan-400"
                />
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-300">
                  <span>Dépression</span>
                  <span>{localAirDensityKgM3.toFixed(2)} kg/m³</span>
                  <span>Anticyclone</span>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. MARIN & OCÉAN */}
      <section
        data-testid="filter-category-ocean"
        className={`rounded-lg border transition-colors ${
          showOceanLayer
            ? 'bg-teal-500/10 border-teal-400/45'
            : 'bg-white/[0.025] border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => toggleSection('ocean')}
            aria-expanded={openSections.ocean}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <Waves
              className={`w-3.5 h-3.5 shrink-0 ${showOceanLayer ? 'text-teal-300' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-white truncate">Marin & Océan</span>
            {activeOceanCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-teal-300">
                {activeOceanCount}
              </span>
            )}
            {openSections.ocean ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            )}
          </button>
          <CategorySwitch
            checked={showOceanLayer}
            label="Activer ou masquer la catégorie Marin et Océan"
            testId="filter-master-ocean"
            accentClass="bg-teal-500"
            onClick={onToggleOceanMaster}
          />
        </div>

        {openSections.ocean && (
          <div className="px-2 pb-2 pt-1.5 border-t border-white/10 space-y-1.5">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  {
                    key: 'currents' as OceanItemKey,
                    label: 'Courants',
                    activeClass: 'bg-rose-500/20 border-rose-400/55 text-rose-100',
                    dot: '#fb7185',
                    testId: 'panel-toggle-ocean-currents',
                  },
                  {
                    key: 'tides' as OceanItemKey,
                    label: 'Marées',
                    activeClass: 'bg-emerald-500/20 border-emerald-400/55 text-emerald-100',
                    dot: '#34d399',
                    testId: 'panel-toggle-tide-stations',
                  },
                  {
                    key: 'rogueWaves' as OceanItemKey,
                    label: 'Scélérates',
                    activeClass: 'bg-amber-500/22 border-amber-400/55 text-amber-100',
                    dot: '#fbbf24',
                    testId: 'panel-toggle-rogue-waves',
                  },
                ] as const
              ).map((item) => {
                const active = showOceanLayer && oceanItems[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-testid={item.testId}
                    onClick={() => onToggleOceanItem(item.key)}
                    aria-pressed={active}
                    className={`px-1.5 py-1.5 rounded-md border text-[10.5px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      active
                        ? item.activeClass
                        : 'bg-white/[0.025] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: active ? item.dot : 'rgba(148,163,184,0.45)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {showOceanLayer && (
              <div className="space-y-0.5 pt-0.5">
                <div
                  className="h-1.5 w-full rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, #059670 0%, #10bd85 28%, #2ed694 52%, #faad29 76%, #fa4d47 100%)',
                  }}
                />
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-300">
                  <span>2°C froid</span>
                  <span>
                    {oceanLive && oceanLive.liveCount > 0
                      ? `${oceanLive.liveCount} bouées live`
                      : 'Courants mondiaux'}
                  </span>
                  <span>28°C chaud</span>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. ÉVÉNEMENTS & CATASTROPHES */}
      <section
        data-testid="filter-category-events"
        className={`rounded-lg border transition-colors ${
          showEvents
            ? 'bg-amber-500/10 border-amber-400/45'
            : 'bg-white/[0.025] border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => toggleSection('events')}
            aria-expanded={openSections.events}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <AlertTriangle
              className={`w-3.5 h-3.5 shrink-0 ${showEvents ? 'text-amber-300' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-white truncate">
              Événements & Catastrophes
            </span>
            {activeEventCatCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-amber-300">
                {activeEventCatCount}
              </span>
            )}
            {openSections.events ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            )}
          </button>
          <CategorySwitch
            checked={showEvents}
            label="Activer ou masquer la catégorie Événements et Catastrophes"
            testId="filter-master-events"
            accentClass="bg-amber-500"
            onClick={onToggleEventsMaster}
          />
        </div>

        {openSections.events && (
          <div className="px-2 pb-2 pt-1.5 border-t border-white/10">
            <div className="grid grid-cols-2 gap-1">
              {ALL_EVENT_CATEGORIES.map((cat) => {
                const active = showEvents && eventCategories[cat.id];
                const count = eventCountsByCat[cat.id] ?? 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`filter-event-${cat.id}`}
                    onClick={() => onToggleEventCategory(cat.id)}
                    aria-pressed={active}
                    className={`px-1.5 py-1 rounded-md border text-[10px] font-medium flex items-center justify-between gap-1 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/[0.09] border-white/25 text-white'
                        : 'bg-transparent border-white/8 text-slate-400 hover:border-white/20 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: active ? cat.color : 'rgba(148,163,184,0.38)',
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{cat.label}</span>
                    </span>
                    {count > 0 && (
                      <span className="text-[9px] font-mono tabular-nums text-slate-400 shrink-0">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 4. SPATIAL & ORBITE */}
      <section
        data-testid="filter-category-space"
        className={`rounded-lg border transition-colors ${
          showSpaceOnGlobe && activeSpaceCatCount > 0
            ? 'bg-emerald-500/10 border-emerald-400/45'
            : 'bg-white/[0.025] border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => toggleSection('space')}
            aria-expanded={openSections.space}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <Orbit
              className={`w-3.5 h-3.5 shrink-0 ${
                showSpaceOnGlobe && activeSpaceCatCount > 0 ? 'text-emerald-300' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-white truncate">Spatial & Orbite</span>
            {activeSpaceCatCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-emerald-300">
                {activeSpaceCatCount}
              </span>
            )}
            {openSections.space ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            )}
          </button>
          <CategorySwitch
            checked={showSpaceOnGlobe}
            label="Activer ou masquer la catégorie Spatial et Orbite"
            testId="space-master-switch"
            accentClass="bg-emerald-500"
            onClick={onToggleSpaceMaster}
          />
        </div>

        {openSections.space && (
          <div className="px-2 pb-2 pt-1.5 border-t border-white/10 space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {SPACE_CATEGORY_META.map((cat) => {
                const active = showSpaceOnGlobe && spaceCategories[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`space-cat-${cat.id}`}
                    onClick={() => onToggleSpaceCategory(cat.id)}
                    aria-pressed={active}
                    className={`px-1.5 py-1 rounded-md border text-[10px] font-medium flex items-center gap-1.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/[0.09] border-white/25 text-white'
                        : 'bg-transparent border-white/8 text-slate-400 hover:border-white/20 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: active ? cat.accentHex : 'rgba(148,163,184,0.38)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{cat.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {showSpaceOnGlobe && spaceEventCatalog.length > 0 && (
              <div className="pt-1 border-t border-white/10 space-y-1">
                <button
                  type="button"
                  data-testid="toggle-space-events-list-btn"
                  onClick={() => setSpaceListExpanded((v) => !v)}
                  aria-expanded={spaceListExpanded}
                  className="w-full flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-md text-[10px] font-semibold text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <span>
                    Objets spatiaux ({enabledSpaceEventCount}/{spaceEventCatalog.length})
                  </span>
                  {spaceListExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  )}
                </button>

                {spaceListExpanded && (
                  <div data-testid="space-events-checklist" className="space-y-1 pt-0.5">
                    <div className="flex items-center justify-between gap-1 px-1">
                      <button
                        type="button"
                        data-testid="space-events-enable-all"
                        onClick={() => onSetAllSpaceEvents(true)}
                        className="text-[9.5px] font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                      >
                        Tous afficher
                      </button>
                      <button
                        type="button"
                        data-testid="space-events-disable-all"
                        onClick={() => onSetAllSpaceEvents(false)}
                        className="text-[9.5px] font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        Tout masquer
                      </button>
                    </div>
                    <div className="max-h-44 overflow-y-auto pr-0.5 space-y-0.5">
                      {spaceEventCatalog.map((ev) => {
                        const isActive =
                          spaceCategories[ev.category] && !disabledSpaceEventIds.has(ev.id);
                        const isHoveredRow = ev.category === 'bolides' && activeBolideId === ev.id;
                        return (
                          <div
                            key={ev.id}
                            onMouseEnter={() => {
                              if (ev.category === 'bolides') onHoverBolideId(ev.id);
                            }}
                            onMouseLeave={() => {
                              if (ev.category === 'bolides') onHoverBolideId(null);
                            }}
                            className={`flex items-center gap-1 rounded-md px-1.5 py-1 border transition-colors ${
                              isHoveredRow
                                ? 'bg-amber-500/20 border-amber-400/60'
                                : isActive
                                  ? 'bg-white/[0.06] border-white/15'
                                  : 'bg-transparent border-white/5 opacity-60'
                            }`}
                          >
                            <button
                              type="button"
                              data-testid={`space-event-toggle-${ev.id}`}
                              onClick={() => onToggleSpaceEvent(ev)}
                              aria-pressed={isActive}
                              className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border shrink-0 ${
                                  isActive
                                    ? 'border-emerald-400 bg-emerald-500/30 text-emerald-200'
                                    : 'border-white/20 bg-transparent text-transparent'
                                }`}
                                aria-hidden="true"
                              >
                                <Check className="w-2.5 h-2.5" />
                              </span>
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: ev.accentHex }}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-[10px] font-semibold text-white truncate">
                                  {ev.label}
                                </span>
                                <span className="block text-[9px] font-mono text-slate-400 truncate">
                                  {ev.subtitle}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              data-testid={`space-event-focus-${ev.id}`}
                              onClick={() => onFocusSpaceEvent(ev)}
                              title={`Centrer sur ${ev.label}`}
                              aria-label={`Centrer sur ${ev.label}`}
                              className="p-1 rounded-md text-slate-400 hover:text-sky-300 hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. SATELLITE, RADAR & AVANCÉ */}
      <section
        data-testid="filter-category-satellite"
        className={`rounded-lg border transition-colors ${
          satelliteMasterOn
            ? 'bg-indigo-500/10 border-indigo-400/45'
            : 'bg-white/[0.025] border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => toggleSection('satellite')}
            aria-expanded={openSections.satellite}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <Satellite
              className={`w-3.5 h-3.5 shrink-0 ${
                satelliteMasterOn ? 'text-indigo-300' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-white truncate">
              Satellite, Radar & Avancé
            </span>
            {satelliteMasterOn && (
              <span className="text-[10px] font-mono tabular-nums text-indigo-300">1</span>
            )}
            {openSections.satellite ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" aria-hidden="true" />
            )}
          </button>
          <CategorySwitch
            checked={satelliteMasterOn}
            label="Activer ou masquer la catégorie Satellite et Radar"
            testId="filter-master-satellite"
            accentClass="bg-indigo-500"
            onClick={onToggleExtraMaster}
          />
        </div>

        {openSections.satellite && (
          <div className="px-2 pb-2 pt-1.5 border-t border-white/10 space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {extraOptions.map((opt) => {
                const active = extraOverlay === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`filter-extra-${opt.id}`}
                    onClick={() => onSelectExtraOverlay(opt.id)}
                    aria-pressed={active}
                    className={`px-2 py-1.5 rounded-md text-[10.5px] text-left truncate border transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-500/25 border-indigo-400 text-white font-medium'
                        : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {extraOverlay && (
              <div className="space-y-0.5 pt-0.5">
                <div className="flex items-center justify-between text-[10px] text-indigo-200">
                  <span>Opacité</span>
                  <span className="font-mono tabular-nums">{Math.round(extraOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.95}
                  step={0.05}
                  value={extraOpacity}
                  onChange={(e) => onChangeExtraOpacity(Number(e.target.value))}
                  aria-label="Opacité du calque complémentaire"
                  className="w-full h-1.5 accent-indigo-400 cursor-pointer"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Fond de carte & Options d'affichage */}
      <div className="pt-1.5 border-t border-white/10 space-y-1.5">
        <div className="grid grid-cols-4 gap-1 p-0.5 bg-white/[0.04] border border-white/10 rounded-lg">
          {(Object.keys(baseStyleLabels) as UnifiedBaseMapStyle[]).map((style) => (
            <button
              key={style}
              type="button"
              onClick={() => onSelectBaseStyle(style)}
              aria-pressed={baseStyle === style}
              className={`py-1 text-[10px] font-medium rounded-md transition-colors cursor-pointer ${
                baseStyle === style
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {baseStyleLabels[style].label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={onToggleTerrain3D}
            aria-pressed={terrain3D}
            title="Relief 3D"
            className={`py-1 px-1.5 rounded-md border text-[10px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${
              terrain3D
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/[0.03] border-white/10 text-slate-400'
            }`}
          >
            <Mountain className="w-3 h-3" aria-hidden="true" />
            <span>3D</span>
          </button>
          <button
            type="button"
            data-testid="toggle-live-animations-btn"
            onClick={onToggleLiveAnim}
            aria-pressed={liveSpaceAnim}
            title="Animations en direct"
            className={`py-1 px-1.5 rounded-md border text-[10px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${
              liveSpaceAnim
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-white/[0.03] border-white/10 text-slate-400'
            }`}
          >
            <Activity className="w-3 h-3" aria-hidden="true" />
            <span>Live</span>
          </button>
          <button
            type="button"
            data-testid="guided-space-tour-btn"
            onClick={onToggleGuidedTour}
            aria-pressed={guidedTourActive}
            title="Visite guidée 3D"
            className={`py-1 px-1.5 rounded-md border text-[10px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${
              guidedTourActive
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
            }`}
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            <span>Visite</span>
          </button>
          <button
            type="button"
            data-testid="fly-to-orbit-space-btn"
            onClick={onFlyToOrbit}
            title="Vue Orbite complète"
            className="py-1 px-1.5 rounded-md border bg-white/[0.03] border-white/10 text-slate-300 hover:border-sky-400/50 hover:text-sky-200 text-[10px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <Orbit className="w-3 h-3" aria-hidden="true" />
            <span>Orbite</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
          <button
            type="button"
            data-testid="auto-time-sync-toggle"
            onClick={onToggleAutoTimeSync}
            aria-pressed={autoTimeSync}
            className={`inline-flex items-center gap-1 text-[10px] font-medium cursor-pointer ${
              autoTimeSync ? 'text-emerald-300' : 'text-slate-400'
            }`}
          >
            <Link2 className="w-3 h-3" aria-hidden="true" />
            <span>Sync auto</span>
          </button>
          {hasZoneAnalysis && (
            <button
              type="button"
              data-testid="map-zone-analysis-toggle"
              onClick={onToggleZoneAnalysis}
              className="text-[10px] font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
            >
              Analyse zone
            </button>
          )}
        </div>

        {isEarthPure && (
          <div className="flex flex-wrap gap-1 pt-1 border-t border-white/10">
            {quickViews.map((lm) => (
              <button
                key={lm.label}
                type="button"
                onClick={() => onFlyToLandmark(lm)}
                className="px-2 py-0.5 text-[10px] rounded bg-white/8 hover:bg-white/16 text-slate-200 cursor-pointer"
              >
                {lm.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
