import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Globe,
  History,
  Layers,
  LineChart,
  Map as MapIcon,
  Orbit,
  Plus,
  Search,
} from 'lucide-react';
import type {
  ActiveTab,
  AnalysisSubTab,
  CompleteWeatherBundle,
  DetailSection,
  GeoLocation,
  GlobalAnalysisResponse,
  GlobalClimateHistory,
  LocationClimateHistory,
  PlanetSubTab,
  SpaceWeatherData,
  UnitSystem,
} from './types/weather';
import { TopBar } from './components/TopBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { LocationToolbar } from './components/LocationToolbar';
import { SubViewTabs } from './components/SubViewTabs';
import { OverviewView } from './components/OverviewView';
import { FullScreenWeatherBackdrop } from './components/FullScreenWeatherBackdrop';
import { CustomChartsView } from './components/CustomChartsView';
import { InteractiveMapView, type MapFocusTarget } from './components/InteractiveMapView';
import { GlobalAnalysisView } from './components/GlobalAnalysisView';
import { SpaceWeatherView } from './components/SpaceWeatherView';
import { ClimateHistoryView } from './components/ClimateHistoryView';
import { DetailsExplorerView } from './components/DetailsExplorerView';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { CustomAlertsBanner } from './components/CustomAlertsBanner';
import {
  computeAutomaticWeatherThresholds,
  evaluateCustomAlerts,
} from './utils/customAlerts';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  safeFormatDateFr,
  sanitizeGeoLocation,
  sanitizeSavedLocations,
} from './utils/safeFormat';
import {
  GLOBAL_ANALYSIS_REFRESH_MS,
  LOCAL_WEATHER_REFRESH_MS,
  SPACE_WEATHER_REFRESH_MS,
  shouldTriggerStaleRefresh,
} from './utils/refreshSchedule';
import { fetchJsonSafe } from './utils/safeJson';

const SAVED_LOCATIONS_KEY = 'meteoscope_locations_v2';
const ACTIVE_LOCATION_KEY = 'meteoscope_active_v2';
const THEME_KEY = 'meteoscope_dark_v1';

function isSameLocation(a: GeoLocation, b: GeoLocation): boolean {
  return (
    Math.abs(a.latitude - b.latitude) < 0.03 &&
    Math.abs(a.longitude - b.longitude) < 0.03
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [analysisSubTab, setAnalysisSubTab] = useState<AnalysisSubTab>('charts');
  const [planetSubTab, setPlanetSubTab] = useState<PlanetSubTab>('global');
  const [detailSection, setDetailSection] = useState<DetailSection>('sounding');
  const [chartPresetId, setChartPresetId] = useState<string>('temp-rain');

  const [savedLocations, setSavedLocations] = useState<GeoLocation[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_LOCATIONS_KEY);
      if (raw) {
        return sanitizeSavedLocations(raw);
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [location, setLocation] = useState<GeoLocation | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_LOCATION_KEY);
      if (raw) {
        return sanitizeGeoLocation(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [bundle, setBundle] = useState<CompleteWeatherBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('metric');
  const [geolocating, setGeolocating] = useState<boolean>(false);
  const [aiOpen, setAiOpen] = useState<boolean>(false);
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [alertsDismissed, setAlertsDismissed] = useState<boolean>(false);

  // Global planetary analysis state (shared between Monde tab and InteractiveMapView events layer)
  const [globalAnalysis, setGlobalAnalysis] = useState<GlobalAnalysisResponse | null>(null);
  const [globalLoading, setGlobalLoading] = useState<boolean>(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [mapFocusTarget, setMapFocusTarget] = useState<MapFocusTarget | null>(null);

  // Dedicated Space Weather state (NOAA SWPC Kp, 72h forecast, solar wind, flares, alerts)
  const [spaceWeather, setSpaceWeather] = useState<SpaceWeatherData | null>(null);
  const [spaceLoading, setSpaceLoading] = useState<boolean>(false);
  const [spaceError, setSpaceError] = useState<string | null>(null);

  // Climate history state (1940->today local ERA5 + 1850->today planetary HadCRUT5/GISTEMP/CO2)
  const [localHistory, setLocalHistory] = useState<LocationClimateHistory | null>(null);
  const [localHistoryLoading, setLocalHistoryLoading] = useState<boolean>(false);
  const [localHistoryError, setLocalHistoryError] = useState<string | null>(null);
  const [globalHistory, setGlobalHistory] = useState<GlobalClimateHistory | null>(null);
  const [globalHistoryLoading, setGlobalHistoryLoading] = useState<boolean>(false);
  const [globalHistoryError, setGlobalHistoryError] = useState<string | null>(null);

  // Onboarding search state (shown ONLY when no location is active yet)
  const [onboardQuery, setOnboardQuery] = useState('');
  const [onboardResults, setOnboardResults] = useState<GeoLocation[]>([]);
  const [onboardSearching, setOnboardSearching] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, String(darkMode));
    } catch {
      // ignore
    }
  }, [darkMode]);

  const persistSavedLocations = useCallback((next: GeoLocation[]) => {
    try {
      localStorage.setItem(SAVED_LOCATIONS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const persistActiveLocation = useCallback((loc: GeoLocation | null) => {
    try {
      if (loc) localStorage.setItem(ACTIVE_LOCATION_KEY, JSON.stringify(loc));
      else localStorage.removeItem(ACTIVE_LOCATION_KEY);
    } catch {
      // ignore
    }
  }, []);

  const lastWeatherFetchedRef = useRef(0);
  const weatherBusyRef = useRef(false);
  const lastGlobalFetchedRef = useRef(0);
  const globalBusyRef = useRef(false);
  const lastSpaceFetchedRef = useRef(0);
  const spaceBusyRef = useRef(false);

  const loadWeather = useCallback(async (target: GeoLocation, options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (silent && weatherBusyRef.current) return;
    weatherBusyRef.current = true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const params = new URLSearchParams({
        lat: String(target.latitude),
        lon: String(target.longitude),
        name: target.name,
        country: target.country || '',
      });
      if (target.admin1) params.set('admin1', target.admin1);
      if (target.elevation !== undefined) params.set('elevation', String(target.elevation));

      const data = await fetchJsonSafe<CompleteWeatherBundle>(
        `/api/weather/complete?${params.toString()}`,
        { fallbackError: 'Impossible de charger les données météorologiques.' }
      );
      const cleanLoc = sanitizeGeoLocation({
        ...data.location,
        isCurrentPosition: target.isCurrentPosition,
      });
      const mergedLocation: GeoLocation = cleanLoc ?? {
        ...target,
        isCurrentPosition: target.isCurrentPosition,
      };
      lastWeatherFetchedRef.current = Date.now();
      setBundle({ ...data, location: mergedLocation });
      setLocation(mergedLocation);
      persistActiveLocation(mergedLocation);
    } catch (err) {
      if (!silent) {
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible de charger les données météorologiques.'
        );
      }
    } finally {
      weatherBusyRef.current = false;
      if (!silent) setLoading(false);
    }
  }, [persistActiveLocation]);

  const handleAddLocation = useCallback(
    (loc: GeoLocation) => {
      const cleanLoc = sanitizeGeoLocation(loc);
      if (!cleanLoc) return;
      setSavedLocations((prev) => {
        const existingIdx = prev.findIndex((item) => isSameLocation(item, cleanLoc));
        let next: GeoLocation[];
        if (existingIdx >= 0) {
          next = prev.map((item, idx) =>
            idx === existingIdx ? { ...item, ...cleanLoc } : item
          );
        } else {
          // Unlimited user locations!
          next = [...prev, cleanLoc];
        }
        persistSavedLocations(next);
        return next;
      });
    },
    [persistSavedLocations]
  );

  const handleSelectLocation = useCallback(
    (loc: GeoLocation, switchToOverview = false) => {
      setLocation(loc);
      setGeoMessage(null);
      persistActiveLocation(loc);
      void loadWeather(loc);
      if (switchToOverview) setActiveTab('overview');
    },
    [loadWeather, persistActiveLocation]
  );

  const handleRemoveLocation = useCallback(
    (target: GeoLocation) => {
      setSavedLocations((prev) => {
        const next = prev.filter((item) => !isSameLocation(item, target));
        persistSavedLocations(next);

        if (location && isSameLocation(location, target)) {
          const fallback = next[0] ?? null;
          setLocation(fallback);
          persistActiveLocation(fallback);
          if (fallback) {
            void loadWeather(fallback);
          } else {
            setBundle(null);
          }
        }
        return next;
      });
    },
    [location, loadWeather, persistSavedLocations, persistActiveLocation]
  );

  const handleGeolocate = useCallback(
    (silentOnError = false) => {
      if (!navigator.geolocation) {
        if (!silentOnError) {
          setGeoMessage('La géolocalisation n’est pas disponible dans ce navigateur. Recherchez votre lieu ci-dessous.');
        }
        return;
      }
      setGeolocating(true);
      setGeoMessage(null);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          let resolved: GeoLocation = {
            name: 'Ma position',
            country: 'GPS local',
            latitude: lat,
            longitude: lon,
            isCurrentPosition: true,
          };

          try {
            const data = await fetchJsonSafe<{ location?: GeoLocation }>(
              `/api/weather/reverse?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
              { retries: 0 }
            );
            if (data.location) {
              resolved = { ...data.location, isCurrentPosition: true };
            }
          } catch {
            // keep default GPS name
          }

          setGeolocating(false);
          handleAddLocation(resolved);
          handleSelectLocation(resolved, false);
        },
        () => {
          setGeolocating(false);
          if (!silentOnError) {
            setGeoMessage(
              'Accès à la position GPS refusé ou indisponible. Recherchez une ville ou cliquez sur la carte pour choisir votre lieu.'
            );
          }
        },
        { timeout: 6500, maximumAge: 300_000 }
      );
    },
    [handleAddLocation, handleSelectLocation]
  );

  const loadGlobalAnalysis = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (silent && globalBusyRef.current) return;
    globalBusyRef.current = true;
    if (!silent) {
      setGlobalLoading(true);
      setGlobalError(null);
    }
    try {
      const data = await fetchJsonSafe<GlobalAnalysisResponse>('/api/weather/global-analysis', {
        fallbackError: "Impossible de charger l'analyse météorologique mondiale.",
      });
      lastGlobalFetchedRef.current = Date.now();
      setGlobalAnalysis(data);
    } catch (err) {
      if (!silent) {
        setGlobalError(
          err instanceof Error
            ? err.message
            : "Impossible de charger l'analyse météorologique mondiale."
        );
      }
    } finally {
      globalBusyRef.current = false;
      if (!silent) setGlobalLoading(false);
    }
  }, []);

  const loadSpaceWeather = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (silent && spaceBusyRef.current) return;
    spaceBusyRef.current = true;
    if (!silent) {
      setSpaceLoading(true);
      setSpaceError(null);
    }
    try {
      const data = await fetchJsonSafe<SpaceWeatherData>('/api/weather/space', {
        fallbackError: 'Impossible de charger la météo spatiale NOAA SWPC.',
      });
      lastSpaceFetchedRef.current = Date.now();
      setSpaceWeather(data);
    } catch (err) {
      if (!silent) {
        setSpaceError(
          err instanceof Error ? err.message : 'Impossible de charger la météo spatiale NOAA SWPC.'
        );
      }
    } finally {
      spaceBusyRef.current = false;
      if (!silent) setSpaceLoading(false);
    }
  }, []);

  // Load global analysis on demand when entering Map or Planète → Monde
  useEffect(() => {
    if (
      ((activeTab === 'planet' && planetSubTab === 'global') || activeTab === 'map') &&
      !globalAnalysis &&
      !globalLoading &&
      !globalError
    ) {
      void loadGlobalAnalysis();
    }
  }, [activeTab, planetSubTab, globalAnalysis, globalLoading, globalError, loadGlobalAnalysis]);

  // Load dedicated Space Weather on demand when entering Planète → Espace or 3D Earth Map
  useEffect(() => {
    if (
      ((activeTab === 'planet' && planetSubTab === 'space') || activeTab === 'map') &&
      !spaceWeather &&
      !spaceLoading &&
      !spaceError
    ) {
      void loadSpaceWeather();
    }
  }, [activeTab, planetSubTab, spaceWeather, spaceLoading, spaceError, loadSpaceWeather]);

  // Visibility-aware silent periodic auto-refresh for live weather, global hazards & space weather (every 5 min)
  useEffect(() => {
    const checkFreshness = () => {
      const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (!isVisible) return;
      const now = Date.now();

      if (
        location &&
        shouldTriggerStaleRefresh(
          lastWeatherFetchedRef.current,
          now,
          LOCAL_WEATHER_REFRESH_MS,
          isVisible,
          weatherBusyRef.current
        )
      ) {
        void loadWeather(location, { silent: true });
      }

      if (
        globalAnalysis &&
        shouldTriggerStaleRefresh(
          lastGlobalFetchedRef.current,
          now,
          GLOBAL_ANALYSIS_REFRESH_MS,
          isVisible,
          globalBusyRef.current
        )
      ) {
        void loadGlobalAnalysis({ silent: true });
      }

      if (
        spaceWeather &&
        shouldTriggerStaleRefresh(
          lastSpaceFetchedRef.current,
          now,
          SPACE_WEATHER_REFRESH_MS,
          isVisible,
          spaceBusyRef.current
        )
      ) {
        void loadSpaceWeather({ silent: true });
      }
    };

    const intervalId = window.setInterval(checkFreshness, 60_000);
    document.addEventListener('visibilitychange', checkFreshness);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', checkFreshness);
    };
  }, [location, globalAnalysis, spaceWeather, loadWeather, loadGlobalAnalysis, loadSpaceWeather]);

  const loadGlobalHistory = useCallback(async () => {
    setGlobalHistoryLoading(true);
    setGlobalHistoryError(null);
    try {
      const data = await fetchJsonSafe<GlobalClimateHistory>('/api/weather/history/global', {
        fallbackError: "Impossible de charger l'historique climatique mondial.",
      });
      setGlobalHistory(data);
    } catch (err) {
      setGlobalHistoryError(
        err instanceof Error ? err.message : "Impossible de charger l'historique climatique mondial."
      );
    } finally {
      setGlobalHistoryLoading(false);
    }
  }, []);

  const loadLocalHistory = useCallback(async (target: GeoLocation) => {
    setLocalHistoryLoading(true);
    setLocalHistoryError(null);
    try {
      const params = new URLSearchParams({
        lat: String(target.latitude),
        lon: String(target.longitude),
        name: target.name,
        country: target.country || '',
      });
      const data = await fetchJsonSafe<LocationClimateHistory>(
        `/api/weather/history/location?${params.toString()}`,
        { fallbackError: "Impossible de charger l'historique climatique de ce lieu." }
      );
      setLocalHistory(data);
    } catch (err) {
      setLocalHistoryError(
        err instanceof Error ? err.message : "Impossible de charger l'historique climatique de ce lieu."
      );
    } finally {
      setLocalHistoryLoading(false);
    }
  }, []);

  // Reset local history error & reload custom alert thresholds whenever active location changes
  const activeLocKey = location
    ? `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`
    : null;
  useEffect(() => {
    setLocalHistoryError(null);
    setAlertsDismissed(false);
  }, [activeLocKey]);

  // 100% automatic seasonal-mean weather & geomagnetic alert thresholds (non-configurable)
  const effectiveAlertThresholds = useMemo(() => {
    return computeAutomaticWeatherThresholds(bundle, location);
  }, [bundle, location]);

  const triggeredAlerts = useMemo(() => {
    if (!bundle || !location) return [];
    return evaluateCustomAlerts(bundle, effectiveAlertThresholds, unitSystem);
  }, [bundle, location, effectiveAlertThresholds, unitSystem]);

  // Load planetary & local climate history on demand when entering Planète → Climat or switching city
  useEffect(() => {
    if (!(activeTab === 'planet' && planetSubTab === 'history')) return;
    if (!globalHistory && !globalHistoryLoading && !globalHistoryError) {
      void loadGlobalHistory();
    }
    if (
      location &&
      (!localHistory || !isSameLocation(localHistory.location, location)) &&
      !localHistoryLoading &&
      !localHistoryError
    ) {
      void loadLocalHistory(location);
    }
  }, [
    activeTab,
    planetSubTab,
    location,
    globalHistory,
    globalHistoryLoading,
    globalHistoryError,
    localHistory,
    localHistoryLoading,
    localHistoryError,
    loadGlobalHistory,
    loadLocalHistory,
  ]);

  // Initial load: load active saved city OR try user's GPS position — NEVER load a random city!
  useEffect(() => {
    if (location) {
      void loadWeather(location);
    } else if (savedLocations.length > 0) {
      const first = savedLocations[0];
      setLocation(first);
      void loadWeather(first);
    } else {
      handleGeolocate(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Onboarding live city search
  useEffect(() => {
    const trimmed = onboardQuery.trim();
    if (trimmed.length < 2) {
      setOnboardResults([]);
      setOnboardSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      setOnboardSearching(true);
      try {
        const data = await fetchJsonSafe<{ results?: GeoLocation[] }>(
          `/api/weather/search?q=${encodeURIComponent(trimmed)}`,
          { retries: 0 }
        );
        setOnboardResults(data.results ?? []);
      } catch {
        setOnboardResults([]);
      } finally {
        setOnboardSearching(false);
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [onboardQuery]);

  const handleAskAi = (prompt: string) => {
    setPendingAiPrompt(prompt);
    setAiOpen(true);
  };

  const handleNavigateDetail = (section: DetailSection) => {
    if (section === 'space') {
      setPlanetSubTab('space');
      setActiveTab('planet');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setDetailSection(section);
    setAnalysisSubTab('details');
    setActiveTab('analysis');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateTab = (
    tab: ActiveTab,
    options?: {
      analysisSub?: AnalysisSubTab;
      planetSub?: PlanetSubTab;
      chartPresetId?: string;
    }
  ) => {
    if (options?.chartPresetId) setChartPresetId(options.chartPresetId);
    if (options?.analysisSub) setAnalysisSubTab(options.analysisSub);
    if (options?.planetSub) setPlanetSubTab(options.planetSub);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isImmersiveOverview = activeTab === 'overview' && Boolean(bundle && location);
  const isMapSpaceChrome = activeTab === 'map';
  const useDarkChrome = isImmersiveOverview || isMapSpaceChrome;

  const analysisSubItems = useMemo(
    () => [
      {
        id: 'charts' as const,
        label: 'Graphiques',
        shortLabel: 'Graphiques',
        meta: '42 variables',
        Icon: LineChart,
      },
      {
        id: 'details' as const,
        label: 'Données expertes',
        shortLabel: 'Détails',
        meta: 'Sondage · Air · Modèles',
        Icon: Layers,
      },
    ],
    []
  );

  const planetSubItems = useMemo(
    () => [
      {
        id: 'global' as const,
        label: 'Monde & Extrêmes',
        shortLabel: 'Monde',
        meta: globalAnalysis ? `${globalAnalysis.events.length} suivis` : undefined,
        Icon: Globe,
      },
      {
        id: 'space' as const,
        label: 'Météo spatiale',
        shortLabel: 'Espace',
        meta:
          spaceWeather?.kpIndex !== null && spaceWeather?.kpIndex !== undefined
            ? `Kp ${spaceWeather.kpIndex.toFixed(1)}`
            : 'NOAA',
        Icon: Orbit,
      },
      {
        id: 'history' as const,
        label: 'Climat 1850–auj.',
        shortLabel: 'Climat',
        meta: 'ERA5 & HadCRUT5',
        Icon: History,
      },
    ],
    [globalAnalysis, spaceWeather?.kpIndex]
  );

  return (
    <div
      id="top"
      className={`min-h-screen flex flex-col relative ${
        isImmersiveOverview
          ? 'bg-transparent text-white'
          : isMapSpaceChrome
            ? 'bg-[#060B16] text-slate-100'
            : 'bg-[#F5F7FA] dark:bg-[#080D1A] text-slate-900 dark:text-slate-100'
      }`}
    >
      {isImmersiveOverview && bundle && (
        <FullScreenWeatherBackdrop bundle={bundle} today={bundle.daily[0]} />
      )}

      <TopBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0 });
        }}
        onToggleAi={() => setAiOpen((v) => !v)}
        aiOpen={aiOpen}
        immersive={useDarkChrome}
      />

      <LocationToolbar
        currentLocation={location}
        savedLocations={savedLocations}
        onSelectLocation={(loc) => handleSelectLocation(loc, false)}
        onAddLocation={handleAddLocation}
        onRemoveLocation={handleRemoveLocation}
        onGeolocate={() => handleGeolocate(false)}
        geolocating={geolocating}
        onRefresh={() => {
          if (location) void loadWeather(location);
        }}
        refreshing={loading}
        unitSystem={unitSystem}
        onUnitChange={setUnitSystem}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        immersive={useDarkChrome}
        compact={activeTab === 'map'}
      />

      <main
        className={`relative z-10 flex-1 w-full mx-auto ${
          isImmersiveOverview
            ? 'max-w-[1280px] px-3.5 sm:px-6 pt-2 pb-6'
            : activeTab === 'map'
              ? 'max-w-[1480px] px-2.5 sm:px-5 pt-2.5 pb-4'
              : 'max-w-[1360px] px-3.5 sm:px-6 py-4 sm:py-8'
        }`}
      >
        {location && bundle && triggeredAlerts.length > 0 && !alertsDismissed && (
          <CustomAlertsBanner
            locationName={location.name}
            alerts={triggeredAlerts}
            onDismiss={() => setAlertsDismissed(true)}
          />
        )}
        {error && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200 flex items-center justify-between gap-4"
          >
            <span>{error}</span>
            {location && (
              <button
                type="button"
                onClick={() => void loadWeather(location)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-700 text-white hover:bg-rose-800 whitespace-nowrap cursor-pointer"
              >
                Réessayer
              </button>
            )}
          </div>
        )}

        {geoMessage && (
          <div
            role="status"
            className="mb-6 p-4 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sm text-sky-900 dark:text-sky-200"
          >
            {geoMessage}
          </div>
        )}

        {/* Map and Planète (Monde, Espace, Climat) work immediately even before selecting a personal city */}
        <ErrorBoundary resetKey={`${activeTab}-${analysisSubTab}-${planetSubTab}-${activeLocKey ?? 'none'}`}>
        {activeTab === 'map' ? (
          <InteractiveMapView
            location={location}
            unit={unitSystem}
            darkMode={darkMode}
            globalAnalysis={globalAnalysis}
            spaceWeather={spaceWeather ?? globalAnalysis?.spaceWeather ?? bundle?.spaceWeather ?? null}
            bundleCloudCoverPct={bundle?.current.cloudCover ?? null}
            bundleUvIndex={bundle?.hourly?.[0]?.uvIndex ?? null}
            focusTarget={mapFocusTarget}
            onClearFocusTarget={() => setMapFocusTarget(null)}
            onSelectLocation={(loc, switchToOverview) => handleSelectLocation(loc, switchToOverview)}
            onAddLocation={handleAddLocation}
            onOpenSpaceTab={() => handleNavigateTab('planet', { planetSub: 'space' })}
            onAskAi={handleAskAi}
          />
        ) : activeTab === 'planet' ? (
          <div>
            <SubViewTabs
              ariaLabel="Sections planétaires et spatiales"
              items={planetSubItems}
              activeId={planetSubTab}
              onChange={(next) => {
                setPlanetSubTab(next);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              testId="planet-subtabs"
            />
            {planetSubTab === 'global' && (
              <div key="planet-global" className="animate-view-enter">
                <GlobalAnalysisView
                  data={globalAnalysis}
                  loading={globalLoading}
                  error={globalError}
                  unit={unitSystem}
                  onRefresh={() => void loadGlobalAnalysis()}
                  onLocateOnMap={(lat, lon, zoom, label) => {
                    setMapFocusTarget({ lat, lon, zoom, label });
                    setActiveTab('map');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onInspectLocation={(loc) => {
                    handleSelectLocation(loc, true);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenSpaceWeather={() => {
                    setPlanetSubTab('space');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onAskAi={handleAskAi}
                />
              </div>
            )}
            {planetSubTab === 'space' && (
              <div key="planet-space" className="animate-view-enter">
                <SpaceWeatherView
                  data={spaceWeather ?? globalAnalysis?.spaceWeather ?? bundle?.spaceWeather ?? null}
                  loading={spaceLoading}
                  error={spaceError}
                  location={location}
                  darkMode={darkMode}
                  onRefresh={() => void loadSpaceWeather()}
                  onAskAi={handleAskAi}
                  onOpenGlobeTarget={(lat, lon, zoom, label) => {
                    setMapFocusTarget({ lat, lon, zoom, label });
                    setActiveTab('map');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              </div>
            )}
            {planetSubTab === 'history' && (
              <div key="planet-history" className="animate-view-enter">
                <ClimateHistoryView
                  location={location}
                  savedLocations={savedLocations}
                  localHistory={localHistory}
                  localLoading={localHistoryLoading}
                  localError={localHistoryError}
                  globalHistory={globalHistory}
                  globalLoading={globalHistoryLoading}
                  globalError={globalHistoryError}
                  unit={unitSystem}
                  darkMode={darkMode}
                  onRefreshLocal={() => {
                    if (location) void loadLocalHistory(location);
                  }}
                  onRefreshGlobal={() => void loadGlobalHistory()}
                  onAddLocation={handleAddLocation}
                  onAskAi={handleAskAi}
                />
              </div>
            )}
          </div>
        ) : !location ? (
          /* Clean Atmospheric Zero-Random-Cities Onboarding View */
          <section
            aria-label="Choisir votre première position"
            className="animate-view-enter max-w-2xl mx-auto my-3 sm:my-10 overflow-hidden bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-sm"
          >
            <div className="relative overflow-hidden bg-gradient-to-br from-[#071327] via-[#0F264A] to-[#0C3554] px-5 py-6 sm:px-8 sm:py-8 text-white">
              <div
                aria-hidden="true"
                className="animate-aurora-ribbon pointer-events-none absolute -top-16 right-0 w-72 h-48 rounded-full blur-3xl bg-sky-400/25"
              />
              <div className="relative space-y-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
                  Choisissez votre position ou explorez la planète
                </h1>
                <p className="text-xs sm:text-sm text-sky-100/80 leading-relaxed max-w-xl">
                  Aucune ville aléatoire n’est imposée. Localisez-vous, recherchez n’importe quelle commune, ou ouvrez directement le globe 3D, le suivi mondial, la météo spatiale et les archives climatiques depuis 1850.
                </p>
              </div>

              <div className="relative mt-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleGeolocate(false)}
                  disabled={geolocating}
                  className="touch-press h-11 px-5 rounded-xl bg-white text-slate-950 hover:bg-sky-50 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-60"
                >
                  <Crosshair className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
                  <span>{geolocating ? 'Localisation GPS en cours...' : 'Utiliser ma position GPS'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('map')}
                  className="touch-press h-11 px-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-sm font-medium inline-flex items-center justify-center gap-2 backdrop-blur-sm cursor-pointer whitespace-nowrap"
                >
                  <MapIcon className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                  <span>Ouvrir le Globe 3D</span>
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-8 space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="onboarding-city-search"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Rechercher une ville, un village ou une station météo :
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="onboarding-city-search"
                    type="text"
                    value={onboardQuery}
                    onChange={(e) => setOnboardQuery(e.target.value)}
                    placeholder="Tapez le nom de votre ville..."
                    className="w-full h-11 pl-10 pr-4 text-base sm:text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600 transition-shadow"
                  />
                </div>

                {onboardSearching && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">Recherche en cours...</p>
                )}

                {onboardResults.length > 0 && (
                  <ul className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden mt-2 animate-card-enter">
                    {onboardResults.map((item, idx) => (
                      <li key={`${item.latitude}-${item.longitude}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => {
                            handleAddLocation(item);
                            handleSelectLocation(item, true);
                            setOnboardQuery('');
                            setOnboardResults([]);
                          }}
                          className="touch-press w-full text-left px-4 py-3 min-h-[48px] hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {item.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {[item.admin1, item.country].filter(Boolean).join(' · ')}
                              {item.elevation !== undefined ? ` · Alt. ${Math.round(item.elevation)} m` : ''}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 shrink-0">
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ajouter</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleNavigateTab('planet', { planetSub: 'global' })}
                  className="card-hover-lift touch-press p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:border-sky-300 dark:hover:border-sky-700 text-left flex items-center gap-3 cursor-pointer"
                >
                  <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      Monde & Extrêmes
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Cyclones, volcans, records
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleNavigateTab('planet', { planetSub: 'space' })}
                  className="card-hover-lift touch-press p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:border-emerald-300 dark:hover:border-emerald-700 text-left flex items-center gap-3 cursor-pointer"
                >
                  <Orbit className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      Météo spatiale
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Indice Kp, vent solaire
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleNavigateTab('planet', { planetSub: 'history' })}
                  className="card-hover-lift touch-press p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:border-sky-300 dark:hover:border-sky-700 text-left flex items-center gap-3 cursor-pointer"
                >
                  <History className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      Climat 1850–auj.
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Archives ERA5 & CO₂
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </section>
        ) : loading && !bundle ? (
          <div className="space-y-5" aria-label="Chargement des données météorologiques">
            <div className="skeleton-shimmer h-44 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800" />
            <div className="skeleton-shimmer h-36 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="skeleton-shimmer lg:col-span-5 h-80 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800" />
              <div className="lg:col-span-7 grid grid-cols-2 gap-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="skeleton-shimmer h-36 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800"
                  />
                ))}
              </div>
            </div>
          </div>
        ) : bundle ? (
          <>
            {activeTab === 'overview' && (
              <OverviewView
                bundle={bundle}
                unit={unitSystem}
                onNavigateDetail={handleNavigateDetail}
                onNavigateTab={handleNavigateTab}
                onAskAi={handleAskAi}
              />
            )}

            {activeTab === 'analysis' && (
              <div>
                <SubViewTabs
                  ariaLabel="Sections d'analyse locale"
                  items={analysisSubItems}
                  activeId={analysisSubTab}
                  onChange={(next) => {
                    setAnalysisSubTab(next);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  testId="analysis-subtabs"
                />
                {analysisSubTab === 'charts' ? (
                  <div key="analysis-charts" className="animate-view-enter">
                    <CustomChartsView
                      bundle={bundle}
                      unit={unitSystem}
                      initialPresetId={chartPresetId}
                      darkMode={darkMode}
                      onAskAi={handleAskAi}
                    />
                  </div>
                ) : (
                  <div key="analysis-details" className="animate-view-enter">
                    <DetailsExplorerView
                      bundle={bundle}
                      unit={unitSystem}
                      activeSection={detailSection === 'space' ? 'sounding' : detailSection}
                      onSelectSection={setDetailSection}
                      onOpenMap={() => setActiveTab('map')}
                      onSelectLocation={(loc) => handleSelectLocation(loc, false)}
                      onAskAi={handleAskAi}
                    />
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
        </ErrorBoundary>
      </main>

      <footer
        className={`relative z-10 border-t mt-6 sm:mt-8 pb-20 md:pb-0 ${
          useDarkChrome
            ? 'border-white/10 bg-[#060B16]/85 backdrop-blur-md text-slate-400'
            : 'border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#080D1A]/80 text-slate-500 dark:text-slate-400'
        }`}
      >
        <div className="max-w-[1360px] mx-auto px-3.5 sm:px-6 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-center sm:text-left">
          <span>
            MétéoScope · MET Norway · Open-Meteo · USGS · NOAA SWPC · NASA
          </span>
          <span className="font-mono tabular-nums">
            {bundle?.fetchedAt
              ? safeFormatDateFr(bundle.fetchedAt, { hour: '2-digit', minute: '2-digit' }, '—')
              : ''}
          </span>
        </div>
      </footer>

      <MobileBottomNav
        activeTab={activeTab}
        immersive={useDarkChrome}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0 });
        }}
      />

      <AiAssistantDrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        bundle={bundle}
        unit={unitSystem}
        pendingPrompt={pendingAiPrompt}
        onClearPendingPrompt={() => setPendingAiPrompt(null)}
      />
    </div>
  );
}
