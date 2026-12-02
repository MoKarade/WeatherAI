import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  Globe,
  Orbit,
  Radio,
  RefreshCw,
  Satellite,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { GeoLocation, SpaceWeatherData } from '../types/weather';
import { estimateAuroraVisibility } from '../utils/globalMath';
import {
  evaluateSpaceThresholds,
} from '../utils/spaceThresholds';
import { SolarWindFieldCanvas } from './SolarWindFieldCanvas';
import { SpaceLiveDiagram } from './SpaceLiveDiagram';

interface SpaceWeatherViewProps {
  data: SpaceWeatherData | null;
  loading: boolean;
  error: string | null;
  location: GeoLocation | null;
  darkMode: boolean;
  onRefresh: () => void;
  onAskAi: (prompt: string) => void;
  onOpenGlobeTarget?: (lat: number, lon: number, zoom: number, label: string) => void;
}

function getKpBarColor(kp: number): string {
  if (kp >= 8) return '#C026D3'; // G4-G5 extreme
  if (kp >= 6) return '#EF4444'; // G2-G3 moderate/strong
  if (kp >= 5) return '#F97316'; // G1 minor storm
  if (kp >= 4) return '#F59E0B'; // Active
  return '#10B981'; // Calm
}

function getScaleTone(scale: string): { label: string; colorClass: string; desc: string } {
  const num = Number(scale.replace(/\D/g, '') || 0);
  if (num >= 4) {
    return {
      label: 'Extrême / Sévère',
      colorClass: 'text-fuchsia-300 border-fuchsia-400/40 bg-fuchsia-500/15',
      desc: 'Perturbations majeures possibles',
    };
  }
  if (num >= 2) {
    return {
      label: 'Modéré à Fort',
      colorClass: 'text-rose-300 border-rose-400/40 bg-rose-500/15',
      desc: 'Activité significative en cours',
    };
  }
  if (num === 1) {
    return {
      label: 'Mineur',
      colorClass: 'text-amber-300 border-amber-400/40 bg-amber-500/15',
      desc: 'Effets légers aux hautes latitudes',
    };
  }
  return {
    label: 'Calme',
    colorClass: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/15',
    desc: 'Conditions nominales',
  };
}

function formatUtcShort(raw: string): string {
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return raw.slice(5, 16);
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

const REFERENCE_LATITUDES = [
  { name: 'Tromsø · Laponie', lat: 69.6 },
  { name: 'Reykjavik · Islande', lat: 64.1 },
  { name: 'Édimbourg · Québec Nord', lat: 55.9 },
  { name: 'Paris · Nord France', lat: 48.9 },
  { name: 'Lyon · Alpes · Montréal', lat: 45.8 },
];

export function SpaceWeatherView({
  data,
  loading,
  error,
  location,
  darkMode,
  onRefresh,
  onAskAi,
  onOpenGlobeTarget,
}: SpaceWeatherViewProps) {
  const [expandedAlertId, setExpandedAlertId] = useState<string | null>(null);
  const [stormPreview, setStormPreview] = useState<boolean>(false);

  const effectiveDataForEval = useMemo<SpaceWeatherData | null>(() => {
    if (!data) return null;
    if (!stormPreview) return data;
    return {
      ...data,
      kpIndex: 7.0,
      kpStatus: 'Tempête géomagnétique forte (G3 · Simulation)',
      geomagneticScale: 'G3',
      radioBlackoutScale: 'R2',
      solarWindSpeedKms: 760,
      solarWindDensity: 16.5,
      bzGsmNt: -11.8,
      latestFlares: [
        {
          classType: 'M5.2',
          beginTime: data.observedAt ?? new Date().toISOString(),
          peakTime: data.observedAt ?? new Date().toISOString(),
          endTime: null,
          sourceLocation: 'AR3901',
        },
        ...(data.latestFlares ?? []),
      ],
    };
  }, [data, stormPreview]);

  const thresholdEval = useMemo(
    () => evaluateSpaceThresholds(effectiveDataForEval, location),
    [effectiveDataForEval, location]
  );

  const kpChartData = useMemo(() => {
    if (!data?.kpForecast) return [];
    return data.kpForecast.map((pt) => {
      const clean = pt.time.includes('T') ? pt.time : `${pt.time.replace(' ', 'T')}Z`;
      const dt = new Date(clean);
      const label = Number.isNaN(dt.getTime())
        ? pt.time.slice(5, 13)
        : new Intl.DateTimeFormat('fr-FR', { day: '2-digit', hour: '2-digit' }).format(dt);
      return {
        ...pt,
        label,
        kindFr:
          pt.observed === 'observed'
            ? 'Observé'
            : pt.observed === 'estimated'
              ? 'Estimé'
              : 'Prévu',
      };
    });
  }, [data?.kpForecast]);

  const userAurora = useMemo(() => {
    if (!data || !location) return null;
    return estimateAuroraVisibility(data.kpIndex, location.latitude, data.bzGsmNt);
  }, [data, location]);

  if (loading && !data) {
    return (
      <div className="space-y-5" aria-label="Chargement de la météo spatiale">
        <div className="skeleton-shimmer h-64 rounded-2xl bg-slate-900/90 border border-slate-800" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="skeleton-shimmer lg:col-span-8 h-72 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
          <div className="skeleton-shimmer lg:col-span-4 h-72 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <section className="bg-white dark:bg-[#111827] border border-rose-200 dark:border-rose-800 rounded-2xl p-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Météo spatiale NOAA SWPC temporairement indisponible
          </h1>
          <p className="text-sm text-rose-700 dark:text-rose-300 mt-1">{error}</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 cursor-pointer"
        >
          Réessayer
        </button>
      </section>
    );
  }

  if (!data) return null;

  const kpVal = data.kpIndex ?? 0;
  const gTone = getScaleTone(data.geomagneticScale);
  const rTone = getScaleTone(data.radioBlackoutScale);
  const sTone = getScaleTone(data.solarRadiationScale);

  const bzSouthward = data.bzGsmNt !== null && data.bzGsmNt < -3;
  const maxPredictedKp =
    kpChartData.length > 0 ? Math.max(...kpChartData.map((p) => p.kp)) : kpVal;

  return (
    <div className="space-y-6 animate-view-enter" data-testid="space-weather-view">
      {/* Living Aurora & Solar Cosmos Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#050A18] via-[#0B1730] to-[#081F26] text-white border border-slate-800/80 shadow-lg">
        {/* Subtle animated aurora ribbons (compositor-only transform + opacity) */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="animate-aurora-ribbon absolute -top-24 -left-12 w-[75%] h-64 rounded-full blur-3xl"
            style={{
              background:
                kpVal >= 5
                  ? 'linear-gradient(90deg, rgba(16,185,129,0.45), rgba(56,189,248,0.35), rgba(192,38,211,0.42))'
                  : 'linear-gradient(90deg, rgba(16,185,129,0.28), rgba(14,165,233,0.24), rgba(99,102,241,0.22))',
            }}
          />
          <div
            className="animate-aurora-ribbon absolute -bottom-24 right-0 w-[55%] h-56 rounded-full blur-3xl"
            style={{
              animationDelay: '4s',
              background: 'linear-gradient(90deg, rgba(56,189,248,0.18), rgba(16,185,129,0.24))',
            }}
          />
        </div>

        <div className="relative z-10 p-4 sm:p-8 space-y-5 sm:space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 sm:gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-sky-200/80">
                <Orbit className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>NOAA Space Weather Prediction Center (SWPC) · DSCOVR & GOES</span>
                {data.observedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatUtcShort(data.observedAt)} UTC</span>
                  </>
                )}
              </div>

              <h1 className="text-xl sm:text-3xl font-bold tracking-tight font-[var(--font-display)]">
                Météo spatiale & activité solaire en direct
              </h1>

              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Suivi temps réel de la magnétosphère terrestre, du vent solaire, des éruptions GOES rayons X, des tempêtes géomagnétiques (G1–G5) et de la visibilité des aurores boréales.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenGlobeTarget && (
                <button
                  type="button"
                  onClick={() => onOpenGlobeTarget(24, 6, 1.65, 'Vue Orbitale Spatiale 3D')}
                  className="touch-press min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl sm:rounded-lg border border-sky-400/40 bg-sky-500/20 hover:bg-sky-500/30 text-sky-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                  <span>Voir tout animé sur le Globe 3D</span>
                </button>
              )}
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="touch-press min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl sm:rounded-lg border border-white/15 bg-white/10 hover:bg-white/15 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Actualiser</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onAskAi(
                    `Analyse la météo spatiale actuelle en direct (indice Kp ${data.kpIndex ?? 'N/A'}, statut ${data.kpStatus}, vent solaire ${data.solarWindSpeedKms ?? 'N/A'} km/s, champ magnétique Bz ${data.bzGsmNt ?? 'N/A'} nT, échelles ${data.geomagneticScale}/${data.radioBlackoutScale}/${data.solarRadiationScale}) et indique les chances d'aurores boréales${location ? ` depuis ${location.name}` : ' en Europe'}.`
                  )
                }
                className="touch-press min-h-[42px] sm:min-h-[40px] px-4 py-2 text-xs font-medium rounded-xl sm:rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Briefing Spatial IA</span>
              </button>
            </div>
          </div>

          {/* Primary Kp Display + 3 NOAA Scales */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center pt-2 border-t border-white/10">
            <div className="lg:col-span-5 space-y-2.5">
              <p className="text-xs uppercase tracking-wider text-slate-400">
                Indice géomagnétique planétaire (Kp)
              </p>
              <div className="flex items-baseline gap-3.5 sm:gap-4">
                <span className="text-4xl sm:text-6xl font-bold font-mono tabular-nums tracking-tight font-[var(--font-display)]">
                  {data.kpIndex !== null ? data.kpIndex.toFixed(1) : '—'}
                </span>
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-semibold text-white truncate">{data.kpStatus}</p>
                  <p className="text-xs text-slate-300 font-mono tabular-nums">
                    Pic prévu 72 h : Kp {maxPredictedKp.toFixed(1)} · Ovale ~{data.auroraOvalLatitudeDeg ?? 62}°
                  </p>
                </div>
              </div>

              {/* 9-Segment Kp Bar */}
              <div className="flex items-center gap-1 pt-1" aria-label={`Jauge Kp ${kpVal.toFixed(1)} sur 9`}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((step) => {
                  const active = kpVal >= step - 0.5;
                  return (
                    <div
                      key={step}
                      className="flex-1 h-2 rounded-full transition-opacity"
                      style={{
                        backgroundColor: active ? getKpBarColor(step) : 'rgba(255,255,255,0.12)',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* NOAA G / R / S Scales */}
            <div className="lg:col-span-7 grid grid-cols-3 gap-2 sm:gap-3">
              <div className={`rounded-xl border p-2.5 sm:p-3.5 min-w-0 ${gTone.colorClass}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] sm:text-[11px] uppercase tracking-wider opacity-85 truncate">Géomag.</span>
                  <span className="text-base sm:text-xl font-bold font-mono tabular-nums shrink-0">{data.geomagneticScale}</span>
                </div>
                <p className="text-[11px] sm:text-xs font-semibold mt-1 truncate">{gTone.label}</p>
                <p className="hidden sm:block text-[11px] opacity-80 mt-0.5">{gTone.desc}</p>
              </div>

              <div className={`rounded-xl border p-2.5 sm:p-3.5 min-w-0 ${rTone.colorClass}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] sm:text-[11px] uppercase tracking-wider opacity-85 truncate">Radio HF</span>
                  <span className="text-base sm:text-xl font-bold font-mono tabular-nums shrink-0">{data.radioBlackoutScale}</span>
                </div>
                <p className="text-[11px] sm:text-xs font-semibold mt-1 truncate">{rTone.label}</p>
                <p className="hidden sm:block text-[11px] opacity-80 mt-0.5">{rTone.desc}</p>
              </div>

              <div className={`rounded-xl border p-2.5 sm:p-3.5 min-w-0 ${sTone.colorClass}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] sm:text-[11px] uppercase tracking-wider opacity-85 truncate">Radiat.</span>
                  <span className="text-base sm:text-xl font-bold font-mono tabular-nums shrink-0">{data.solarRadiationScale}</span>
                </div>
                <p className="text-[11px] sm:text-xs font-semibold mt-1 truncate">{sTone.label}</p>
                <p className="hidden sm:block text-[11px] opacity-80 mt-0.5">{sTone.desc}</p>
              </div>
            </div>
          </div>

          {/* 6 Live Solar Wind, IMF, GOES Radiation & NASA Sentry Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3 pt-4 border-t border-white/10">
            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
              <p className="text-[11px] text-slate-300 truncate">Vent solaire</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5">
                {data.solarWindSpeedKms !== null ? `${data.solarWindSpeedKms} km/s` : '—'}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {data.solarWindSpeedKms !== null && data.solarWindSpeedKms >= 550
                  ? 'Flux rapide (CME)'
                  : 'Flux nominal'}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
              <p className="text-[11px] text-slate-300 truncate">Densité plasma</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5">
                {data.solarWindDensity !== null ? `${data.solarWindDensity.toFixed(1)} p/cm³` : '—'}
              </p>
              <p className="text-[11px] text-slate-400 truncate">DSCOVR L1 en direct</p>
            </div>

            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
              <p className="text-[11px] text-slate-300 truncate">Champ Bz / Bt</p>
              <p
                className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 truncate ${
                  bzSouthward ? 'text-emerald-300' : 'text-white'
                }`}
              >
                {data.bzGsmNt !== null ? `${data.bzGsmNt > 0 ? '+' : ''}${data.bzGsmNt.toFixed(1)} nT` : '—'}
                {data.btNt !== null && data.btNt !== undefined ? ` / ${data.btNt.toFixed(1)}` : ''}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {bzSouthward ? 'Sud · Couplage actif' : 'Orientation Nord'}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
              <p className="text-[11px] text-slate-300 truncate">Flux F10.7 / SSN</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 truncate">
                {data.f107Flux !== null && data.f107Flux !== undefined ? `${data.f107Flux} sfu` : '—'}
                {data.sunspotNumber !== null && data.sunspotNumber !== undefined ? ` · ${data.sunspotNumber}` : ''}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {data.sunspotNumber !== null && data.sunspotNumber !== undefined
                  ? `Taches solaires (SSN)`
                  : data.f107Flux && data.f107Flux >= 150
                    ? 'Activité solaire élevée'
                    : 'Cycle solaire 25'}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
              <p className="text-[11px] text-slate-300 truncate">Protons ≥10 MeV</p>
              <p
                className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 truncate ${
                  data.protonFlux10MeV !== null && data.protonFlux10MeV !== undefined && data.protonFlux10MeV >= 10
                    ? 'text-amber-300'
                    : 'text-white'
                }`}
              >
                {data.protonFlux10MeV !== null && data.protonFlux10MeV !== undefined
                  ? `${data.protonFlux10MeV} pfu`
                  : '—'}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {data.protonFlux10MeV !== null && data.protonFlux10MeV !== undefined && data.protonFlux10MeV >= 10
                  ? 'Seuil tempête S1 atteint'
                  : 'GOES-18 · Fond nominal'}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
              <p className="text-[11px] text-slate-300 truncate">Veille NASA Sentry</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 truncate">
                {data.sentryMonitoredCount !== null && data.sentryMonitoredCount !== undefined
                  ? `${data.sentryMonitoredCount.toLocaleString('fr-FR')} obj.`
                  : `${data.nearEarthAsteroids?.length ?? 0} NEO`}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {data.fireballs?.length ? `${data.fireballs.length} bolides suivis` : 'CNEOS JPL en direct'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Real-Time Canvas Solar Wind Particles & Dipole Magnetic Field Lines */}
      <SolarWindFieldCanvas
        data={data}
        stormPreview={stormPreview}
        onToggleStormPreview={setStormPreview}
      />

      {/* Automatic Space Weather Thresholds Panel */}
      <section
        aria-label="Seuils automatiques de surveillance spatiale"
        data-testid="space-auto-thresholds"
        className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>
                {`Calibration automatique · ${location ? `${location.name} (${Math.abs(location.latitude).toFixed(1)}°)` : 'NOAA G1 / 48.9°'}`}
              </span>
              {stormPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-fuchsia-600 dark:text-fuchsia-400">
                    Aperçu simulation G3 actif
                  </span>
                </>
              )}
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white font-[var(--font-display)]">
              Seuils automatiques de surveillance spatiale
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {thresholdEval.overallSummary}
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 px-2.5 py-1 rounded-lg self-start sm:self-auto shrink-0">
            Automatique · NOAA / Latitude
          </span>
        </div>

        {/* Evaluated Threshold Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {thresholdEval.items.map((item) => {
            const cardStyle =
              item.status === 'triggered'
                ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/25'
                : item.status === 'watch'
                  ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/60 dark:bg-amber-950/20'
                  : 'border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50';
            const statusTextClass =
              item.status === 'triggered'
                ? 'text-rose-700 dark:text-rose-300'
                : item.status === 'watch'
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-400';

            return (
              <div key={item.id} className={`rounded-xl border p-3.5 space-y-2 ${cardStyle}`}>
                <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold">
                  <span className={`inline-flex items-center gap-1 ${statusTextClass}`}>
                    {item.status === 'triggered' ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : item.status === 'watch' ? (
                      <Activity className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{item.statusLabel}</span>
                  </span>
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white leading-snug">
                    {item.label}
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {item.currentDisplay}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Seuil : {item.thresholdDisplay}
                  </p>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Interactive Live Sun-Magnetosphere-ISS-Asteroids Animated Simulation */}
      <SpaceLiveDiagram
        data={data}
        locationName={location?.name}
        onFocusOnGlobe={
          onOpenGlobeTarget
            ? (lat, lon, zoom, title) => onOpenGlobeTarget(lat, lon, zoom, title)
            : undefined
        }
      />

      {/* Main Analytics Split: 72h Kp Forecast Chart + Aurora Visibility Ladder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2 font-[var(--font-display)]">
                <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Évolution & prévision Kp sur 72 heures</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pas tri-horaire officiel NOAA SWPC (observé, estimé et prévu). Seuil tempête G1 à Kp 5.
              </p>
            </div>
          </div>

          {kpChartData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={kpChartData} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={darkMode ? '#1E293B' : '#E2E8F0'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#64748B' }}
                    interval="preserveStartEnd"
                    minTickGap={24}
                  />
                  <YAxis
                    domain={[0, 9]}
                    ticks={[0, 2, 4, 5, 6, 8, 9]}
                    tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#64748B' }}
                  />
                  <ReferenceLine
                    y={thresholdEval.config.kpAlertThreshold}
                    stroke="#F97316"
                    strokeDasharray="4 4"
                    label={{
                      value: `Seuil auto (Kp ${thresholdEval.config.kpAlertThreshold.toFixed(1)})`,
                      position: 'insideTopRight',
                      fill: '#F97316',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
                      borderColor: darkMode ? '#334155' : '#E2E8F0',
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                    formatter={(value, _name, props) => {
                      const pt = props?.payload as { kindFr?: string; noaaScale?: string | null } | undefined;
                      return [
                        `Kp ${Number(value ?? 0).toFixed(2)}${pt?.noaaScale ? ` (${pt.noaaScale})` : ''} · ${pt?.kindFr ?? ''}`,
                        'Indice géomagnétique',
                      ];
                    }}
                  />
                  <Bar dataKey="kp" radius={[4, 4, 0, 0]} maxBarSize={22}>
                    {kpChartData.map((entry, idx) => (
                      <Cell
                        key={`${entry.time}-${idx}`}
                        fill={getKpBarColor(entry.kp)}
                        fillOpacity={entry.observed === 'predicted' ? 0.72 : 1}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-10 text-center">
              Série de prévision Kp momentanément indisponible.
            </p>
          )}

          {/* 3-Day NOAA Scale Outlook */}
          {data.dayScales && data.dayScales.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                Perspectives officielles NOAA sur 3 jours (G / R / S)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {data.dayScales.map((day, idx) => (
                  <div
                    key={`${day.dateStamp}-${idx}`}
                    className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3 text-xs space-y-1"
                  >
                    <p className="font-mono font-semibold text-slate-900 dark:text-white">
                      {idx === 0 ? `Actuel (${day.dateStamp.slice(5)})` : day.dateStamp}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      Géomagnétique : <strong className="font-mono">{day.gScale}</strong>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      R1–R2 {day.rMinorProb ?? 0}% · S1 {day.sProb ?? 0}%
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Aurora Borealis Visibility Estimator */}
        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2 font-[var(--font-display)]">
              <Compass className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Visibilité des aurores boréales</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Calculée en direct selon l’indice Kp ({kpVal.toFixed(1)}) et la composante Bz du champ magnétique interplanétaire.
            </p>
          </div>

          {userAurora && location && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  Votre position · {location.name} ({location.latitude.toFixed(1)}°)
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                  {userAurora.probabilityPct} %
                </span>
              </div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">{userAurora.label}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {userAurora.detail}
              </p>
            </div>
          )}

          <div className="space-y-3">
            {REFERENCE_LATITUDES.map((ref) => {
              const est = estimateAuroraVisibility(data.kpIndex, ref.lat, data.bzGsmNt);
              return (
                <div key={ref.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {ref.name}{' '}
                      <span className="text-slate-400 font-mono tabular-nums">({ref.lat}°N)</span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {est.probabilityPct} % · <span className="font-normal text-slate-500 dark:text-slate-400">{est.label}</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-500 transition-all duration-500"
                      style={{ width: `${est.probabilityPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Operational Earth Impacts Strip */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white font-[var(--font-display)]">
          Impacts opérationnels sur Terre en temps réel
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800">
          <div className="pt-3 sm:pt-0 sm:pl-4 first:pl-0 first:pt-0 space-y-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Satellite className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>GPS / GNSS & Navigation</span>
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {kpVal >= 6
                ? 'Scintillation ionosphérique active : dérive de précision possible (drones, RTK, aviation).'
                : kpVal >= 4
                  ? 'Légères fluctuations ionosphériques aux hautes latitudes, précision nominale ailleurs.'
                  : 'Signal GNSS stable et précis sur l’ensemble des latitudes.'}
            </p>
          </div>

          <div className="pt-3 sm:pt-0 sm:pl-4 space-y-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>Radio HF & Aviation polaire</span>
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {data.radioBlackoutScale !== 'R0'
                ? `Atténuation radio HF active (${data.radioBlackoutScale}) côté éclairé par le Soleil.`
                : 'Propagation HF nominale, aucun black-out radio détecté par les satellites GOES.'}
            </p>
          </div>

          <div className="pt-3 sm:pt-0 sm:pl-4 space-y-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" aria-hidden="true" />
              <span>Satellites & Orbites LEO</span>
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {kpVal >= 5 || (data.f107Flux ?? 0) >= 180
                ? 'Échauffement thermosphérique accru augmentant la traînée atmosphérique sur les satellites bas.'
                : 'Traînée atmosphérique normale et charge de surface nominale en orbite basse.'}
            </p>
          </div>

          <div className="pt-3 sm:pt-0 sm:pl-4 space-y-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" aria-hidden="true" />
              <span>Réseaux électriques</span>
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {kpVal >= 6
                ? 'Courants géomagnétiquement induits (GIC) surveillés sur les lignes haute tension nordiques.'
                : 'Aucun courant géomagnétique perturbateur attendu sur les réseaux électriques.'}
            </p>
          </div>
        </div>
      </section>

      {/* Bottom Split: Recent GOES Solar Flares + Live Official NOAA SWPC Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* GOES X-Ray Solar Flares */}
        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-3.5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2 font-[var(--font-display)]">
            <Flame className="w-4 h-4 text-orange-500" aria-hidden="true" />
            <span>Éruptions solaires récentes (GOES X-Ray)</span>
          </h2>
          {data.latestFlares && data.latestFlares.length > 0 ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.latestFlares.map((fl, i) => {
                const isMajor = fl.classType.startsWith('X') || fl.classType.startsWith('M');
                return (
                  <li key={`${fl.peakTime}-${i}`} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        Classe {fl.classType}
                        {isMajor && (
                          <span className="ml-2 text-[11px] font-sans font-semibold text-rose-600 dark:text-rose-400">
                            Forte
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Pic : {formatUtcShort(fl.peakTime)} UTC
                        {fl.sourceLocation ? ` · Région ${fl.sourceLocation}` : ''}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Aucune éruption solaire récente classée C/M/X enregistrée sur la dernière fenêtre GOES.
            </p>
          )}
        </section>

        {/* Official NOAA SWPC Bulletins */}
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-3.5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2 font-[var(--font-display)]">
            <ShieldAlert className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Derniers bulletins & alertes NOAA SWPC</span>
          </h2>

          {data.recentAlerts && data.recentAlerts.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentAlerts.slice(0, 6).map((al) => {
                const isOpen = expandedAlertId === al.id;
                const dotColor =
                  al.severity === 'red'
                    ? 'bg-rose-500'
                    : al.severity === 'orange'
                      ? 'bg-amber-500'
                      : 'bg-sky-500';
                return (
                  <div key={al.id} className="py-2.5 first:pt-1 last:pb-1">
                    <button
                      type="button"
                      onClick={() => setExpandedAlertId(isOpen ? null : al.id)}
                      className="w-full min-h-[44px] py-1 text-left flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
                          <span className="truncate">{al.title}</span>
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 pl-4">
                          Émis le {formatUtcShort(al.issueDatetime)} UTC
                        </p>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                    </button>
                    {isOpen && (
                      <pre className="mt-2.5 ml-4 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed overflow-x-auto">
                        {al.message}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Aucun bulletin d’alerte géomagnétique ou solaire actif actuellement.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
