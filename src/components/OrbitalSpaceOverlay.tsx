import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Cloud,
  Compass,
  Crosshair,
  Flame,
  Orbit,
  Radio,
  Satellite,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import type { GeoLocation, SpaceWeatherData } from '../types/weather';
import { computeAuroraOvalMinLatitude, estimateAuroraVisibility } from '../utils/globalMath';
import {
  computePersonalEarthSpaceImpact,
  type OrbitalSpaceTopic,
  type SpaceGlobePointProperties,
} from '../utils/orbitalSpace';
import { SpaceLiveDiagram } from './SpaceLiveDiagram';

interface OrbitalSpaceOverlayProps {
  spaceWeather: SpaceWeatherData | null;
  location: GeoLocation | null;
  fallbackCenter: { lat: number; lon: number };
  localCloudCoverPct: number | null;
  localUvIndex: number | null;
  orbitalFactor: number;
  isOrbitalMode: boolean;
  hasPlaybackBar: boolean;
  liveAnimationsEnabled?: boolean;
  showMagnetosphere?: boolean;
  activeTopic: OrbitalSpaceTopic | null;
  selectedSpacePoint?: SpaceGlobePointProperties | null;
  onSelectTopic: (topic: OrbitalSpaceTopic | null) => void;
  onClearSelectedPoint?: () => void;
  onFlyToGlobeCoords?: (lat: number, lon: number, zoom: number, title: string, subtitle?: string) => void;
  onStartGuidedTour?: () => void;
  onOpenSpaceTab?: () => void;
  onAskAi?: (prompt: string) => void;
}

function getKpAccent(kp: number): { text: string; bar: string; stroke: string } {
  if (kp >= 6) return { text: 'text-fuchsia-300', bar: '#c026d3', stroke: 'rgba(217, 70, 239, 0.55)' };
  if (kp >= 5) return { text: 'text-orange-300', bar: '#f97316', stroke: 'rgba(249, 115, 22, 0.52)' };
  if (kp >= 4) return { text: 'text-amber-300', bar: '#f59e0b', stroke: 'rgba(245, 158, 11, 0.45)' };
  return { text: 'text-emerald-300', bar: '#10b981', stroke: 'rgba(52, 211, 153, 0.45)' };
}

function formatUtcCompact(raw?: string | null): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return raw.slice(0, 16);
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

const REFERENCE_AURORA_SPOTS = [
  { name: 'Tromsø · Laponie', lat: 69.6, lon: 18.95 },
  { name: 'Reykjavik · Islande', lat: 64.14, lon: -21.94 },
  { name: 'Édimbourg · Écosse', lat: 55.95, lon: -3.19 },
  { name: 'Paris · France', lat: 48.86, lon: 2.35 },
];

export function OrbitalSpaceOverlay({
  spaceWeather,
  location,
  fallbackCenter,
  localCloudCoverPct,
  localUvIndex,
  isOrbitalMode,
  hasPlaybackBar,
  activeTopic,
  selectedSpacePoint,
  onSelectTopic,
  onClearSelectedPoint,
  onFlyToGlobeCoords,
  onStartGuidedTour,
  onOpenSpaceTab,
  onAskAi,
}: OrbitalSpaceOverlayProps) {
  const [hudMinimized, setHudMinimized] = useState<boolean>(true);

  const kp = spaceWeather?.kpIndex ?? 1.5;
  const accent = getKpAccent(kp);
  const windKms = spaceWeather?.solarWindSpeedKms ?? null;
  const bzNt = spaceWeather?.bzGsmNt ?? null;
  const ovalLat = spaceWeather?.auroraOvalLatitudeDeg ?? computeAuroraOvalMinLatitude(kp);
  const latestFlare = spaceWeather?.latestFlares?.[0] ?? null;
  const asteroids = spaceWeather?.nearEarthAsteroids ?? [];
  const fireballs = spaceWeather?.fireballs ?? [];
  const meteorShowers = spaceWeather?.meteorShowers ?? [];
  const cmeEvents = spaceWeather?.cmeEvents ?? [];
  const iss = spaceWeather?.iss ?? null;

  const personalImpact = useMemo(
    () =>
      computePersonalEarthSpaceImpact(
        spaceWeather,
        location,
        fallbackCenter,
        localCloudCoverPct,
        localUvIndex
      ),
    [spaceWeather, location, fallbackCenter, localCloudCoverPct, localUvIndex]
  );

  useEffect(() => {
    if (!activeTopic) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClearSelectedPoint?.();
        onSelectTopic(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTopic, onSelectTopic, onClearSelectedPoint]);

  const closestNeo = asteroids[0] ?? null;

  const handleFlyFromDrawer = (lat: number, lon: number, zoom: number, title: string, subtitle?: string) => {
    onClearSelectedPoint?.();
    onSelectTopic(null);
    onFlyToGlobeCoords?.(lat, lon, zoom, title, subtitle);
  };

  return (
    <>
      {/* 3D planet-anchored solar wind particles & magnetosphere render natively in WebGL2 (volumetric-space-3d) */}

      {/* Ultra-Clean Collapsible Space HUD (collapsed by default so Earth stays full-visual!) */}
      {isOrbitalMode && (
        <div
          data-testid="orbital-space-hud"
          className={`absolute left-2.5 sm:left-3 z-20 rounded-xl bg-[#050b18]/90 border border-white/14 shadow-xl text-white transition-all duration-200 ${
            hudMinimized
              ? 'px-2 py-1.5 w-auto max-w-[calc(100%-24px)]'
              : 'right-2.5 sm:right-auto sm:w-[540px] sm:max-w-[calc(100%-24px)] px-2.5 py-2 sm:px-3 sm:py-2.5'
          } ${
            hasPlaybackBar ? 'bottom-[110px] sm:bottom-[94px]' : 'bottom-12'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setHudMinimized((m) => !m)}
              aria-expanded={!hudMinimized}
              aria-label={hudMinimized ? 'Ouvrir les détails spatiaux' : 'Réduire les détails spatiaux'}
              className="flex items-center gap-1.5 min-w-0 cursor-pointer text-left"
            >
              <Orbit className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-semibold tracking-tight text-white shrink-0 whitespace-nowrap">
                Espace
              </span>
              <span className="text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                · {asteroids.length} · Kp {kp.toFixed(1)}
              </span>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {!hudMinimized && onStartGuidedTour && (
                <button
                  type="button"
                  onClick={onStartGuidedTour}
                  data-testid="hud-guided-tour-btn"
                  className="min-h-[26px] px-2 py-0.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[10px] font-semibold text-sky-200 whitespace-nowrap cursor-pointer"
                >
                  Visite 3D
                </button>
              )}
              {!hudMinimized && (
                <button
                  type="button"
                  onClick={() => onSelectTopic('personal_impact')}
                  data-testid="open-personal-earth-impact-btn"
                  className="min-h-[26px] px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-[10px] font-semibold text-emerald-200 whitespace-nowrap cursor-pointer"
                >
                  Impact sol
                </button>
              )}
              <button
                type="button"
                onClick={() => setHudMinimized((m) => !m)}
                aria-expanded={!hudMinimized}
                aria-label={hudMinimized ? 'Déplier la barre spatiale' : 'Réduire la barre spatiale'}
                className="w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                {hudMinimized ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {!hudMinimized && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-2 mt-1.5 border-t border-white/10">
              {/* Tile 1: Personal Impact on Earth */}
              <button
                type="button"
                onClick={() => onSelectTopic('personal_impact')}
                data-testid="orbital-space-kpi-personal"
                className="col-span-2 sm:col-span-1 text-left rounded-lg bg-emerald-500/[0.09] hover:bg-emerald-500/[0.18] border border-emerald-400/30 hover:border-emerald-400/60 px-2 py-1.5 transition-colors cursor-pointer min-w-0"
              >
                <span className="text-[9px] sm:text-[10px] text-emerald-200 block truncate">
                  Sur Terre ({personalImpact.referenceName})
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-white block truncate">
                  {personalImpact.skyObservation.cloudCoverPct !== null
                    ? `Nuages ${personalImpact.skyObservation.cloudCoverPct}%`
                    : 'GPS & Sol OK'}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-300 block truncate">
                  {personalImpact.issProximity.inFootprintNow
                    ? 'ISS visible horizon !'
                    : `0 risque · Aurore ${personalImpact.skyObservation.auroraProbabilityPct}%`}
                </span>
              </button>

              {/* Tile 2: Near-Earth Asteroids */}
              <button
                type="button"
                onClick={() => onSelectTopic('asteroids')}
                data-testid="orbital-space-kpi-asteroids"
                className="text-left rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-amber-400/50 px-2 py-1.5 transition-colors cursor-pointer min-w-0"
              >
                <span className="text-[9px] sm:text-[10px] text-slate-400 block truncate">
                  Astéroïdes
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-amber-300 block truncate">
                  {closestNeo ? `${closestNeo.distanceLd.toFixed(1)} DL` : `${asteroids.length} suivis`}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-300 block truncate">
                  {asteroids.length} géocroiseurs
                </span>
              </button>

              {/* Tile 3: Auroras */}
              <button
                type="button"
                onClick={() => onSelectTopic('aurora')}
                data-testid="orbital-space-kpi-aurora"
                className="text-left rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-emerald-400/45 px-2 py-1.5 transition-colors cursor-pointer min-w-0"
              >
                <span className="text-[9px] sm:text-[10px] text-slate-400 block truncate">
                  Aurores N/S
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-emerald-300 block truncate">
                  ~{ovalLat}° lat.
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-300 block truncate">
                  Chez vous {personalImpact.skyObservation.auroraProbabilityPct}%
                </span>
              </button>

              {/* Tile 4: ISS & Bolides */}
              <button
                type="button"
                onClick={() => onSelectTopic('iss_bolides')}
                data-testid="orbital-space-kpi-iss"
                className="text-left rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-sky-400/45 px-2 py-1.5 transition-colors cursor-pointer min-w-0"
              >
                <span className="text-[9px] sm:text-[10px] text-slate-400 block truncate">
                  ISS & Bolides
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-sky-300 block truncate">
                  {personalImpact.issProximity.distanceKm !== null
                    ? `${personalImpact.issProximity.distanceKm.toLocaleString('fr-FR')} km`
                    : 'ISS 418 km'}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-300 block truncate">
                  {fireballs.length} bolides · {meteorShowers[0]?.name ?? 'Météores'}
                </span>
              </button>

              {/* Tile 5: Solar Wind & Kp */}
              <button
                type="button"
                onClick={() => onSelectTopic('geomagnetic')}
                data-testid="orbital-space-kpi-kp"
                className="text-left rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-fuchsia-400/45 px-2 py-1.5 transition-colors cursor-pointer min-w-0"
              >
                <span className="text-[9px] sm:text-[10px] text-slate-400 block truncate">
                  Soleil & Kp
                </span>
                <span className={`text-xs font-bold font-mono tabular-nums block truncate ${accent.text}`}>
                  Kp {kp.toFixed(1)} · {spaceWeather?.geomagneticScale ?? 'G0'}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-300 block truncate">
                  {windKms !== null ? `${windKms} km/s` : latestFlare?.classType ?? 'R0'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. Portaled Globe Space & Personal Earth-Impact Drawer */}
      {activeTopic &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-slate-950/70"
            role="dialog"
            aria-modal="true"
            aria-label="Catalogue spatial complet et impacts sur Terre"
            data-testid="orbital-space-detail-drawer"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onClearSelectedPoint?.();
                onSelectTopic(null);
              }
            }}
          >
            <div className="w-full sm:max-w-xl h-[90dvh] sm:h-full rounded-t-3xl sm:rounded-none bg-[#070B16] text-slate-100 border-t sm:border-t-0 sm:border-l border-slate-800 shadow-2xl overflow-hidden flex flex-col">
              <div
                aria-hidden="true"
                className="sm:hidden w-10 h-1 rounded-full bg-slate-700 mx-auto mt-2.5 shrink-0"
              />

              {/* Header */}
              <div className="bg-[#070B16]/95 backdrop-blur-md border-b border-slate-800 px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3 shrink-0">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-300">
                    <Orbit className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Globe 3D · NASA CNEOS · NOAA SWPC · Orbite ISS
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                    {activeTopic === 'personal_impact'
                      ? `Ce que l’espace fait pour vous (${personalImpact.referenceName})`
                      : activeTopic === 'asteroids'
                        ? 'Astéroïdes géocroiseurs proches (NASA JPL CNEOS)'
                        : activeTopic === 'aurora'
                          ? 'Aurores boréales, australes & couverture nuageuse'
                          : activeTopic === 'iss_bolides'
                            ? 'Station ISS en direct, Bolides & Étoiles filantes'
                            : activeTopic === 'flares'
                              ? 'Éruptions solaires GOES, Éjections CME & Radio HF'
                              : 'Magnétosphère, Indice Kp, Vent solaire & Anomalie SAA'}
                  </h2>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400">
                    Position évaluée : {personalImpact.referenceCoordsLabel}
                    {spaceWeather?.observedAt ? ` · ${formatUtcCompact(spaceWeather.observedAt)} UTC` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClearSelectedPoint?.();
                    onSelectTopic(null);
                  }}
                  aria-label="Fermer le panneau spatial"
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Topic Switcher Tabs */}
              <div className="px-4 sm:px-5 py-2.5 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto flex-nowrap no-scrollbar shrink-0">
                {(
                  [
                    { id: 'personal_impact', label: 'Pour moi sur Terre' },
                    { id: 'asteroids', label: `Astéroïdes (${asteroids.length})` },
                    { id: 'aurora', label: 'Aurores & Nuages' },
                    { id: 'iss_bolides', label: 'ISS & Bolides' },
                    { id: 'geomagnetic', label: 'Kp, Vent & SAA' },
                    { id: 'flares', label: 'Soleil & CME' },
                  ] as Array<{ id: OrbitalSpaceTopic; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectTopic(tab.id)}
                    aria-pressed={activeTopic === tab.id}
                    className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeTopic === tab.id
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Body */}
              <div className="p-4 sm:p-5 space-y-5 flex-1 overflow-y-auto min-h-0">
                {/* Highlighted Clicked Point on the 3D Globe (if opened by clicking a marker on Earth/Orbit) */}
                {selectedSpacePoint && (
                  <section className="rounded-xl bg-sky-950/40 border border-sky-500/40 p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[11px] font-mono text-sky-300">
                          Objet sélectionné sur le globe 3D
                        </p>
                        <h3 className="text-sm font-bold text-white">{selectedSpacePoint.title}</h3>
                        <p className="text-xs font-mono tabular-nums text-slate-300">
                          {selectedSpacePoint.subtitle}
                        </p>
                      </div>
                      {onFlyToGlobeCoords && (
                        <button
                          type="button"
                          onClick={() =>
                            handleFlyFromDrawer(
                              selectedSpacePoint.lat,
                              selectedSpacePoint.lon,
                              2.6,
                              selectedSpacePoint.title,
                              selectedSpacePoint.subtitle
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
                        >
                          <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Centrer</span>
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{selectedSpacePoint.detail}</p>
                  </section>
                )}

                {/* TAB 1: CE QUE ÇA FAIT POUR MOI SUR TERRE */}
                {activeTopic === 'personal_impact' && (
                  <div className="space-y-4">
                    <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Bilan direct à votre position ({personalImpact.referenceName})</span>
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-400">
                          Kp {kp.toFixed(1)} · {spaceWeather?.geomagneticScale ?? 'G0'}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-white leading-relaxed">
                        {personalImpact.overallHeadline}
                      </p>
                    </section>

                    {/* Live Animated Sun-Magnetosphere-Earth-ISS-Asteroids Schematic */}
                    <SpaceLiveDiagram
                      data={spaceWeather}
                      cloudCoverPct={personalImpact.skyObservation.cloudCoverPct}
                      locationName={personalImpact.referenceName}
                      onFocusOnGlobe={handleFlyFromDrawer}
                    />

                    {/* Observation du ciel : Aurores + Nuages locaux + ISS + Étoiles filantes */}
                    <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                          <Cloud className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                          <span>Votre ciel ce soir : Aurores, Nuages & Passages orbitaux</span>
                        </h3>
                        {personalImpact.skyObservation.cloudCoverPct !== null && (
                          <span className="text-xs font-mono tabular-nums text-sky-300">
                            Nuages locaux : {personalImpact.skyObservation.cloudCoverPct} %
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">
                        {personalImpact.skyObservation.verdict}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 space-y-1">
                          <span className="text-[11px] text-slate-400 block">
                            Station Spatiale Internationale (ISS)
                          </span>
                          <span className="text-sm font-bold font-mono tabular-nums text-sky-300 block">
                            {personalImpact.issProximity.distanceKm !== null
                              ? `À ${personalImpact.issProximity.distanceKm.toLocaleString('fr-FR')} km de vous`
                              : 'En orbite à 418 km'}
                          </span>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            {personalImpact.issProximity.verdict}
                          </p>
                          {iss && onFlyToGlobeCoords && (
                            <button
                              type="button"
                              onClick={() =>
                                handleFlyFromDrawer(
                                  iss.latitude,
                                  iss.longitude,
                                  2.5,
                                  'Station Spatiale Internationale (ISS)',
                                  `Alt. ${iss.altitudeKm} km · ${iss.velocityKmh.toLocaleString('fr-FR')} km/h`
                                )
                              }
                              className="mt-1.5 text-[11px] font-medium text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3" aria-hidden="true" />
                              <span>Voir l’ISS sur le globe 3D</span>
                            </button>
                          )}
                        </div>

                        <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 space-y-1">
                          <span className="text-[11px] text-slate-400 block">
                            Sécurité Astéroïdes & Bolides
                          </span>
                          <span className="text-sm font-bold font-mono tabular-nums text-amber-300 block">
                            {personalImpact.asteroidSafety.closestDistanceLd !== null
                              ? `Plus proche : ${personalImpact.asteroidSafety.closestDistanceLd.toFixed(2)} DL`
                              : '0 risque d’impact'}
                          </span>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            {personalImpact.asteroidSafety.verdict}
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800">
                        {personalImpact.meteorsAndBolides.verdict}
                      </p>
                    </section>

                    {/* 4 Concrete Daily-Life Impact Cards */}
                    <section className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-white">
                        Effets concrets sur vos technologies et votre santé au sol
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {personalImpact.dailyTechImpacts.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white">{item.domain}</span>
                              <span
                                className={`text-[11px] font-mono tabular-nums ${
                                  item.tone === 'alert'
                                    ? 'text-rose-300'
                                    : item.tone === 'caution'
                                      ? 'text-amber-300'
                                      : 'text-emerald-300'
                                }`}
                              >
                                {item.tone === 'alert'
                                  ? `▲ ${item.statusLabel}`
                                  : item.tone === 'caution'
                                    ? `● ${item.statusLabel}`
                                    : `● ${item.statusLabel}`}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300 leading-relaxed">{item.detail}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                )}

                {/* TAB 2: ASTÉROÏDES GÉOCROISEURS (NASA JPL CNEOS) */}
                {activeTopic === 'asteroids' && (
                  <div className="space-y-4">
                    <section className="rounded-xl bg-slate-900/80 border border-slate-800 p-4 space-y-1.5">
                      <h3 className="text-xs font-semibold text-amber-300">
                        Approches planétaires suivies en direct (NASA JPL CNEOS)
                      </h3>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        1 distance lunaire (1 DL = 384 400 km) correspond à la distance Terre–Lune. Chaque astéroïde ci-dessous est projeté directement sur le globe 3D avec son arc de survol.
                      </p>
                    </section>

                    <div className="space-y-2.5">
                      {asteroids.map((neo) => (
                        <div
                          key={neo.id}
                          className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-sm font-bold text-white">{neo.name}</span>
                              <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                              <span
                                className={`text-xs font-mono tabular-nums ${
                                  neo.isPotentiallyHazardous ? 'text-rose-300' : 'text-emerald-300'
                                }`}
                              >
                                {neo.isPotentiallyHazardous
                                  ? '▲ Surveillance PHA (sans collision)'
                                  : '● Survol sûr'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-slate-300">
                              <span className="text-amber-300 font-semibold">
                                {neo.distanceLd.toFixed(2)} DL ({neo.distanceKm.toLocaleString('fr-FR')} km)
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Diamètre ~{neo.estimatedDiameterM} m</span>
                              <span aria-hidden="true">·</span>
                              <span>{neo.velocityKms} km/s</span>
                            </div>
                            <p className="text-[11px] font-mono text-slate-400">
                              Approche maximale : {formatUtcCompact(neo.closeApproachUtc)} UTC · Zénith {neo.subEarthLat.toFixed(1)}°, {neo.subEarthLon.toFixed(1)}°
                            </p>
                          </div>

                          {onFlyToGlobeCoords && (
                            <button
                              type="button"
                              onClick={() =>
                                handleFlyFromDrawer(
                                  neo.subEarthLat,
                                  neo.subEarthLon,
                                  2.3,
                                  `Astéroïde ${neo.name}`,
                                  `${neo.distanceLd.toFixed(2)} DL · ~${neo.estimatedDiameterM} m · ${neo.velocityKms} km/s`
                                )
                              }
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-medium text-amber-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
                            >
                              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Voir sur le globe</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* TAB 3: AURORES & NUAGES */}
                {activeTopic === 'aurora' && (
                  <div className="space-y-4">
                    <section className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                          <Compass className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          <span>Ovale auroral Nord & Sud (~{ovalLat}° de latitude)</span>
                        </h3>
                        {onFlyToGlobeCoords && (
                          <button
                            type="button"
                            onClick={() =>
                              handleFlyFromDrawer(
                                66,
                                14,
                                1.65,
                                `Ovale d'aurores boréales · Kp ${kp.toFixed(1)}`,
                                `Ligne d'horizon active vers ~${Math.max(32, ovalLat - 7.5).toFixed(0)}° N`
                              )
                            }
                            className="text-xs font-medium text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Voir l’ovale 3D</span>
                          </button>
                        )}
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">
                        Sur le globe 3D, le ruban vert/magenta montre la zone où les aurores brillent au zénith, et la <strong>ligne pointillée équatoriale</strong> indique la limite depuis laquelle la lueur aurorale est visible bas sur l’horizon sous un ciel sans nuages.
                      </p>

                      <div className="rounded-lg bg-emerald-950/45 border border-emerald-500/35 p-3 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-emerald-200">
                            {personalImpact.referenceName} ({personalImpact.referenceCoordsLabel})
                          </span>
                          <span className="font-mono tabular-nums font-bold text-emerald-300">
                            {personalImpact.skyObservation.auroraProbabilityPct} % · {personalImpact.skyObservation.auroraLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          {personalImpact.skyObservation.verdict}
                        </p>
                      </div>

                      <div className="space-y-2.5 pt-1">
                        {REFERENCE_AURORA_SPOTS.map((spot) => {
                          const est = estimateAuroraVisibility(spaceWeather?.kpIndex ?? 1.5, spot.lat, bzNt);
                          return (
                            <div key={spot.name} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleFlyFromDrawer(
                                      spot.lat,
                                      spot.lon,
                                      3.4,
                                      spot.name,
                                      `Probabilité d'aurore : ${est.probabilityPct}% (${est.label})`
                                    )
                                  }
                                  className="text-slate-200 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span>{spot.name}</span>
                                  <Crosshair className="w-3 h-3 text-slate-500" aria-hidden="true" />
                                </button>
                                <span className="font-mono tabular-nums text-slate-300">
                                  {est.probabilityPct}% · {est.label}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-400"
                                  style={{ width: `${Math.max(3, est.probabilityPct)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  </div>
                )}

                {/* TAB 4: ISS EN DIRECT, BOLIDES & ÉTOILES FILANTES */}
                {activeTopic === 'iss_bolides' && (
                  <div className="space-y-4">
                    {/* ISS Live Card */}
                    {iss && (
                      <section className="rounded-xl bg-slate-900/80 border border-slate-800 p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <h3 className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                              <Satellite className="w-4 h-4 text-sky-400" aria-hidden="true" />
                              <span>Station Spatiale Internationale (ISS)</span>
                            </h3>
                            <p className="text-xs font-mono tabular-nums text-sky-300">
                              Position live : {iss.latitude.toFixed(2)}°, {iss.longitude.toFixed(2)}° · Alt. {iss.altitudeKm} km · {iss.velocityKmh.toLocaleString('fr-FR')} km/h
                            </p>
                          </div>
                          {onFlyToGlobeCoords && (
                            <button
                              type="button"
                              onClick={() =>
                                handleFlyFromDrawer(
                                  iss.latitude,
                                  iss.longitude,
                                  2.5,
                                  'Station Spatiale Internationale (ISS)',
                                  `Alt. ${iss.altitudeKm} km · ${iss.velocityKmh.toLocaleString('fr-FR')} km/h`
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-xs font-medium text-sky-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
                            >
                              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Suivre sur le globe</span>
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {personalImpact.issProximity.verdict}
                        </p>
                      </section>
                    )}

                    {/* Active Meteor Showers */}
                    <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2.5">
                      <h3 className="text-xs font-semibold text-violet-300">
                        Pluies d’étoiles filantes actives & prochaines (UAI)
                      </h3>
                      <div className="space-y-2">
                        {meteorShowers.map((ms) => (
                          <div
                            key={ms.id}
                            className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 flex items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <p className="text-xs font-semibold text-white">
                                {ms.name} · Pic {ms.peakDateLabel}
                              </p>
                              <p className="text-[11px] font-mono tabular-nums text-slate-400">
                                Taux ~{ms.zhr} météores/h · {ms.velocityKms} km/s · Corps parent : {ms.parentBody}
                              </p>
                            </div>
                            {onFlyToGlobeCoords && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleFlyFromDrawer(
                                    ms.radiantLat,
                                    ms.radiantLon,
                                    2.2,
                                    `Radiant · ${ms.name}`,
                                    `~${ms.zhr} météores/h · Pic ${ms.peakDateLabel}`
                                  )
                                }
                                className="px-2.5 py-1 rounded-md border border-slate-700 hover:border-violet-400 text-[11px] text-violet-300 whitespace-nowrap cursor-pointer shrink-0"
                              >
                                Voir radiant
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* NASA CNEOS Atmospheric Fireballs */}
                    <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2.5">
                      <h3 className="text-xs font-semibold text-orange-300">
                        Derniers bolides atmosphériques détectés (NASA CNEOS)
                      </h3>
                      <div className="space-y-2">
                        {fireballs.map((fb) => (
                          <div
                            key={fb.id}
                            className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 flex items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <p className="text-xs font-semibold text-white font-mono tabular-nums">
                                Énergie {fb.energyKt} kt TNT · {fb.dateUtc.slice(0, 10)}
                              </p>
                              <p className="text-[11px] font-mono tabular-nums text-slate-400">
                                {fb.latitude.toFixed(1)}°, {fb.longitude.toFixed(1)}°
                                {fb.altitudeKm ? ` · Alt. ${fb.altitudeKm} km` : ''}
                                {fb.velocityKms ? ` · ${fb.velocityKms} km/s` : ''}
                              </p>
                            </div>
                            {onFlyToGlobeCoords && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleFlyFromDrawer(
                                    fb.latitude,
                                    fb.longitude,
                                    3.2,
                                    `Bolide NASA (${fb.energyKt} kt TNT)`,
                                    `Désintégration atmosphérique le ${fb.dateUtc.slice(0, 10)}`
                                  )
                                }
                                className="px-2.5 py-1 rounded-md border border-slate-700 hover:border-orange-400 text-[11px] text-orange-300 whitespace-nowrap cursor-pointer shrink-0"
                              >
                                Localiser
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                )}

                {/* TAB 5: KP, VENT SOLAIRE & ANOMALIE SAA */}
                {(activeTopic === 'geomagnetic' || activeTopic === 'solarwind') && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                        <p className="text-[11px] text-slate-400">Indice Kp · Échelle G</p>
                        <p className={`text-2xl font-bold font-mono tabular-nums mt-0.5 ${accent.text}`}>
                          {spaceWeather?.kpIndex !== null && spaceWeather?.kpIndex !== undefined
                            ? spaceWeather.kpIndex.toFixed(1)
                            : '1.5'}{' '}
                          <span className="text-sm text-slate-300">
                            ({spaceWeather?.geomagneticScale ?? 'G0'})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          {spaceWeather?.kpStatus ?? 'Calme'}
                        </p>
                      </div>

                      <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          <Wind className="w-3 h-3 text-sky-400" aria-hidden="true" />
                          <span>Vent solaire (L1)</span>
                        </p>
                        <p className="text-2xl font-bold font-mono tabular-nums text-sky-300 mt-0.5">
                          {windKms !== null ? `${windKms} km/s` : '—'}
                        </p>
                        <p className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5">
                          Densité{' '}
                          {spaceWeather?.solarWindDensity !== null &&
                          spaceWeather?.solarWindDensity !== undefined
                            ? `${spaceWeather.solarWindDensity.toFixed(1)} p/cm³`
                            : '—'}
                        </p>
                      </div>

                      <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                        <p className="text-[11px] text-slate-400">Champ IMF Bz / Bt</p>
                        <p className="text-xl font-bold font-mono tabular-nums text-white mt-0.5">
                          {bzNt !== null ? `${bzNt > 0 ? '+' : ''}${bzNt.toFixed(1)} nT` : '—'}
                          {spaceWeather?.btNt !== null && spaceWeather?.btNt !== undefined
                            ? ` / ${spaceWeather.btNt.toFixed(1)}`
                            : ''}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {bzNt !== null && bzNt < -3
                            ? 'Orientation Sud · Couplage auroral actif'
                            : 'Orientation Nord / Neutre'}
                        </p>
                      </div>

                      <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                        <p className="text-[11px] text-slate-400">Flux F10.7 · Radio / Rad.</p>
                        <p className="text-xl font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                          {spaceWeather?.f107Flux ? `${spaceWeather.f107Flux} sfu` : '—'}
                        </p>
                        <p className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5">
                          Radio {spaceWeather?.radioBlackoutScale ?? 'R0'} · Protons{' '}
                          {spaceWeather?.solarRadiationScale ?? 'S0'}
                        </p>
                      </div>
                    </div>

                    {spaceWeather?.kpForecast && spaceWeather.kpForecast.length > 0 && (
                      <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                            <span>Prévision géomagnétique Kp (72 h)</span>
                          </h3>
                          <span className="text-[11px] font-mono tabular-nums text-slate-300">
                            Pic : Kp {Math.max(...spaceWeather.kpForecast.map((p) => p.kp)).toFixed(1)}
                          </span>
                        </div>
                        <div className="flex items-end gap-1 h-20 pt-2">
                          {spaceWeather.kpForecast.slice(-24).map((pt, idx) => {
                            const hPct = Math.max(8, Math.round((pt.kp / 9) * 100));
                            return (
                              <div
                                key={`${pt.time}-${idx}`}
                                title={`${formatUtcCompact(pt.time)} UTC : Kp ${pt.kp.toFixed(1)}`}
                                className="flex-1 rounded-t-xs transition-opacity"
                                style={{
                                  height: `${hPct}%`,
                                  backgroundColor: getKpAccent(pt.kp).bar,
                                  opacity: pt.observed === 'predicted' ? 0.72 : 1,
                                }}
                              />
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                          <span>Observé</span>
                          <span>Seuil tempête G1 = Kp 5</span>
                          <span>+72 h prévu</span>
                        </div>
                      </section>
                    )}

                    {/* SAA Zone Card */}
                    <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-xs font-semibold text-purple-300">
                          Anomalie Magnétique de l’Atlantique Sud (SAA)
                        </h3>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          Représentée en violet sur le globe 3D au-dessus du Brésil et de l’Atlantique Sud : la ceinture de Van Allen interne s’y rapproche à ~200 km d’altitude. Aucun danger au sol grâce à l’atmosphère, mais surveillance renforcée pour les satellites et l’ISS.
                        </p>
                      </div>
                      {onFlyToGlobeCoords && (
                        <button
                          type="button"
                          onClick={() =>
                            handleFlyFromDrawer(
                              -26,
                              -48,
                              2.1,
                              'Anomalie Atlantique Sud (SAA)',
                              'Creux géomagnétique (~22 000 nT) · Ceinture interne de Van Allen'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-purple-400/40 text-xs text-purple-200 hover:bg-purple-500/20 whitespace-nowrap cursor-pointer shrink-0"
                        >
                          Voir SAA
                        </button>
                      )}
                    </section>
                  </div>
                )}

                {/* TAB 6: ÉRUPTIONS SOLAIRES, CME & RADIO */}
                {activeTopic === 'flares' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3.5 space-y-2">
                        <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                          <Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          <span>Éruptions GOES Rayons X</span>
                        </h3>
                        {spaceWeather?.latestFlares && spaceWeather.latestFlares.length > 0 ? (
                          <ul className="space-y-1.5 text-xs">
                            {spaceWeather.latestFlares.slice(0, 5).map((fl, i) => (
                              <li
                                key={`${fl.peakTime}-${i}`}
                                className="flex items-center justify-between gap-2 font-mono tabular-nums"
                              >
                                <span className="font-semibold text-amber-300">
                                  Classe {fl.classType}
                                  {fl.sourceLocation ? ` (${fl.sourceLocation})` : ''}
                                </span>
                                <span className="text-slate-400">{formatUtcCompact(fl.peakTime)}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-slate-400">
                            Flux solaire X calme, aucune éruption majeure récente.
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3.5 space-y-2 text-xs">
                        <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                          <Radio className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                          <span>Échelles opérationnelles NOAA</span>
                        </h3>
                        <p className="text-slate-300 flex items-center justify-between font-mono tabular-nums">
                          <span>Radio HF côté jour</span>
                          <span className="text-amber-300 font-semibold">
                            {spaceWeather?.radioBlackoutScale ?? 'R0'}
                          </span>
                        </p>
                        <p className="text-slate-300 flex items-center justify-between font-mono tabular-nums">
                          <span>Tempête de radiations</span>
                          <span className="text-sky-300 font-semibold">
                            {spaceWeather?.solarRadiationScale ?? 'S0'}
                          </span>
                        </p>
                        <p className="text-slate-300 flex items-center justify-between font-mono tabular-nums">
                          <span>Tempête géomagnétique</span>
                          <span className="text-emerald-300 font-semibold">
                            {spaceWeather?.geomagneticScale ?? 'G0'}
                          </span>
                        </p>
                        <p className="text-slate-300 flex items-center justify-between font-mono tabular-nums">
                          <span>Indice radio F10.7</span>
                          <span className="text-white">
                            {spaceWeather?.f107Flux ? `${spaceWeather.f107Flux} sfu` : '—'}
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* CME Events */}
                    <section className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-2.5">
                      <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                        <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                        <span>Éjections de masse coronale (CME · NASA DONKI / SWPC)</span>
                      </h3>
                      {cmeEvents.length > 0 ? (
                        <ul className="divide-y divide-slate-800 text-xs">
                          {cmeEvents.map((cme) => (
                            <li key={cme.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                                <span className="font-semibold text-amber-300">
                                  {formatUtcCompact(cme.timeUtc)} UTC
                                  {cme.speedKms ? ` · ${cme.speedKms} km/s` : ''}
                                </span>
                                <span
                                  className={
                                    cme.earthDirected ? 'text-orange-300' : 'text-slate-400'
                                  }
                                >
                                  {cme.earthDirected
                                    ? '▲ Composante dirigée vers la Terre'
                                    : '● Hors axe terrestre'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-300 leading-relaxed">{cme.summary}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-400">
                          Aucune éjection coronale dirigée vers la Terre signalée sur les dernières 72 heures.
                        </p>
                      )}
                    </section>

                    {/* Latest Official NOAA Alerts */}
                    {spaceWeather?.recentAlerts && spaceWeather.recentAlerts.length > 0 && (
                      <section className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-2">
                        <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                          <span>Bulletins officiels NOAA SWPC</span>
                        </h3>
                        <ul className="divide-y divide-slate-800 text-xs">
                          {spaceWeather.recentAlerts.slice(0, 4).map((al) => (
                            <li key={al.id} className="py-2 first:pt-0 last:pb-0">
                              <p className="font-medium text-slate-100">{al.title}</p>
                              <p className="text-[10px] font-mono tabular-nums text-slate-400 mt-0.5">
                                {formatUtcCompact(al.issueDatetime)} UTC
                              </p>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="sticky bottom-0 bg-[#070B16]/95 backdrop-blur-md border-t border-slate-800 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                {onAskAi && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearSelectedPoint?.();
                      onSelectTopic(null);
                      onAskAi(
                        `Explique-moi en détail ce que l'activité spatiale actuelle (Kp ${kp.toFixed(
                          1
                        )}, ${asteroids.length} astéroïdes suivis, position ISS, nuages locaux ${
                          personalImpact.skyObservation.cloudCoverPct ?? 'N/A'
                        }%) implique concrètement pour moi à ${personalImpact.referenceName} aujourd'hui et ce soir.`
                      );
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                    <span>Analyse IA personnalisée</span>
                  </button>
                )}
                {onOpenSpaceTab && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearSelectedPoint?.();
                      onSelectTopic(null);
                      onOpenSpaceTab();
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Observatoire complet</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
