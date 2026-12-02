import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CloudLightning,
  Droplets,
  ExternalLink,
  Flame,
  Globe,
  MapPin,
  RefreshCw,
  Snowflake,
  Sparkles,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import type {
  GeoLocation,
  GlobalAnalysisResponse,
  GlobalEventCategory,
  GlobalStationReading,
  GlobalWeatherEvent,
  UnitSystem,
} from '../types/weather';
import { getEventCategoryMeta } from '../utils/globalMath';
import { formatPrecip, formatPressure, formatTemp, formatWind } from '../utils/weatherMath';
import { safeFixed, safeFormatDateFr, sanitizeExternalHttpUrl } from '../utils/safeFormat';
import { EventDetailDrawer } from './EventDetailDrawer';

interface GlobalAnalysisViewProps {
  data: GlobalAnalysisResponse | null;
  loading: boolean;
  error: string | null;
  unit: UnitSystem;
  onRefresh: () => void;
  onLocateOnMap: (lat: number, lon: number, zoom?: number, label?: string) => void;
  onInspectLocation: (loc: GeoLocation) => void;
  onOpenSpaceWeather: () => void;
  onAskAi: (prompt: string) => void;
}

type EventFilterKey =
  | 'all'
  | 'tsunami'
  | 'earthquake'
  | 'volcano'
  | 'tornado'
  | 'cyclone'
  | 'storm'
  | 'flood'
  | 'wildfire'
  | 'thermal'
  | 'other';

type ExtremeBoardKey = 'hottest' | 'coldest' | 'windiest' | 'wettest' | 'mostConvective';

const FILTER_OPTIONS: Array<{ id: EventFilterKey; label: string }> = [
  { id: 'all', label: 'Tous' },
  { id: 'tsunami', label: 'Tsunamis' },
  { id: 'earthquake', label: 'Séismes' },
  { id: 'volcano', label: 'Volcans' },
  { id: 'tornado', label: 'Tornades' },
  { id: 'cyclone', label: 'Ouragans & Cyclones' },
  { id: 'storm', label: 'Orages & Tempêtes' },
  { id: 'flood', label: 'Inondations' },
  { id: 'wildfire', label: 'Feux de forêt' },
  { id: 'thermal', label: 'Chaleur & Froid' },
  { id: 'other', label: 'Sécheresse, Glace & Sable' },
];

function matchesFilter(cat: GlobalEventCategory, filter: EventFilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'thermal') return cat === 'heatwave' || cat === 'coldwave';
  if (filter === 'other') return cat === 'drought' || cat === 'ice' || cat === 'dust';
  return cat === filter;
}

function formatEventDateFr(raw: string): string {
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

function getSeverityLabel(sev: GlobalWeatherEvent['severity']): {
  text: string;
  className: string;
} {
  if (sev === 'red') {
    return {
      text: 'Alerte Rouge',
      className: 'text-rose-700 dark:text-rose-400 font-semibold',
    };
  }
  if (sev === 'orange') {
    return {
      text: 'Vigilance Orange',
      className: 'text-orange-700 dark:text-orange-400 font-semibold',
    };
  }
  return {
    text: 'Suivi actif',
    className: 'text-slate-600 dark:text-slate-400',
  };
}

export function GlobalAnalysisView({
  data,
  loading,
  error,
  unit,
  onRefresh,
  onLocateOnMap,
  onInspectLocation,
  onOpenSpaceWeather,
  onAskAi,
}: GlobalAnalysisViewProps) {
  const [eventFilter, setEventFilter] = useState<EventFilterKey>('all');
  const [extremeBoard, setExtremeBoard] = useState<ExtremeBoardKey>('hottest');
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<GlobalWeatherEvent | null>(null);

  const filterCounts = useMemo(() => {
    const counts: Record<EventFilterKey, number> = {
      all: 0,
      tsunami: 0,
      earthquake: 0,
      volcano: 0,
      tornado: 0,
      cyclone: 0,
      storm: 0,
      flood: 0,
      wildfire: 0,
      thermal: 0,
      other: 0,
    };
    if (!data) return counts;
    counts.all = data.events.length;
    for (const ev of data.events) {
      if (ev.category === 'tsunami') counts.tsunami++;
      else if (ev.category === 'earthquake') counts.earthquake++;
      else if (ev.category === 'volcano') counts.volcano++;
      else if (ev.category === 'tornado') counts.tornado++;
      else if (ev.category === 'cyclone') counts.cyclone++;
      else if (ev.category === 'storm') counts.storm++;
      else if (ev.category === 'flood') counts.flood++;
      else if (ev.category === 'wildfire') counts.wildfire++;
      else if (ev.category === 'heatwave' || ev.category === 'coldwave') counts.thermal++;
      else counts.other++;
    }
    return counts;
  }, [data]);

  const filteredEvents = useMemo(() => {
    if (!data) return [];
    return data.events.filter((ev) => matchesFilter(ev.category, eventFilter));
  }, [data, eventFilter]);

  const visibleEvents = showAllEvents ? filteredEvents : filteredEvents.slice(0, 12);

  const redCount = useMemo(
    () => (data ? data.events.filter((e) => e.severity === 'red').length : 0),
    [data]
  );
  const orangeCount = useMemo(
    () => (data ? data.events.filter((e) => e.severity === 'orange').length : 0),
    [data]
  );
  const geoAndSevereCount = useMemo(
    () =>
      data
        ? data.events.filter(
            (e) =>
              e.category === 'tsunami' ||
              e.category === 'earthquake' ||
              e.category === 'volcano' ||
              e.category === 'tornado' ||
              e.category === 'cyclone'
          ).length
        : 0,
    [data]
  );

  const openStationWeather = (st: GlobalStationReading) => {
    onInspectLocation({
      name: st.name,
      country: st.country,
      latitude: st.latitude,
      longitude: st.longitude,
    });
  };

  const openEventWeather = (ev: GlobalWeatherEvent) => {
    const cleanName = ev.country || ev.title.slice(0, 32);
    onInspectLocation({
      name: cleanName,
      country: ev.country || 'Zone d’événement',
      latitude: ev.latitude,
      longitude: ev.longitude,
    });
  };

  if (loading && !data) {
    return (
      <div className="space-y-5" aria-label="Chargement de l'analyse mondiale">
        <div className="skeleton-shimmer h-32 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton-shimmer h-24 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="skeleton-shimmer h-64 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <section className="bg-white dark:bg-[#111827] border border-rose-200 dark:border-rose-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Analyse météorologique mondiale indisponible
          </h1>
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 whitespace-nowrap cursor-pointer"
        >
          Réessayer
        </button>
      </section>
    );
  }

  if (!data) return null;

  const boardTabs: Array<{
    id: ExtremeBoardKey;
    label: string;
    icon: typeof Thermometer;
    stations: GlobalStationReading[];
  }> = [
    { id: 'hottest', label: 'Plus chauds', icon: Flame, stations: data.extremes.hottest },
    { id: 'coldest', label: 'Plus froids', icon: Snowflake, stations: data.extremes.coldest },
    { id: 'windiest', label: 'Rafales max', icon: Wind, stations: data.extremes.windiest },
    { id: 'wettest', label: 'Pluies 24 h', icon: Droplets, stations: data.extremes.wettest },
    { id: 'mostConvective', label: 'Orages CAPE', icon: CloudLightning, stations: data.extremes.mostConvective },
  ];

  const activeBoard = boardTabs.find((b) => b.id === extremeBoard) ?? boardTabs[0];

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header Banner */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <h1 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white font-[var(--font-display)]">
                Événements exceptionnels & surveillance mondiale
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Suivi détaillé en direct : tsunamis, séismes (USGS), volcans, tornades (NOAA NWS), ouragans/cyclones (NHC), inondations et extrêmes thermiques.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sources actives : {data.activeSources.join(' · ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="touch-press min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Actualiser</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onAskAi(
                  "Fais-moi un briefing météorologique mondial complet en direct : ouragans/cyclones actifs, vagues de chaleur ou de froid, inondations majeures, contrastes thermiques entre hémisphères et anomalies météo remarquables aujourd'hui."
                )
              }
              className="touch-press min-h-[42px] sm:min-h-[40px] px-4 py-2 text-xs font-medium rounded-xl sm:rounded-lg bg-sky-600 text-white hover:bg-sky-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Briefing Mondial IA</span>
            </button>
          </div>
        </div>
      </section>

      {/* Top 5 Planetary KPI Strip */}
      <section aria-label="Indicateurs planétaires en direct" className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            Moyenne planétaire ({data.stations.length} st.)
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatTemp(data.globalMeanTempC, unit, 1)}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            Réseau mondial OMM
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            Hémisphère Nord / Sud
          </p>
          <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1 truncate">
            {formatTemp(data.northernHemisphereMeanC, unit, 1)}
            <span className="text-slate-400 mx-1 font-normal">/</span>
            {formatTemp(data.southernHemisphereMeanC, unit, 1)}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            Écart N–S : {safeFixed(Math.abs((data.northernHemisphereMeanC ?? 0) - (data.southernHemisphereMeanC ?? 0)), 1)} °C
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            Événements suivis
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {data.events.length}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-1 truncate">
            <span className="text-rose-700 dark:text-rose-400 font-medium">{redCount} rouge{redCount > 1 ? 's' : ''}</span>
            {' · '}
            <span className="text-orange-700 dark:text-orange-400 font-medium">{orangeCount} orange{orangeCount > 1 ? 's' : ''}</span>
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            Séismes, Volcans & Cyclones
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {geoAndSevereCount}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            USGS · NOAA · EONET
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSpaceWeather}
          className="card-hover-lift col-span-2 lg:col-span-1 text-left bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 rounded-xl p-3.5 sm:p-4 cursor-pointer group"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
            <Sun className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            <span>Météo spatiale NOAA</span>
          </p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {data.spaceWeather?.kpIndex != null ? `Kp ${safeFixed(data.spaceWeather.kpIndex, 1)}` : 'N/A'}
          </p>
          <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1 truncate font-medium group-hover:underline">
            {data.spaceWeather?.kpStatus ?? 'Calme'} · Ouvrir l’onglet Espace →
          </p>
        </button>
      </section>

      {/* Continental Climate Breakdown (7 Regions) */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Bilan thermique & dynamique par continent
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Moyennes, amplitudes thermiques, rafales max et cumuls 24 h agrégés sur les observatoires synoptiques de chaque région.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Mis à jour {safeFormatDateFr(data.fetchedAt, { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">Région</th>
                <th className="py-2.5 px-3 text-right">Stations</th>
                <th className="py-2.5 px-3 text-right">Moyenne</th>
                <th className="py-2.5 px-3 text-right">Min / Max</th>
                <th className="py-2.5 px-3 text-right">Rafale max</th>
                <th className="py-2.5 pl-3 text-right">Pluie 24 h max</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.regions.map((reg) => (
                <tr key={reg.region} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                  <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                    {reg.region}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                    {reg.stationCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {formatTemp(reg.meanTempC, unit, 1)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <span className="text-sky-700 dark:text-sky-400">{formatTemp(reg.minTempC, unit, 1)}</span>
                    {' → '}
                    <span className="text-orange-700 dark:text-orange-400">{formatTemp(reg.maxTempC, unit, 1)}</span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {formatWind(reg.maxGustKmh, unit)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {formatPrecip(reg.maxRain24hMm, unit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Main Two-Column Grid: Active Global Events Feed (Left 8 cols) + Live Extremes Leaderboards (Right 4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Global Events & Disasters Feed */}
        <section className="xl:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                <span>Événements météorologiques & catastrophes actifs</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Fusion temps réel : ouragans & cyclones (NOAA NHC, NASA EONET), alertes ONU/UE (GDACS) et anomalies synoptiques (vagues de chaleur/froid, pluies extrêmes, orages CAPE).
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {filteredEvents.length} affiché{filteredEvents.length > 1 ? 's' : ''}
            </span>
          </div>

          {/* Event Category Filter Bar */}
          <div
            className="mobile-snap-row flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-3 border-b border-slate-100 dark:border-slate-800"
            role="group"
            aria-label="Filtrer les événements mondiaux"
          >
            {FILTER_OPTIONS.map((f) => {
              const count = filterCounts[f.id];
              const active = eventFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setEventFilter(f.id);
                    setShowAllEvents(false);
                  }}
                  aria-pressed={active}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label} <span className="font-mono tabular-nums opacity-80 ml-1">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Events List */}
          {visibleEvents.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Aucun événement actif dans cette catégorie actuellement.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {visibleEvents.map((ev) => {
                const catMeta = getEventCategoryMeta(ev.category);
                const sevMeta = getSeverityLabel(ev.severity);
                return (
                  <article
                    key={ev.id}
                    onClick={() => setSelectedEvent(ev)}
                    data-testid="global-event-card"
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 hover:border-sky-400 dark:hover:border-sky-600 hover:bg-white dark:hover:bg-slate-900/80 transition-all flex flex-col justify-between gap-3 cursor-pointer"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 truncate">
                          <span className="relative inline-flex items-center justify-center w-3 h-3 shrink-0" aria-hidden="true">
                            {(ev.category === 'earthquake' ||
                              ev.category === 'tsunami' ||
                              ev.category === 'cyclone' ||
                              ev.category === 'volcano') && (
                              <span
                                className="absolute inset-0 rounded-full animate-ping opacity-55"
                                style={{ backgroundColor: catMeta.color }}
                              />
                            )}
                            <span
                              className="relative w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: catMeta.color }}
                            />
                          </span>
                          <span className="truncate">{catMeta.label}</span>
                        </span>
                        <span className={`shrink-0 ${sevMeta.className}`}>
                          {sevMeta.text}
                        </span>
                      </div>

                      <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {ev.title}
                      </h3>

                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {ev.source}
                        {ev.country ? ` · ${ev.country}` : ''}
                        {' · '}
                        <span className="font-mono tabular-nums">{formatEventDateFr(ev.date)}</span>
                      </p>

                      {(ev.magnitude || ev.details?.depthKm !== undefined || ev.details?.tsunamiFlag) && (
                        <p className="text-xs font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {ev.magnitude && <span>{ev.magnitude}</span>}
                          {ev.details?.depthKm !== undefined && (
                            <span className="text-slate-500 dark:text-slate-400 font-normal">
                              · Prof. {ev.details.depthKm} km
                            </span>
                          )}
                          {ev.details?.tsunamiFlag && (
                            <span className="text-rose-600 dark:text-rose-400">· Signal Tsunami</span>
                          )}
                        </p>
                      )}

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                        {ev.description}
                      </p>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200/80 dark:border-slate-800"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedEvent(ev)}
                          className="min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 dark:hover:bg-sky-500 whitespace-nowrap cursor-pointer"
                        >
                          Détails
                        </button>
                        <button
                          type="button"
                          onClick={() => onLocateOnMap(ev.latitude, ev.longitude, 5, ev.title)}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <MapPin className="w-3 h-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                          <span>Carte</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEventWeather(ev)}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-sky-500 whitespace-nowrap cursor-pointer"
                        >
                          Météo
                        </button>
                      </div>

                      {(() => {
                        const safeLink = sanitizeExternalHttpUrl(ev.link);
                        if (!safeLink) return null;
                        return (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[36px] px-1 text-xs text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 inline-flex items-center gap-1"
                          >
                            <span>Source</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        );
                      })()}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {filteredEvents.length > 12 && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setShowAllEvents((v) => !v)}
                className="min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {showAllEvents
                  ? 'Réduire la liste'
                  : `Afficher tous les événements (${filteredEvents.length})`}
              </button>
            </div>
          )}
        </section>

        {/* Live Global Extremes Leaderboards (Right 4 cols) */}
        <section className="xl:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Extrêmes mondiaux en direct
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Classement temps réel parmi {data.stations.length} observatoires mondiaux.
            </p>
          </div>

          <div
            className="flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-0.5"
            role="tablist"
            aria-label="Catégories d'extrêmes mondiaux"
          >
            {boardTabs.map((tab) => {
              const Icon = tab.icon;
              const active = extremeBoard === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setExtremeBoard(tab.id)}
                  className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-900 dark:bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeBoard.stations.map((st, idx) => {
              let primaryMetric = formatTemp(st.temperature, unit, 1);
              let secondaryMetric = `Ressenti ${formatTemp(st.apparentTemperature, unit, 1)} · ${formatPressure(st.pressureMsl, unit)}`;

              if (extremeBoard === 'windiest') {
                primaryMetric = formatWind(st.windGusts, unit);
                secondaryMetric = `Vent moyen ${formatWind(st.windSpeed, unit)} · ${formatPressure(st.pressureMsl, unit)}`;
              } else if (extremeBoard === 'wettest') {
                primaryMetric = formatPrecip(st.precipitation24h, unit);
                secondaryMetric = `Cumul 24 h · ${formatTemp(st.temperature, unit, 1)}`;
              } else if (extremeBoard === 'mostConvective') {
                primaryMetric = `${Math.round(st.cape)} J/kg`;
                secondaryMetric = `${formatTemp(st.temperature, unit, 1)} · Pluie ${formatPrecip(st.precipitation24h, unit)}`;
              }

              return (
                <li key={st.id} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        <span className="font-mono text-xs text-slate-400 mr-1.5">#{idx + 1}</span>
                        {st.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {st.country} · {st.region}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        {secondaryMetric}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {primaryMetric}
                      </p>
                      <div className="flex items-center justify-end gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onLocateOnMap(st.latitude, st.longitude, 6, st.name)}
                          className="text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          Carte
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          onClick={() => openStationWeather(st)}
                          className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                        >
                          Météo
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Full Technical Dossier Drawer for any clicked Exceptional Event */}
      <EventDetailDrawer
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
        onLocateOnMap={onLocateOnMap}
        onInspectEpicenterWeather={openEventWeather}
        onAskAi={onAskAi}
      />
    </div>
  );
}
