import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchJsonSafe } from '../utils/safeJson';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calendar,
  Compass,
  Droplets,
  Flame,
  Globe,
  History,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Snowflake,
  Sparkles,
  Sun,
  TrendingUp,
  Wind,
  X,
} from 'lucide-react';
import type {
  ClimateRecordEntry,
  GeoLocation,
  GlobalClimateHistory,
  LocationClimateHistory,
  UnitSystem,
} from '../types/weather';
import { formatPrecip, formatTemp, formatWind } from '../utils/weatherMath';
import {
  ALL_CLIMATE_TERRITORIES,
  CLIMATE_CONTINENTS,
  CLIMATE_COUNTRIES,
  type ClimateTerritory,
} from '../utils/climateRegions';

interface ClimateHistoryViewProps {
  location: GeoLocation | null;
  savedLocations?: GeoLocation[];
  localHistory: LocationClimateHistory | null;
  localLoading: boolean;
  localError: string | null;
  globalHistory: GlobalClimateHistory | null;
  globalLoading: boolean;
  globalError: string | null;
  unit: UnitSystem;
  darkMode: boolean;
  onRefreshLocal: () => void;
  onRefreshGlobal: () => void;
  onAddLocation?: (loc: GeoLocation) => void;
  onAskAi: (prompt: string) => void;
}

type HistoryScope = 'territory' | 'global';
type TerritoryBrowserTab = 'continents' | 'countries' | 'saved';

interface HistoryTarget {
  key: string;
  label: string;
  subtitle?: string;
  kind: 'active_location' | 'continent' | 'country' | 'custom_place';
  regionId?: string;
  location?: GeoLocation;
}
type AnnualMetricKey =
  | 'tempAnomaly'
  | 'temperatures'
  | 'precipitation'
  | 'wind'
  | 'snowfall'
  | 'solarEt0'
  | 'extremeDays';
type PeriodSpan = 'all' | '50y' | '30y' | '15y';
type DailyWindow = '30' | '90' | '365';
type RecordCategoryKey =
  | 'hottestDays'
  | 'coldestDays'
  | 'wettestDays'
  | 'windiestDays'
  | 'snowiestDays'
  | 'sunniestDays'
  | 'years';
type GlobalChartMode = 'anomaly' | 'co2' | 'decades';

function formatDateFr(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const dt = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatDeltaTemp(deltaC: number, unit: UnitSystem): string {
  const val = unit === 'imperial' ? deltaC * 1.8 : deltaC;
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)} °${unit === 'imperial' ? 'F' : 'C'}`;
}

export function ClimateHistoryView({
  location,
  savedLocations = [],
  localHistory,
  localLoading,
  localError,
  globalHistory,
  globalLoading,
  globalError,
  unit,
  darkMode,
  onRefreshLocal,
  onRefreshGlobal,
  onAddLocation,
  onAskAi,
}: ClimateHistoryViewProps) {
  const [scope, setScope] = useState<HistoryScope>(location ? 'territory' : 'global');
  const [browserTab, setBrowserTab] = useState<TerritoryBrowserTab>('continents');
  const [selectedTarget, setSelectedTarget] = useState<HistoryTarget | null>(() =>
    location
      ? {
          key: `loc:${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`,
          label: location.name,
          subtitle: [location.admin1, location.country].filter(Boolean).join(' · '),
          kind: 'active_location',
          location,
        }
      : null
  );

  // Cache explored continent/country/custom-place histories inside the view for instant switching
  const [customHistoryCache, setCustomHistoryCache] = useState<
    Record<string, LocationClimateHistory>
  >({});
  const [customLoading, setCustomLoading] = useState<boolean>(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [recentTargets, setRecentTargets] = useState<HistoryTarget[]>([]);

  // Universal live search inside Historique (matches Continents, Countries & any world city!)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<GeoLocation[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  const prevLocationKeyRef = useRef<string | null>(
    location ? `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}` : null
  );
  useEffect(() => {
    const nextKey = location
      ? `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`
      : null;
    if (nextKey && nextKey !== prevLocationKeyRef.current) {
      setSelectedTarget({
        key: `loc:${nextKey}`,
        label: location!.name,
        subtitle: [location!.admin1, location!.country].filter(Boolean).join(' · '),
        kind: 'active_location',
        location: location!,
      });
      setScope('territory');
    }
    prevLocationKeyRef.current = nextKey;
  }, [location]);

  // Live world search inside Historique
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await fetchJsonSafe<{ results?: GeoLocation[] }>(
          `/api/weather/search?q=${encodeURIComponent(q)}`,
          { retries: 0 }
        );
        setSearchResults((data.results ?? []).slice(0, 6));
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const matchingTerritories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 1) return [];
    return ALL_CLIMATE_TERRITORIES.filter(
      (t) => t.name.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q)
    ).slice(0, 5);
  }, [searchQuery]);

  const fetchTargetHistory = async (target: HistoryTarget, forceRefresh = false) => {
    if (target.kind === 'active_location') {
      if (forceRefresh) onRefreshLocal();
      return;
    }
    if (!forceRefresh && customHistoryCache[target.key]) {
      setCustomError(null);
      return;
    }
    setCustomLoading(true);
    setCustomError(null);
    try {
      let url = '';
      if (target.regionId) {
        url = `/api/weather/history/region?id=${encodeURIComponent(target.regionId)}`;
      } else if (target.location) {
        const params = new URLSearchParams({
          lat: String(target.location.latitude),
          lon: String(target.location.longitude),
          name: target.location.name,
          country: target.location.country || '',
        });
        url = `/api/weather/history/location?${params.toString()}`;
      }
      if (!url) return;
      const data = await fetchJsonSafe<LocationClimateHistory>(url, {
        fallbackError: "Impossible de charger l'historique climatique de ce territoire.",
      });
      setCustomHistoryCache((prev) => ({ ...prev, [target.key]: data }));
    } catch (err) {
      setCustomError(
        err instanceof Error
          ? err.message
          : "Impossible de charger l'historique climatique de ce territoire."
      );
    } finally {
      setCustomLoading(false);
    }
  };

  const selectHistoryTarget = (target: HistoryTarget) => {
    setSelectedTarget(target);
    setScope('territory');
    setSearchQuery('');
    setSearchResults([]);
    setAddedFeedback(null);
    setRecentTargets((prev) => {
      const filtered = prev.filter((item) => item.key !== target.key);
      return [target, ...filtered].slice(0, 6);
    });
    void fetchTargetHistory(target, false);
  };

  const handleSelectTerritory = (territory: ClimateTerritory) => {
    selectHistoryTarget({
      key: `region:${territory.id}`,
      label: territory.name,
      subtitle: territory.subtitle,
      kind: territory.kind,
      regionId: territory.id,
    });
  };

  const handleSelectPlace = (loc: GeoLocation) => {
    const isSameAsActive =
      location &&
      Math.abs(location.latitude - loc.latitude) < 0.03 &&
      Math.abs(location.longitude - loc.longitude) < 0.03;
    selectHistoryTarget({
      key: `loc:${loc.latitude.toFixed(3)},${loc.longitude.toFixed(3)}`,
      label: loc.name,
      subtitle: [loc.admin1, loc.country].filter(Boolean).join(' · '),
      kind: isSameAsActive ? 'active_location' : 'custom_place',
      location: loc,
    });
  };

  const [annualMetric, setAnnualMetric] = useState<AnnualMetricKey>('tempAnomaly');
  const [periodSpan, setPeriodSpan] = useState<PeriodSpan>('all');
  const [dailyWindow, setDailyWindow] = useState<DailyWindow>('90');
  const [recordTab, setRecordTab] = useState<RecordCategoryKey>('hottestDays');
  const [globalChartMode, setGlobalChartMode] = useState<GlobalChartMode>('anomaly');

  const effectiveScope: HistoryScope = scope === 'territory' && !selectedTarget ? 'global' : scope;

  // Resolve the currently active LocationClimateHistory (either user's active city OR selected continent/country/search place)
  const isUsingActiveLoc = selectedTarget?.kind === 'active_location';
  const displayedHistory: LocationClimateHistory | null = isUsingActiveLoc
    ? localHistory
    : selectedTarget
      ? customHistoryCache[selectedTarget.key] ?? null
      : null;
  const displayedLoading = isUsingActiveLoc ? localLoading : customLoading;
  const displayedError = isUsingActiveLoc ? localError : customError;

  const axisColor = darkMode ? '#94a3b8' : '#64748b';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';
  const tooltipStyle = {
    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
    borderColor: darkMode ? '#334155' : '#e2e8f0',
    borderRadius: '10px',
    fontSize: '12px',
    color: darkMode ? '#f8fafc' : '#0f172a',
  };

  const filteredAnnual = useMemo(() => {
    if (!displayedHistory) return [];
    const list = displayedHistory.annualSeries;
    if (periodSpan === 'all') return list;
    const maxY = list[list.length - 1]?.year ?? new Date().getUTCFullYear();
    const keep = periodSpan === '50y' ? 50 : periodSpan === '30y' ? 30 : 15;
    return list.filter((item) => item.year >= maxY - keep + 1);
  }, [displayedHistory, periodSpan]);

  const filteredDaily = useMemo(() => {
    if (!displayedHistory) return [];
    const n = Number(dailyWindow);
    return displayedHistory.recentVsNormal.slice(-n);
  }, [displayedHistory, dailyWindow]);

  const annualMetricTabs: Array<{ id: AnnualMetricKey; label: string }> = [
    { id: 'tempAnomaly', label: 'Anomalie thermique' },
    { id: 'temperatures', label: 'Températures (Moy/Max/Min)' },
    { id: 'precipitation', label: 'Précipitations' },
    { id: 'wind', label: 'Vents & Rafales' },
    { id: 'snowfall', label: 'Neige' },
    { id: 'solarEt0', label: 'Solaire & Sécheresse (ET0)' },
    { id: 'extremeDays', label: 'Jours extrêmes' },
  ];

  const recordTabs: Array<{ id: RecordCategoryKey; label: string; icon: typeof Flame }> = [
    { id: 'hottestDays', label: 'Chaleur', icon: Flame },
    { id: 'coldestDays', label: 'Froid', icon: Snowflake },
    { id: 'wettestDays', label: 'Pluie 24 h', icon: Droplets },
    { id: 'windiestDays', label: 'Rafales', icon: Wind },
    { id: 'snowiestDays', label: 'Neige', icon: Snowflake },
    { id: 'sunniestDays', label: 'Soleil', icon: Sun },
    { id: 'years', label: 'Années records', icon: Calendar },
  ];

  const renderRecordList = (entries: ClimateRecordEntry[], kind: RecordCategoryKey) => {
    if (entries.length === 0) {
      return (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
          Aucun événement significatif enregistré dans cette catégorie pour ce lieu.
        </p>
      );
    }

    return (
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {entries.map((entry, idx) => {
          let formattedVal = String(entry.value);
          if (kind === 'hottestDays' || kind === 'coldestDays') {
            formattedVal = formatTemp(entry.value, unit, 1);
          } else if (kind === 'wettestDays') {
            formattedVal = formatPrecip(entry.value, unit);
          } else if (kind === 'windiestDays') {
            formattedVal = formatWind(entry.value, unit);
          } else if (kind === 'snowiestDays') {
            formattedVal = `${entry.value.toFixed(1)} cm`;
          } else if (kind === 'sunniestDays') {
            formattedVal = `${entry.value.toFixed(1)} MJ/m²`;
          }

          return (
            <li key={`${entry.date}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  <span className="font-mono text-xs text-slate-400 mr-2">#{idx + 1}</span>
                  {formatDateFr(entry.date)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {entry.normal !== null && entry.normal !== undefined && (kind === 'hottestDays' || kind === 'coldestDays')
                    ? `Normale du jour : ${formatTemp(entry.normal, unit, 1)}${entry.anomaly !== null && entry.anomaly !== undefined ? ` (${formatDeltaTemp(entry.anomaly, unit)})` : ''}`
                    : entry.extra || 'Archive quotidienne ERA5'}
                </p>
              </div>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white shrink-0">
                {formattedVal}
              </span>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="space-y-5 sm:space-y-6 animate-view-enter">
      {/* Header + Universal Territory Explorer (Any City, Country, Continent or Planet) */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <h1 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white">
                Historique climatique, écarts aux moyennes & records
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Explorez en détail n’importe quelle ville, région, pays ou continent depuis 1940 (Copernicus ERA5) et les archives planétaires depuis 1850 (HadCRUT5, NASA GISTEMP, NOAA CO₂).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Portée de l'analyse historique"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg max-w-full overflow-x-auto no-scrollbar"
            >
              <button
                type="button"
                disabled={!selectedTarget}
                onClick={() => setScope('territory')}
                aria-pressed={effectiveScope === 'territory'}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  effectiveScope === 'territory'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="max-w-[165px] sm:max-w-none truncate">
                  {selectedTarget
                    ? `${selectedTarget.label} (${displayedHistory?.startYear ?? 1940}–auj.)`
                    : 'Choisir un lieu'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setScope('global')}
                aria-pressed={effectiveScope === 'global'}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 ${
                  effectiveScope === 'global'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Planète (1850–auj.)</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (effectiveScope === 'global') {
                  onRefreshGlobal();
                } else if (selectedTarget) {
                  void fetchTargetHistory(selectedTarget, true);
                }
              }}
              disabled={effectiveScope === 'global' ? globalLoading : displayedLoading}
              className="min-h-[38px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${(effectiveScope === 'global' ? globalLoading : displayedLoading) ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualiser</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onAskAi(
                  effectiveScope === 'territory' && selectedTarget
                    ? `Analyse l'historique climatique complet de ${selectedTarget.label} depuis 1940 : écart aux moyennes 1991–2020 et 1961–1990, tendance par décennie, jours les plus chauds/froids, records de pluie, vent, neige et années extrêmes.`
                    : "Analyse l'historique climatique mondial depuis 1850 (HadCRUT5, NASA GISTEMP v4 et CO₂ Mauna Loa NOAA) : évolution des anomalies par décennie, années les plus chaudes jamais enregistrées et accélération récente."
                )
              }
              className="min-h-[38px] px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Analyser avec l’IA</span>
            </button>
          </div>
        </div>

        {/* Universal Territory Selector: Search ANY City/Country/Continent + Quick Continents & Countries */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            {/* Search Box */}
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Explorer l'historique d'une ville, pays, île ou continent..."
                aria-label="Rechercher un lieu, pays ou continent pour l'historique climatique"
                className="w-full h-10 sm:h-9 pl-9 pr-8 text-base sm:text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  aria-label="Effacer la recherche historique"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {(matchingTerritories.length > 0 || searchResults.length > 0 || searching) && (
                <div className="absolute left-0 right-0 mt-1.5 z-30 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden">
                  {matchingTerritories.length > 0 && (
                    <div className="border-b border-slate-100 dark:border-slate-800">
                      <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Continents & Pays (moyennes multi-stations)
                      </p>
                      {matchingTerritories.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleSelectTerritory(t)}
                          className="w-full text-left px-3 py-2 text-xs hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">{t.name}</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {t.kind === 'continent' ? 'Continent' : 'Pays / Territoire'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searching ? (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                      Recherche mondiale en cours…
                    </div>
                  ) : (
                    searchResults.length > 0 && (
                      <div>
                        <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          Villes & Lieux dans le monde (archives depuis 1940)
                        </p>
                        {searchResults.map((res, idx) => (
                          <button
                            key={`${res.latitude}-${res.longitude}-${idx}`}
                            type="button"
                            onClick={() => handleSelectPlace(res)}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">
                                {res.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {[res.admin1, res.country].filter(Boolean).join(' · ')}
                              </p>
                            </div>
                            <span className="text-[11px] font-medium text-sky-600 dark:text-sky-400 shrink-0">
                              Analyser →
                            </span>
                          </button>
                        ))}
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Category tabs for instant browsing */}
            <div
              role="group"
              aria-label="Catégories de territoires"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg self-start max-w-full overflow-x-auto no-scrollbar"
            >
              <button
                type="button"
                onClick={() => setBrowserTab('continents')}
                aria-pressed={browserTab === 'continents'}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  browserTab === 'continents'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Continents ({CLIMATE_CONTINENTS.length})
              </button>
              <button
                type="button"
                onClick={() => setBrowserTab('countries')}
                aria-pressed={browserTab === 'countries'}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  browserTab === 'countries'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Pays & Régions ({CLIMATE_COUNTRIES.length})
              </button>
              {savedLocations.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBrowserTab('saved')}
                  aria-pressed={browserTab === 'saved'}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    browserTab === 'saved'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Mes lieux ({savedLocations.length})
                </button>
              )}
            </div>
          </div>

          {/* Clickable Territory List */}
          <div className="mobile-snap-row flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-1 sm:pb-0">
            {browserTab === 'continents' &&
              CLIMATE_CONTINENTS.map((cont) => {
                const isSelected =
                  effectiveScope === 'territory' && selectedTarget?.key === `region:${cont.id}`;
                return (
                  <button
                    key={cont.id}
                    type="button"
                    onClick={() => handleSelectTerritory(cont)}
                    aria-pressed={isSelected}
                    className={`touch-press min-h-[38px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 text-xs font-medium rounded-xl sm:rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-sky-400 hover:text-sky-600 dark:hover:text-sky-400'
                    }`}
                  >
                    {cont.name}
                  </button>
                );
              })}

            {browserTab === 'countries' &&
              CLIMATE_COUNTRIES.map((country) => {
                const isSelected =
                  effectiveScope === 'territory' && selectedTarget?.key === `region:${country.id}`;
                return (
                  <button
                    key={country.id}
                    type="button"
                    onClick={() => handleSelectTerritory(country)}
                    aria-pressed={isSelected}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-sky-400 hover:text-sky-600 dark:hover:text-sky-400'
                    }`}
                  >
                    {country.name}
                  </button>
                );
              })}

            {browserTab === 'saved' &&
              savedLocations.map((loc, idx) => {
                const locKey = `loc:${loc.latitude.toFixed(3)},${loc.longitude.toFixed(3)}`;
                const isSelected =
                  effectiveScope === 'territory' && selectedTarget?.key === locKey;
                return (
                  <button
                    key={`${locKey}-${idx}`}
                    type="button"
                    onClick={() => handleSelectPlace(loc)}
                    aria-pressed={isSelected}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-sky-400 hover:text-sky-600 dark:hover:text-sky-400'
                    }`}
                  >
                    {loc.name}
                  </button>
                );
              })}
          </div>

          {/* Recently Inspected Territories + Optional Save Custom Place */}
          {(recentTargets.length > 1 ||
            (effectiveScope === 'territory' &&
              selectedTarget?.kind === 'custom_place' &&
              selectedTarget.location &&
              onAddLocation)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
              {recentTargets.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 mr-1">
                    <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Récents :</span>
                  </span>
                  {recentTargets.map((rt) => (
                    <button
                      key={rt.key}
                      type="button"
                      onClick={() => selectHistoryTarget(rt)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                        effectiveScope === 'territory' && selectedTarget?.key === rt.key
                          ? 'bg-slate-900 dark:bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {rt.label}
                    </button>
                  ))}
                </div>
              ) : (
                <span />
              )}

              {effectiveScope === 'territory' &&
                selectedTarget?.kind === 'custom_place' &&
                selectedTarget.location &&
                onAddLocation && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddLocation(selectedTarget.location!);
                      setAddedFeedback(`${selectedTarget.label} ajouté à vos lieux`);
                    }}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{addedFeedback || `Ajouter ${selectedTarget.label} à mes lieux`}</span>
                  </button>
                )}
            </div>
          )}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* TERRITORY / CITY / COUNTRY / CONTINENT HISTORICAL MODE (1940 -> NOW) */}
      {/* ===================================================================== */}
      {effectiveScope === 'territory' && (
        <>
          {displayedLoading && !displayedHistory ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-sky-600 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Chargement de 86 ans d’archives quotidiennes ERA5 (1940 → aujourd’hui) pour{' '}
                {selectedTarget?.label}...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedTarget?.regionId
                  ? 'Agrégation multi-stations représentatives sur plus de 31 000 journées (températures, précipitations, rafales, neige, solaire et sécheresse).'
                  : 'Analyse de plus de 31 000 journées (températures, précipitations, rafales, neige, rayonnement solaire et évapotranspiration).'}
              </p>
            </div>
          ) : displayedError && !displayedHistory ? (
            <div className="bg-white dark:bg-[#111827] border border-rose-200 dark:border-rose-800 rounded-xl p-6 flex items-center justify-between gap-4">
              <p className="text-sm text-rose-700 dark:text-rose-300">{displayedError}</p>
              <button
                type="button"
                onClick={() => selectedTarget && void fetchTargetHistory(selectedTarget, true)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white cursor-pointer"
              >
                Réessayer
              </button>
            </div>
          ) : displayedHistory ? (
            <>
              {/* 5 Headline Territory Climate KPIs */}
              <section aria-label="Indicateurs climatiques historiques" className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Écart récent vs normale ({formatDateFr(displayedHistory.latestDayComparison.date)})
                  </p>
                  <p
                    className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                      displayedHistory.latestDayComparison.anomalyC >= 0
                        ? 'text-orange-600 dark:text-orange-400'
                        : 'text-sky-600 dark:text-sky-400'
                    }`}
                  >
                    {formatDeltaTemp(displayedHistory.latestDayComparison.anomalyC, unit)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Mesuré {formatTemp(displayedHistory.latestDayComparison.meanTempC, unit, 1)} · Normale {formatTemp(displayedHistory.latestDayComparison.normalMeanC, unit, 1)} ({displayedHistory.latestDayComparison.percentileRank}e perc.)
                  </p>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-orange-500" aria-hidden="true" />
                    <span>Tendance depuis {displayedHistory.startYear}</span>
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {displayedHistory.warmingPerDecadeC >= 0 ? '+' : ''}
                    {displayedHistory.warmingPerDecadeC.toFixed(2)} °C<span className="text-xs font-normal text-slate-500"> / déc.</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    5 dern. ans : {formatDeltaTemp(displayedHistory.recent5yAnomalyC, unit)} vs 1991–2020
                  </p>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Records chaud / froid ({displayedHistory.startYear}–{displayedHistory.endYear})
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    <span className="text-rose-600 dark:text-rose-400">
                      {displayedHistory.records.hottestDays[0]
                        ? formatTemp(displayedHistory.records.hottestDays[0].value, unit, 1)
                        : '—'}
                    </span>
                    <span className="text-slate-400 mx-1.5 font-normal">/</span>
                    <span className="text-sky-600 dark:text-sky-400">
                      {displayedHistory.records.coldestDays[0]
                        ? formatTemp(displayedHistory.records.coldestDays[0].value, unit, 1)
                        : '—'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                    {displayedHistory.records.hottestDays[0]?.date.slice(0, 4)} · {displayedHistory.records.coldestDays[0]?.date.slice(0, 4)}
                  </p>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Records Pluie 24 h & Rafale
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {displayedHistory.records.wettestDays[0]
                      ? formatPrecip(displayedHistory.records.wettestDays[0].value, unit)
                      : '—'}
                    <span className="text-slate-400 mx-1.5 font-normal">·</span>
                    {displayedHistory.records.windiestDays[0]
                      ? formatWind(displayedHistory.records.windiestDays[0].value, unit)
                      : '—'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                    Normale pluie : {displayedHistory.baseline1991_2020.annualPrecipMm} mm/an
                  </p>
                </div>

                <div className="col-span-2 lg:col-span-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Année la plus chaude
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {displayedHistory.records.hottestYears[0]?.date ?? '—'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {displayedHistory.records.hottestYears[0]
                      ? `${formatTemp(displayedHistory.records.hottestYears[0].value, unit, 1)} (${formatDeltaTemp(displayedHistory.records.hottestYears[0].anomaly ?? 0, unit)})`
                      : '—'}
                  </p>
                </div>
              </section>

              {/* Multi-Variable Historical Chart since 1940 */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Évolution historique complète ({displayedHistory.startYear} → {displayedHistory.endYear}) — {displayedHistory.location.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {displayedHistory.source} · {displayedHistory.totalDaysAnalyzed.toLocaleString('fr-FR')} journées · Réf. {displayedHistory.referencePeriod} (moy. {formatTemp(displayedHistory.baseline1991_2020.meanTempC, unit, 1)} vs {formatTemp(displayedHistory.baseline1961_1990.meanTempC, unit, 1)} sur 1961–1990).
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label="Période historique"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg self-start max-w-full overflow-x-auto no-scrollbar"
                  >
                    {(
                      [
                        { id: 'all', label: `Depuis ${displayedHistory.startYear}` },
                        { id: '50y', label: '50 ans' },
                        { id: '30y', label: '30 ans' },
                        { id: '15y', label: '15 ans' },
                      ] as Array<{ id: PeriodSpan; label: string }>
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPeriodSpan(p.id)}
                        aria-pressed={periodSpan === p.id}
                        className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                          periodSpan === p.id
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Metric Selector */}
                <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-2 border-b border-slate-100 dark:border-slate-800">
                  {annualMetricTabs.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAnnualMetric(m.id)}
                      aria-pressed={annualMetric === m.id}
                      className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        annualMetric === m.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="h-[260px] sm:h-[340px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {annualMetric === 'tempAnomaly' ? (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis
                          tick={{ fill: axisColor, fontSize: 11 }}
                          tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}°`}
                        />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(val: unknown, name: unknown) => {
                            const n = Number(val);
                            const label =
                              name === 'tempAnomalyC'
                                ? 'Écart annuel vs 1991–2020'
                                : 'Moyenne mobile 10 ans';
                            return [`${n > 0 ? '+' : ''}${n.toFixed(2)} °C`, label];
                          }}
                        />
                        <ReferenceLine y={0} stroke={axisColor} strokeDasharray="4 4" />
                        <Bar dataKey="tempAnomalyC" name="tempAnomalyC" radius={[2, 2, 0, 0]}>
                          {filteredAnnual.map((entry) => (
                            <Cell
                              key={entry.year}
                              fill={entry.tempAnomalyC >= 0 ? '#ea580c' : '#0284c7'}
                              fillOpacity={0.85}
                            />
                          ))}
                        </Bar>
                        <Line
                          type="monotone"
                          dataKey="rolling10yTempAnomaly"
                          name="rolling10yTempAnomaly"
                          stroke={darkMode ? '#f8fafc' : '#0f172a'}
                          strokeWidth={2.2}
                          dot={false}
                        />
                      </ComposedChart>
                    ) : annualMetric === 'temperatures' ? (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v}°`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Line type="monotone" dataKey="maxTempC" name="Pic chaud annuel (°C)" stroke="#dc2626" strokeWidth={1.8} dot={false} />
                        <Line type="monotone" dataKey="meanTempC" name="Moyenne annuelle (°C)" stroke="#0284c7" strokeWidth={2.4} dot={false} />
                        <Line type="monotone" dataKey="minTempC" name="Pic froid annuel (°C)" stroke="#38bdf8" strokeWidth={1.8} dot={false} />
                      </ComposedChart>
                    ) : annualMetric === 'precipitation' ? (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} mm`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <ReferenceLine
                          y={displayedHistory.baseline1991_2020.annualPrecipMm}
                          stroke="#0284c7"
                          strokeDasharray="4 4"
                          label={{
                            value: `Normale ${displayedHistory.baseline1991_2020.annualPrecipMm} mm`,
                            fill: axisColor,
                            fontSize: 11,
                            position: 'insideTopRight',
                          }}
                        />
                        <Bar dataKey="precipMm" name="Précipitations annuelles (mm)" fill="#0284c7" fillOpacity={0.78} radius={[2, 2, 0, 0]} />
                      </ComposedChart>
                    ) : annualMetric === 'wind' ? (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} km/h`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="maxGustKmh" name="Rafale maximale annuelle (km/h)" fill="#7c3aed" fillOpacity={0.72} radius={[2, 2, 0, 0]} />
                        <Line type="monotone" dataKey="maxWindKmh" name="Vent moyen max (km/h)" stroke="#0ea5e9" strokeWidth={2} dot={false} />
                      </ComposedChart>
                    ) : annualMetric === 'snowfall' ? (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} cm`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="snowfallCm" name="Cumul neige annuel (cm)" fill="#38bdf8" radius={[2, 2, 0, 0]} />
                      </ComposedChart>
                    ) : annualMetric === 'solarEt0' ? (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis yAxisId="left" tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} mm`} />
                        <YAxis yAxisId="right" orientation="right" tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} MJ`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Area yAxisId="left" type="monotone" dataKey="et0Mm" name="Évapotranspiration ET0 (mm/an)" fill="#f59e0b" fillOpacity={0.2} stroke="#d97706" strokeWidth={2} />
                        <Line yAxisId="right" type="monotone" dataKey="radiationMj" name="Rayonnement solaire moy. (MJ/m²/j)" stroke="#ea580c" strokeWidth={2} dot={false} />
                      </ComposedChart>
                    ) : (
                      <ComposedChart data={filteredAnnual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} j`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="hotDays30" name="Jours ≥ 30 °C (forte chaleur)" fill="#ea580c" fillOpacity={0.85} radius={[2, 2, 0, 0]} />
                        <Line type="monotone" dataKey="frostDays0" name="Jours de gel ≤ 0 °C" stroke="#0284c7" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="rainyDays10mm" name="Jours pluie forte ≥ 10 mm" stroke="#10b981" strokeWidth={1.8} dot={false} />
                      </ComposedChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Two-Column Lower Grid: Daily Anomaly Corridor (Left 7 cols) + All-Time Records Explorer (Right 5 cols) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Recent Daily vs Normal & Historical Corridor */}
                <section className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        Comparaison quotidienne vs normale & records ({displayedHistory.startYear}–{displayedHistory.endYear})
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Température réelle face à la normale 1991–2020 et au corridor des records absolus du même jour.
                      </p>
                    </div>
                    <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg self-start shrink-0">
                      {(['30', '90', '365'] as DailyWindow[]).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setDailyWindow(w)}
                          aria-pressed={dailyWindow === w}
                          className={`min-h-[34px] px-2.5 py-1 text-xs font-mono tabular-nums font-medium rounded-md whitespace-nowrap cursor-pointer ${
                            dailyWindow === w
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {w} j
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="h-[250px] sm:h-[320px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={filteredDaily} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 11 }} minTickGap={24} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v}°`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Line type="monotone" dataKey="recordHighC" name="Record chaud du jour (°C)" stroke="#fca5a5" strokeDasharray="4 4" strokeWidth={1.4} dot={false} />
                        <Line type="monotone" dataKey="recordLowC" name="Record froid du jour (°C)" stroke="#93c5fd" strokeDasharray="4 4" strokeWidth={1.4} dot={false} />
                        <Line type="monotone" dataKey="normalMeanC" name="Normale 1991–2020 (°C)" stroke="#64748b" strokeWidth={1.8} dot={false} />
                        <Line type="monotone" dataKey="meanTempC" name="Température observée (°C)" stroke="#ea580c" strokeWidth={2.4} dot={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* All-Time Top-5 Records Explorer */}
                <section className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Records absolus enregistrés ({displayedHistory.startYear}–{displayedHistory.endYear})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Top 5 historique sur l'ensemble des variables mesurées pour {displayedHistory.location.name}.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-1 sm:pb-0" role="tablist" aria-label="Catégories de records historiques">
                    {recordTabs.map((tab) => {
                      const Icon = tab.icon;
                      const active = recordTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setRecordTab(tab.id)}
                          className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-slate-900 dark:bg-sky-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {recordTab === 'years' ? (
                    <div className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                          <p className="font-semibold text-rose-700 dark:text-rose-400 mb-1.5">Années les plus chaudes</p>
                          {displayedHistory.records.hottestYears.slice(0, 4).map((y) => (
                            <div key={y.date} className="flex justify-between py-0.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{y.date}</span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {formatTemp(y.value, unit, 1)} ({formatDeltaTemp(y.anomaly ?? 0, unit)})
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                          <p className="font-semibold text-sky-700 dark:text-sky-400 mb-1.5">Années les plus froides</p>
                          {displayedHistory.records.coldestYears.slice(0, 4).map((y) => (
                            <div key={y.date} className="flex justify-between py-0.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{y.date}</span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {formatTemp(y.value, unit, 1)} ({formatDeltaTemp(y.anomaly ?? 0, unit)})
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                          <p className="font-semibold text-blue-700 dark:text-blue-400 mb-1.5">Années les plus pluvieuses</p>
                          {displayedHistory.records.wettestYears.slice(0, 4).map((y) => (
                            <div key={y.date} className="flex justify-between py-0.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{y.date}</span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {y.value} mm ({(y.anomaly ?? 0) >= 0 ? '+' : ''}{y.anomaly}%)
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                          <p className="font-semibold text-amber-700 dark:text-amber-400 mb-1.5">Années les plus sèches</p>
                          {displayedHistory.records.driestYears.slice(0, 4).map((y) => (
                            <div key={y.date} className="flex justify-between py-0.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{y.date}</span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {y.value} mm ({y.anomaly}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    renderRecordList(displayedHistory.records[recordTab], recordTab)
                  )}
                </section>
              </div>
            </>
          ) : null}
        </>
      )}

      {/* ===================================================================== */}
      {/* GLOBAL PLANETARY INSTRUMENTAL RECORD (1850 -> PRESENT)               */}
      {/* ===================================================================== */}
      {effectiveScope === 'global' && (
        <>
          {globalLoading && !globalHistory ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-sky-600 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Chargement des archives instrumentales mondiales depuis 1850 (HadCRUT5, NASA GISTEMP v4, NOAA CO₂)...
              </p>
            </div>
          ) : globalError && !globalHistory ? (
            <div className="bg-white dark:bg-[#111827] border border-rose-200 dark:border-rose-800 rounded-xl p-6 flex items-center justify-between gap-4">
              <p className="text-sm text-rose-700 dark:text-rose-300">{globalError}</p>
              <button
                type="button"
                onClick={onRefreshGlobal}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white cursor-pointer"
              >
                Réessayer
              </button>
            </div>
          ) : globalHistory ? (
            <>
              {/* 5 Planetary Historical KPIs */}
              <section aria-label="Indicateurs climatiques mondiaux depuis 1850" className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Anomalie mondiale ({globalHistory.latestYear})
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                    {globalHistory.latestAnomalyC >= 0 ? '+' : ''}
                    {globalHistory.latestAnomalyC.toFixed(2)} °C
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    vs ère pré-industrielle 1850–1900
                  </p>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Moyenne 10 dernières années
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-orange-600 dark:text-orange-400 mt-1">
                    +{globalHistory.warmingSince1850C.toFixed(2)} °C
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Réchauffement planétaire observé
                  </p>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Record mondial absolu
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {globalHistory.topWarmestYears[0]?.year ?? '—'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    +{globalHistory.topWarmestYears[0]?.anomalyC.toFixed(2)} °C ({globalHistory.topWarmestYears[0]?.source})
                  </p>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    CO₂ atmosphérique (NOAA)
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {globalHistory.latestCo2Ppm ? `${globalHistory.latestCo2Ppm.toFixed(1)} ppm` : 'N/A'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    vs {globalHistory.co21959Ppm ? `${globalHistory.co21959Ppm.toFixed(1)} ppm en 1959` : 'Mauna Loa'}
                  </p>
                </div>

                <div className="col-span-2 lg:col-span-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Profondeur des archives
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {globalHistory.endYear - globalHistory.startYear + 1} ans
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    De {globalHistory.startYear} à {globalHistory.endYear}
                  </p>
                </div>
              </section>

              {/* Main Planetary Historical Chart */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Courbe climatique planétaire depuis le début des mesures ({globalHistory.startYear} → {globalHistory.endYear})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Sources officielles : {globalHistory.activeSources.join(' · ')} — {globalHistory.baselineLabel}.
                    </p>
                    {globalChartMode === 'anomaly' && (
                      <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-orange-500 inline-block" />
                          HadCRUT5 (anomalie annuelle)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-0.5 bg-violet-500 inline-block" />
                          NASA GISTEMP v4
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-0.5 bg-slate-900 dark:bg-white inline-block" />
                          Moyenne mobile 10 ans
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg self-start max-w-full overflow-x-auto no-scrollbar">
                    {(
                      [
                        { id: 'anomaly', label: 'Anomalie 1850–auj.' },
                        { id: 'co2', label: 'CO₂ 1959–auj.' },
                        { id: 'decades', label: 'Par décennie' },
                      ] as Array<{ id: GlobalChartMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setGlobalChartMode(m.id)}
                        aria-pressed={globalChartMode === m.id}
                        className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                          globalChartMode === m.id
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-[260px] sm:h-[360px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {globalChartMode === 'anomaly' ? (
                      <ComposedChart data={globalHistory.annualSeries} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}°`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <ReferenceLine y={0} stroke={axisColor} strokeDasharray="4 4" />
                        <ReferenceLine y={1.5} stroke="#dc2626" strokeDasharray="4 4" label={{ value: '+1,5 °C (Accord de Paris)', fill: '#dc2626', fontSize: 11, position: 'insideTopLeft' }} />
                        <Bar dataKey="hadcrut5AnomalyC" name="HadCRUT5 (°C vs 1850–1900)" radius={[1, 1, 0, 0]}>
                          {globalHistory.annualSeries.map((pt) => {
                            const v = pt.hadcrut5AnomalyC ?? 0;
                            return (
                              <Cell
                                key={pt.year}
                                fill={v >= 0.8 ? '#dc2626' : v >= 0.2 ? '#ea580c' : v >= 0 ? '#f59e0b' : '#0284c7'}
                                fillOpacity={0.82}
                              />
                            );
                          })}
                        </Bar>
                        <Line type="monotone" dataKey="gistempAnomalyC" name="NASA GISTEMP v4 (°C)" stroke="#7c3aed" strokeWidth={1.6} dot={false} />
                        <Line type="monotone" dataKey="rolling10yAnomalyC" name="Moyenne mobile 10 ans (°C)" stroke={darkMode ? '#f8fafc' : '#0f172a'} strokeWidth={2.3} dot={false} />
                      </ComposedChart>
                    ) : globalChartMode === 'co2' ? (
                      <ComposedChart
                        data={globalHistory.annualSeries.filter((p) => p.co2Ppm !== null)}
                        margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="year" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis domain={['dataMin - 10', 'dataMax + 5']} tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v} ppm`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Area type="monotone" dataKey="co2Ppm" name="CO₂ atmosphérique Mauna Loa (ppm)" fill="#0284c7" fillOpacity={0.2} stroke="#0284c7" strokeWidth={2.5} />
                      </ComposedChart>
                    ) : (
                      <ComposedChart data={globalHistory.decades} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="decade" tick={{ fill: axisColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}°`} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <ReferenceLine y={0} stroke={axisColor} strokeDasharray="4 4" />
                        <Bar dataKey="meanAnomalyC" name="Anomalie moyenne de la décennie (°C)" radius={[4, 4, 0, 0]}>
                          {globalHistory.decades.map((d) => (
                            <Cell
                              key={d.decade}
                              fill={d.meanAnomalyC >= 0.7 ? '#dc2626' : d.meanAnomalyC >= 0.15 ? '#ea580c' : '#0284c7'}
                            />
                          ))}
                        </Bar>
                      </ComposedChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Top 10 Warmest & Top 5 Coldest Years on Earth */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Top 10 des années les plus chaudes jamais mesurées sur Terre (depuis 1850)
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {globalHistory.topWarmestYears.map((item, idx) => (
                      <div
                        key={item.year}
                        className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 flex items-center justify-between"
                      >
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          <span className="font-mono text-xs text-slate-400 mr-2">#{idx + 1}</span>
                          {item.year}
                        </span>
                        <span className="font-mono tabular-nums text-sm font-bold text-rose-600 dark:text-rose-400">
                          +{item.anomalyC.toFixed(2)} °C
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Top 5 des années les plus froides enregistrées (depuis 1850)
                  </h2>
                  <div className="space-y-2.5">
                    {globalHistory.topColdestYears.map((item, idx) => (
                      <div
                        key={item.year}
                        className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 flex items-center justify-between"
                      >
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          <span className="font-mono text-xs text-slate-400 mr-2">#{idx + 1}</span>
                          {item.year}
                        </span>
                        <span className="font-mono tabular-nums text-sm font-bold text-sky-600 dark:text-sky-400">
                          {item.anomalyC.toFixed(2)} °C
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
