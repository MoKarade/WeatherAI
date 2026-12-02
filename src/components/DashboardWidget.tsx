import { ChevronRight, EyeOff, Sun, Wind } from 'lucide-react';
import type { CompleteWeatherBundle, DetailSection, UnitSystem } from '../types/weather';
import {
  degreesToCompassFr,
  formatTemp,
  formatTempShort,
  formatWind,
  getEuropeanAqiInfo,
  getUvInfo,
  getWmoInfo,
} from '../utils/weatherMath';
import { WeatherIcon } from './WeatherIcon';

interface DashboardWidgetProps {
  bundle: CompleteWeatherBundle;
  unit: UnitSystem;
  onNavigateDetail: (section: DetailSection) => void;
  onHide?: () => void;
}

function getAqiBarColor(aqi: number | null | undefined): string {
  if (aqi === null || aqi === undefined) return 'bg-slate-400';
  if (aqi <= 20) return 'bg-emerald-500';
  if (aqi <= 40) return 'bg-sky-500';
  if (aqi <= 60) return 'bg-amber-500';
  if (aqi <= 80) return 'bg-orange-500';
  return 'bg-rose-500';
}

function getAqiToneText(aqi: number | null | undefined): string {
  if (aqi === null || aqi === undefined) return 'text-slate-600 dark:text-slate-400';
  if (aqi <= 20) return 'text-emerald-700 dark:text-emerald-300';
  if (aqi <= 40) return 'text-sky-700 dark:text-sky-300';
  if (aqi <= 60) return 'text-amber-700 dark:text-amber-300';
  if (aqi <= 80) return 'text-orange-700 dark:text-orange-300';
  return 'text-rose-700 dark:text-rose-300';
}

function getUvBarColor(uv: number): string {
  if (uv < 3) return 'bg-emerald-500';
  if (uv < 6) return 'bg-amber-400';
  if (uv < 8) return 'bg-orange-500';
  if (uv < 11) return 'bg-rose-500';
  return 'bg-fuchsia-600';
}

function getUvToneText(uv: number): string {
  if (uv < 3) return 'text-emerald-700 dark:text-emerald-300';
  if (uv < 6) return 'text-amber-700 dark:text-amber-300';
  if (uv < 8) return 'text-orange-700 dark:text-orange-300';
  if (uv < 11) return 'text-rose-700 dark:text-rose-300';
  return 'text-fuchsia-700 dark:text-fuchsia-300';
}

export function DashboardWidget({
  bundle,
  unit,
  onNavigateDetail,
  onHide,
}: DashboardWidgetProps) {
  const { current, location, daily, hourly, airQuality } = bundle;
  const today = daily[0];
  const h0 = hourly[0];
  const wmo = getWmoInfo(current.weatherCode, current.isDay);

  const eaqi = airQuality.current?.europeanAqi ?? null;
  const aqiInfo = getEuropeanAqiInfo(eaqi);
  const aqiPct = eaqi !== null ? Math.min(100, Math.max(6, Math.round((eaqi / 100) * 100))) : 0;

  const currentUv = h0?.uvIndex ?? 0;
  const maxUvToday = today?.uvIndexMax ?? currentUv;
  const displayUv = Math.max(currentUv, 0);
  const uvInfo = getUvInfo(current.isDay ? displayUv : maxUvToday);
  const uvPct = Math.min(100, Math.max(4, Math.round((maxUvToday / 11) * 100)));

  return (
    <section
      aria-label="Widget synthèse météo, qualité de l’air et UV"
      data-testid="dashboard-summary-widget"
      className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="flex items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white tracking-tight truncate">
            Synthèse rapide · {location.name}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
            Météo actuelle, qualité de l’air et exposition UV en un coup d’œil
          </p>
        </div>

        {onHide && (
          <button
            type="button"
            onClick={onHide}
            aria-label="Masquer le widget synthèse"
            className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <EyeOff className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Masquer</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800 pt-3.5 sm:pt-4">
        {/* Column 1: Current Weather */}
        <button
          type="button"
          onClick={() => onNavigateDetail('nowcast15')}
          className="text-left pb-4 md:pb-0 md:pr-6 group cursor-pointer flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Météo actuelle
            </span>
            <ChevronRight
              className="w-4 h-4 text-slate-400 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white">
                {formatTemp(current.temperature, unit)}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Ressenti {formatTemp(current.apparentTemperature, unit)}
              </span>
            </div>
            <WeatherIcon code={current.weatherCode} isDay={current.isDay} className="w-7 h-7 shrink-0" />
          </div>

          <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
            <p className="font-medium text-slate-800 dark:text-slate-100 truncate">{wmo.label}</p>
            <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              Vent {formatWind(current.windSpeed10m, unit)} {degreesToCompassFr(current.windDirection10m)} · Humidité {Math.round(current.relativeHumidity)} %
              {today ? ` · ${formatTempShort(today.temperatureMin, unit)} / ${formatTempShort(today.temperatureMax, unit)}` : ''}
            </p>
          </div>
        </button>

        {/* Column 2: Air Quality Index */}
        <button
          type="button"
          onClick={() => onNavigateDetail('air')}
          className="text-left py-4 md:py-0 md:px-6 group cursor-pointer flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Qualité de l’air (EAQI)</span>
            </span>
            <ChevronRight
              className="w-4 h-4 text-slate-400 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white">
                {eaqi !== null ? Math.round(eaqi) : '—'}
              </span>
              <span className={`text-xs font-semibold ${getAqiToneText(eaqi)}`}>
                {aqiInfo.label}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${getAqiBarColor(eaqi)}`}
                style={{ width: `${aqiPct}%` }}
              />
            </div>
          </div>

          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
            PM2.5 {airQuality.current?.pm25 !== null && airQuality.current?.pm25 !== undefined ? `${airQuality.current.pm25.toFixed(1)}` : '—'} · PM10 {airQuality.current?.pm10 !== null && airQuality.current?.pm10 !== undefined ? `${airQuality.current.pm10.toFixed(1)}` : '—'} · O₃ {airQuality.current?.ozone !== null && airQuality.current?.ozone !== undefined ? `${Math.round(airQuality.current.ozone)}` : '—'} µg/m³
          </p>
        </button>

        {/* Column 3: UV Level */}
        <button
          type="button"
          onClick={() => onNavigateDetail('solar')}
          className="text-left pt-4 md:pt-0 md:pl-6 group cursor-pointer flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              <span>Indice UV</span>
            </span>
            <ChevronRight
              className="w-4 h-4 text-slate-400 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white">
                {displayUv.toFixed(1)}
              </span>
              <span className={`text-xs font-semibold ${getUvToneText(current.isDay ? displayUv : maxUvToday)}`}>
                {current.isDay ? uvInfo.label : `Nuit · Pic ${maxUvToday.toFixed(1)}`}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${getUvBarColor(maxUvToday)}`}
                style={{ width: `${uvPct}%` }}
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {maxUvToday >= 6
              ? `Pic ${maxUvToday.toFixed(1)} aujourd’hui · Protection solaire conseillée`
              : maxUvToday >= 3
                ? `Pic ${maxUvToday.toFixed(1)} aujourd’hui · Exposition modérée à midi`
                : `Pic ${maxUvToday.toFixed(1)} aujourd’hui · Rayonnement UV faible`}
          </p>
        </button>
      </div>
    </section>
  );
}
