import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Droplets,
  Gauge,
  LayoutGrid,
  Navigation,
  Orbit,
  RotateCcw,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  AnalysisSubTab,
  CompleteWeatherBundle,
  DailyPoint,
  DetailSection,
  PlanetSubTab,
  UnitSystem,
} from '../types/weather';
import {
  calculateAuroraChance,
  deriveAdvisories,
  formatDayNameFr,
  formatHourFr,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatTempShort,
  formatTimeFr,
  formatWind,
  getEuropeanAqiInfo,
  getUvInfo,
  getWmoInfo,
} from '../utils/weatherMath';
import { WeatherIcon } from './WeatherIcon';
import { DashboardWidget } from './DashboardWidget';
import { DayDetailDrawer } from './DayDetailDrawer';
import { safeFixed } from '../utils/safeFormat';
import {
  DASHBOARD_BLOCKS_META,
  DEFAULT_DASHBOARD_LAYOUT,
  loadDashboardLayout,
  saveDashboardLayout,
  toggleDashboardBlock,
  type DashboardBlockId,
  type DashboardLayoutConfig,
} from '../utils/dashboardLayout';

interface OverviewViewProps {
  bundle: CompleteWeatherBundle;
  unit: UnitSystem;
  onNavigateDetail: (section: DetailSection) => void;
  onNavigateTab: (
    tab: ActiveTab,
    options?: {
      analysisSub?: AnalysisSubTab;
      planetSub?: PlanetSubTab;
      chartPresetId?: string;
    }
  ) => void;
  onAskAi: (prompt: string) => void;
}

export function OverviewView({
  bundle,
  unit,
  onNavigateDetail,
  onNavigateTab,
  onAskAi,
}: OverviewViewProps) {
  const [forecastDaysCount, setForecastDaysCount] = useState<7 | 16>(7);
  const [stripMode, setStripMode] = useState<'24h' | '15m'>('24h');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const [selectedHourIdx, setSelectedHourIdx] = useState<number | null>(null);
  const [selected15Idx, setSelected15Idx] = useState<number | null>(null);
  const [layoutConfig, setLayoutConfig] = useState<DashboardLayoutConfig>(() =>
    loadDashboardLayout()
  );
  const [customizeOpen, setCustomizeOpen] = useState<boolean>(false);

  const handleToggleLayoutBlock = (id: DashboardBlockId) => {
    setLayoutConfig((prev) => {
      const next = toggleDashboardBlock(prev, id);
      saveDashboardLayout(next);
      return next;
    });
  };

  const handleResetLayout = () => {
    const next = { ...DEFAULT_DASHBOARD_LAYOUT };
    setLayoutConfig(next);
    saveDashboardLayout(next);
  };

  const { current, location, hourly, minutely15, daily, airQuality, spaceWeather } = bundle;
  const wmo = getWmoInfo(current.weatherCode, current.isDay);
  const today = daily[0];
  const h0 = hourly[0];
  const activeHour = selectedHourIdx !== null ? hourly[selectedHourIdx] ?? null : null;
  const active15 = selected15Idx !== null ? minutely15[selected15Idx] ?? null : null;

  const advisories = deriveAdvisories(bundle);
  const primaryAdvisory = advisories[0] ?? null;
  const aqiInfo = getEuropeanAqiInfo(airQuality.current?.europeanAqi);
  const uvInfo = getUvInfo(today?.uvIndexMax ?? h0?.uvIndex);
  const auroraInfo = calculateAuroraChance(location.latitude, spaceWeather.kpIndex);
  const next24hPrecip = hourly.slice(0, 24).reduce((s, h) => s + h.precipitation, 0);

  const displayedDays = daily.slice(0, forecastDaysCount);
  const globalMin =
    displayedDays.length > 0
      ? Math.min(...displayedDays.map((d) => d.temperatureMin ?? 0))
      : 0;
  const globalMax =
    displayedDays.length > 0
      ? Math.max(...displayedDays.map((d) => d.temperatureMax ?? 10))
      : 10;
  const tempRange = Math.max(1, globalMax - globalMin);

  const selectedDay: DailyPoint | null =
    selectedDayIndex !== null ? daily[selectedDayIndex] ?? null : null;
  const hourlyForSelectedDay = selectedDay
    ? hourly.filter((h) => h.time.startsWith(selectedDay.date))
    : [];

  return (
    <div className="space-y-5 animate-view-enter text-white">
      {/* FULL-SCREEN ATMOSPHERIC STAGE — open living sky fills viewport with minimal sculptural data */}
      <section
        aria-label={location.name}
        data-testid="overview-fullscreen-hero"
        className="min-h-[calc(100dvh-256px)] sm:min-h-[calc(100dvh-156px)] flex flex-col justify-between py-1 sm:py-6"
      >
        {/* Top utility row: optional single-line alert icon + minimal customize icon */}
        <div className="flex items-center justify-between gap-2">
          {primaryAdvisory ? (
            <button
              type="button"
              onClick={() =>
                primaryAdvisory.targetSection === 'overview'
                  ? onNavigateTab('map')
                  : onNavigateDetail(primaryAdvisory.targetSection)
              }
              className="touch-press px-3 py-1.5 rounded-xl bg-slate-950/35 hover:bg-slate-950/50 backdrop-blur-md border border-white/15 inline-flex items-center gap-2 text-xs font-medium text-amber-200 cursor-pointer max-w-[75%]"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{primaryAdvisory.title}</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={() => setCustomizeOpen((v) => !v)}
            aria-expanded={customizeOpen}
            aria-label="Personnaliser"
            data-testid="customize-dashboard-btn"
            className="touch-press w-10 h-10 sm:w-9 sm:h-9 rounded-xl bg-slate-950/30 hover:bg-slate-950/50 backdrop-blur-md border border-white/15 inline-flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <LayoutGrid className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Center Sculptural Temperature Anchor floating directly on the animated sky */}
        <div className="my-auto py-3 sm:py-12 flex flex-col items-center text-center select-none">
          <h1 className="text-2xl sm:text-4xl font-medium tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)]">
            {location.name}
          </h1>

          <div className="mt-1.5 sm:mt-3 flex items-center justify-center gap-3">
            <span
              data-testid="hero-current-temp"
              className="text-[5.25rem] sm:text-8xl lg:text-[7.5rem] font-extralight tracking-tighter tabular-nums font-[var(--font-display)] text-white leading-none drop-shadow-[0_4px_24px_rgba(0,0,0,0.32)]"
            >
              {formatTempShort(current.temperature, unit)}
            </span>
          </div>

          <div className="mt-3 flex items-center justify-center gap-2.5 text-sm sm:text-base text-white/95 drop-shadow-[0_1px_8px_rgba(0,0,0,0.35)]">
            <span className="animate-float-gentle inline-flex items-center justify-center">
              <WeatherIcon
                code={current.weatherCode}
                isDay={current.isDay}
                className="w-5 h-5 sm:w-6 sm:h-6 shrink-0"
              />
            </span>
            <span className="font-medium">{wmo.shortLabel}</span>
            {today && (
              <span className="font-mono tabular-nums text-white/80 text-xs sm:text-sm ml-1">
                ↓{formatTempShort(today.temperatureMin, unit)} · ↑{formatTempShort(today.temperatureMax, unit)}
              </span>
            )}
          </div>

          {/* Ultra-minimal 4-icon numeric bar (zero filler text) */}
          <div className="glass-surface mt-6 grid grid-cols-2 sm:inline-flex items-center justify-items-center sm:justify-center gap-x-4 gap-y-1.5 sm:gap-3 px-4 py-2.5 sm:py-2 rounded-2xl bg-slate-950/30 backdrop-blur-md border border-white/15 text-xs sm:text-sm font-mono tabular-nums text-white/95">
            <button
              type="button"
              onClick={() => onNavigateDetail('sounding')}
              aria-label="Vent"
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 hover:text-sky-200 transition-colors cursor-pointer touch-press"
            >
              <Navigation
                className="w-3.5 h-3.5 text-sky-200 shrink-0"
                style={{ transform: `rotate(${(current.windDirection10m + 180) % 360}deg)` }}
                aria-hidden="true"
              />
              <span>{formatWind(current.windSpeed10m, unit)}</span>
            </button>
            <span aria-hidden="true" className="hidden sm:inline text-white/25">·</span>
            <button
              type="button"
              onClick={() => onNavigateDetail('air')}
              aria-label="Humidité"
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 hover:text-sky-200 transition-colors cursor-pointer touch-press"
            >
              <Droplets className="w-3.5 h-3.5 text-cyan-200 shrink-0" aria-hidden="true" />
              <span>{Math.round(current.relativeHumidity)}%</span>
            </button>
            <span aria-hidden="true" className="hidden sm:inline text-white/25">·</span>
            <button
              type="button"
              onClick={() => onNavigateDetail('nowcast15')}
              aria-label="Précipitations 24 h"
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 hover:text-sky-200 transition-colors cursor-pointer touch-press"
            >
              <Thermometer className="w-3.5 h-3.5 text-amber-200 shrink-0" aria-hidden="true" />
              <span>{formatTempShort(current.apparentTemperature, unit)}</span>
            </button>
            <span aria-hidden="true" className="hidden sm:inline text-white/25">·</span>
            <button
              type="button"
              onClick={() => onNavigateDetail('sounding')}
              aria-label="Pression"
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 hover:text-sky-200 transition-colors cursor-pointer touch-press"
            >
              <Gauge className="w-3.5 h-3.5 text-indigo-200 shrink-0" aria-hidden="true" />
              <span>{formatPressure(current.pressureMsl, unit)}</span>
            </button>
          </div>
        </div>

        {/* Bottom-of-screen translucent 24h / 15m strip anchored over the full-screen sky */}
        {layoutConfig.hourlyStrip && (
          <div className="glass-surface rounded-2xl bg-slate-950/34 backdrop-blur-xl border border-white/15 px-3.5 py-3 sm:px-5 sm:py-3.5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div
                role="group"
                aria-label="Résolution"
                className="inline-flex items-center p-0.5 bg-white/10 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => {
                    setStripMode('24h');
                    setSelected15Idx(null);
                  }}
                  aria-pressed={stripMode === '24h'}
                  className={`touch-press px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    stripMode === '24h' ? 'bg-white text-slate-950 shadow-xs' : 'text-white/75 hover:text-white'
                  }`}
                >
                  24 h
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStripMode('15m');
                    setSelectedHourIdx(null);
                  }}
                  aria-pressed={stripMode === '15m'}
                  className={`touch-press px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    stripMode === '15m' ? 'bg-white text-slate-950 shadow-xs' : 'text-white/75 hover:text-white'
                  }`}
                >
                  15 min
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onNavigateTab('analysis', { analysisSub: 'charts', chartPresetId: 'temp-rain' })
                }
                className="group inline-flex items-center gap-1 text-xs font-medium text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                <span>Analyses</span>
                <ChevronRight
                  className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </button>
            </div>

            {stripMode === '15m' && minutely15.length > 0 ? (
              <>
                <div className="mobile-snap-row flex items-stretch gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {minutely15.slice(0, 16).map((m, idx) => {
                    const selected = idx === selected15Idx;
                    return (
                      <button
                        key={m.time}
                        type="button"
                        onClick={() => setSelected15Idx(selected ? null : idx)}
                        aria-pressed={selected}
                        className={`touch-press min-w-[62px] px-2 py-2 rounded-xl border text-center transition-colors flex flex-col items-center justify-between gap-1 shrink-0 cursor-pointer ${
                          selected
                            ? 'border-white/50 bg-white/20'
                            : 'border-transparent hover:bg-white/10'
                        }`}
                      >
                        <span className="text-[11px] font-mono tabular-nums text-white/70">
                          {formatTimeFr(m.time)}
                        </span>
                        <WeatherIcon code={m.weatherCode} isDay={m.isDay} className="w-5 h-5" />
                        <span className="text-sm font-semibold font-mono tabular-nums text-white">
                          {formatTempShort(m.temperature, unit)}
                        </span>
                        {m.precipitation > 0 && (
                          <span className="text-[10px] font-mono tabular-nums text-sky-200">
                            {formatPrecip(m.precipitation, unit)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {active15 && (
                  <div className="mt-2.5 pt-2.5 border-t border-white/12 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-white/90">
                    <span>{formatTimeFr(active15.time)} · {formatTemp(active15.temperature, unit, 1)}</span>
                    <span>{formatWind(active15.windSpeed10m, unit)} · {formatPrecip(active15.precipitation, unit)}</span>
                    <button
                      type="button"
                      onClick={() => setSelected15Idx(null)}
                      aria-label="Fermer"
                      className="text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="mobile-snap-row flex items-stretch gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {hourly.slice(0, 24).map((h, idx) => {
                    const selected = idx === selectedHourIdx;
                    return (
                      <button
                        key={h.time}
                        type="button"
                        onClick={() => setSelectedHourIdx(selected ? null : idx)}
                        aria-pressed={selected}
                        aria-label={`${idx === 0 ? 'Maintenant' : formatHourFr(h.time)}, ${formatTemp(h.temperature, unit)}`}
                        className={`touch-press min-w-[60px] px-2 py-2 rounded-xl border text-center transition-colors flex flex-col items-center justify-between gap-1 shrink-0 cursor-pointer ${
                          selected
                            ? 'border-white/50 bg-white/20'
                            : 'border-transparent hover:bg-white/10'
                        }`}
                      >
                        <span className="text-[11px] font-mono tabular-nums text-white/70">
                          {idx === 0 ? 'Maint.' : formatHourFr(h.time)}
                        </span>
                        <WeatherIcon code={h.weatherCode} isDay={h.isDay} className="w-5 h-5" />
                        <span className="text-sm font-semibold font-mono tabular-nums text-white">
                          {formatTempShort(h.temperature, unit)}
                        </span>
                        {h.precipitationProbability >= 20 && (
                          <span className="text-[10px] font-mono tabular-nums text-sky-200">
                            {Math.round(h.precipitationProbability)}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {activeHour && (
                  <div className="mt-2.5 pt-2.5 border-t border-white/12 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-white/90">
                    <span>{formatTimeFr(activeHour.time)} · {formatTemp(activeHour.temperature, unit, 1)}</span>
                    <span>{formatWind(activeHour.windSpeed10m, unit)} · UV {safeFixed(activeHour.uvIndex, 1, '0.0')} · {Math.round(activeHour.cloudCover)}%</span>
                    <button
                      type="button"
                      onClick={() => setSelectedHourIdx(null)}
                      aria-label="Fermer"
                      className="text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Optional Customization Panel (opened only on click) */}
      {customizeOpen && (
        <section
          aria-label="Personnaliser"
          data-testid="customize-dashboard-panel"
          className="rounded-2xl bg-slate-950/55 backdrop-blur-xl border border-white/15 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Blocs affichés</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetLayout}
                className="text-xs text-white/70 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Défaut</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                aria-label="Fermer"
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {DASHBOARD_BLOCKS_META.map((block) => {
              const enabled = layoutConfig[block.id];
              return (
                <button
                  key={block.id}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  data-testid={`toggle-block-${block.id}`}
                  onClick={() => handleToggleLayoutBlock(block.id)}
                  className={`text-left px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors ${
                    enabled
                      ? 'border-sky-400/60 bg-sky-500/20 text-white'
                      : 'border-white/12 bg-white/5 text-white/60 hover:text-white'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border shrink-0 ${
                      enabled ? 'bg-sky-500 border-sky-400 text-white' : 'border-white/30'
                    }`}
                  >
                    {enabled && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                  </span>
                  <span className="truncate">{block.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Below the fold: Minimal Frosted Glass Forecast + Icon Metrics (Zero Walls of Text) */}
      {layoutConfig.forecastAndBrief && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 7 j / 16 j Compact Visual Forecast */}
          <section className="glass-surface lg:col-span-7 rounded-2xl bg-slate-950/38 backdrop-blur-xl border border-white/15 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h2 className="text-sm font-semibold text-white">{forecastDaysCount} jours</h2>
              <div className="inline-flex items-center p-0.5 bg-white/10 rounded-lg">
                <button
                  type="button"
                  onClick={() => setForecastDaysCount(7)}
                  aria-pressed={forecastDaysCount === 7}
                  className={`touch-press px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    forecastDaysCount === 7 ? 'bg-white text-slate-950 shadow-xs' : 'text-white/75 hover:text-white'
                  }`}
                >
                  7 j
                </button>
                <button
                  type="button"
                  onClick={() => setForecastDaysCount(16)}
                  aria-pressed={forecastDaysCount === 16}
                  className={`touch-press px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    forecastDaysCount === 16 ? 'bg-white text-slate-950 shadow-xs' : 'text-white/75 hover:text-white'
                  }`}
                >
                  16 j
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/10">
              {displayedDays.map((day, idx) => {
                const leftPct = ((day.temperatureMin - globalMin) / tempRange) * 100;
                const widthPct = Math.max(8, ((day.temperatureMax - day.temperatureMin) / tempRange) * 100);
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelectedDayIndex(idx)}
                    aria-label={formatDayNameFr(day.date, idx)}
                    className="group w-full min-h-[46px] py-2 px-2 -mx-2 rounded-xl hover:bg-white/10 transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <span className="w-24 sm:w-28 text-sm font-medium text-white truncate shrink-0">
                      {formatDayNameFr(day.date, idx)}
                    </span>

                    <div className="flex items-center gap-1.5 w-14 shrink-0">
                      <WeatherIcon code={day.weatherCode} isDay className="w-4 h-4 shrink-0" />
                      <span className="text-[11px] font-mono tabular-nums text-sky-200">
                        {day.precipitationProbabilityMax >= 20
                          ? `${Math.round(day.precipitationProbabilityMax)}%`
                          : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-1 min-w-[88px]">
                      <span className="text-xs font-mono tabular-nums text-white/65 w-7 text-right shrink-0">
                        {formatTempShort(day.temperatureMin, unit)}
                      </span>
                      <div className="flex-1 h-1.5 bg-white/15 rounded-full relative overflow-hidden">
                        <div
                          className="animate-bar-grow absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-sky-300 to-amber-300"
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            animationDelay: `${Math.min(idx, 7) * 35}ms`,
                          }}
                        />
                      </div>
                      <span className="text-xs font-mono tabular-nums font-semibold text-white w-7 shrink-0">
                        {formatTempShort(day.temperatureMax, unit)}
                      </span>
                    </div>

                    <ChevronRight
                      className="w-4 h-4 text-white/45 group-hover:text-white/85 group-hover:translate-x-0.5 transition-all duration-200 shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Compact 6-Tile Visual Icon+Number Grid (Click to open details) */}
          <section aria-label="Indicateurs" className="lg:col-span-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigateDetail('air')}
              style={{ ['--stagger-i' as string]: 0 }}
              className="glass-surface animate-stagger card-hover-lift text-left rounded-2xl bg-slate-950/38 hover:bg-slate-950/52 backdrop-blur-xl border border-white/15 p-3.5 sm:p-4 cursor-pointer space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>Air</span>
                <Wind className="w-4 h-4 text-emerald-300" aria-hidden="true" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-white">
                {airQuality.current?.europeanAqi !== null && airQuality.current?.europeanAqi !== undefined
                  ? Math.round(airQuality.current.europeanAqi)
                  : '—'}
              </p>
              <p className="text-xs text-white/75 truncate">{aqiInfo.label}</p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDetail('solar')}
              style={{ ['--stagger-i' as string]: 1 }}
              className="glass-surface animate-stagger card-hover-lift text-left rounded-2xl bg-slate-950/38 hover:bg-slate-950/52 backdrop-blur-xl border border-white/15 p-3.5 sm:p-4 cursor-pointer space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>UV</span>
                <Sun className="w-4 h-4 text-amber-300" aria-hidden="true" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-white">
                {today ? safeFixed(today.uvIndexMax, 1) : '—'}
              </p>
              <p className="text-xs text-white/75 truncate">{uvInfo.label}</p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDetail('solar')}
              style={{ ['--stagger-i' as string]: 2 }}
              className="glass-surface animate-stagger card-hover-lift text-left rounded-2xl bg-slate-950/38 hover:bg-slate-950/52 backdrop-blur-xl border border-white/15 p-3.5 sm:p-4 cursor-pointer space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>Soleil</span>
                <Sunrise className="w-4 h-4 text-amber-200" aria-hidden="true" />
              </div>
              <p className="text-lg font-semibold font-mono tabular-nums text-white">
                {today ? formatTimeFr(today.sunrise) : '—'}
              </p>
              <p className="text-xs font-mono tabular-nums text-white/75 inline-flex items-center gap-1">
                <Sunset className="w-3 h-3 text-orange-200" aria-hidden="true" />
                {today ? formatTimeFr(today.sunset) : '—'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDetail('nowcast15')}
              style={{ ['--stagger-i' as string]: 3 }}
              className="glass-surface animate-stagger card-hover-lift text-left rounded-2xl bg-slate-950/38 hover:bg-slate-950/52 backdrop-blur-xl border border-white/15 p-3.5 sm:p-4 cursor-pointer space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>Pluie 24 h</span>
                <Droplets className="w-4 h-4 text-sky-300" aria-hidden="true" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-white">
                {formatPrecip(next24hPrecip, unit)}
              </p>
              <p className="text-xs font-mono tabular-nums text-white/75">
                {Math.round(current.cloudCover)}% nuages
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('map')}
              style={{ ['--stagger-i' as string]: 4 }}
              className="glass-surface animate-stagger card-hover-lift text-left rounded-2xl bg-slate-950/38 hover:bg-slate-950/52 backdrop-blur-xl border border-white/15 p-3.5 sm:p-4 cursor-pointer space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>Globe 3D</span>
                <Orbit className="w-4 h-4 text-sky-300" aria-hidden="true" />
              </div>
              <p className="text-base font-semibold text-white">Explorer</p>
              <p className="text-xs text-white/70">Radar & Vent</p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('planet', { planetSub: 'space' })}
              style={{ ['--stagger-i' as string]: 5 }}
              className="glass-surface animate-stagger card-hover-lift text-left rounded-2xl bg-slate-950/38 hover:bg-slate-950/52 backdrop-blur-xl border border-white/15 p-3.5 sm:p-4 cursor-pointer space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>Espace</span>
                <Orbit className="w-4 h-4 text-emerald-300" aria-hidden="true" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-white">
                Kp {spaceWeather.kpIndex !== null ? spaceWeather.kpIndex.toFixed(1) : '—'}
              </p>
              <p className="text-xs text-white/75 truncate">Aurores {auroraInfo.probabilityPct}%</p>
            </button>
          </section>
        </div>
      )}

      {/* Optional Summary Widget (only shown if user enables it in Customize) */}
      {layoutConfig.summaryWidget && customizeOpen && (
        <DashboardWidget
          bundle={bundle}
          unit={unit}
          onNavigateDetail={onNavigateDetail}
          onHide={() => handleToggleLayoutBlock('summaryWidget')}
        />
      )}

      {/* Day Detail Drawer */}
      <DayDetailDrawer
        day={selectedDay}
        dayIndex={selectedDayIndex ?? 0}
        hourlyForDay={hourlyForSelectedDay}
        unit={unit}
        onClose={() => setSelectedDayIndex(null)}
        onAskAiAboutDay={onAskAi}
      />
    </div>
  );
}
