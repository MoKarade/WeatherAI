import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { DailyPoint, HourlyPoint, UnitSystem } from '../types/weather';
import {
  degreesToCompassFr,
  formatDayNameFr,
  formatDurationSeconds,
  formatHourFr,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatTimeFr,
  formatVisibility,
  formatWind,
  getCapeInfo,
  getUvInfo,
  getWmoInfo,
} from '../utils/weatherMath';
import { WeatherIcon } from './WeatherIcon';
import { safeFixed } from '../utils/safeFormat';

interface DayDetailDrawerProps {
  day: DailyPoint | null;
  dayIndex: number;
  hourlyForDay: HourlyPoint[];
  unit: UnitSystem;
  onClose: () => void;
  onAskAiAboutDay: (prompt: string) => void;
}

export function DayDetailDrawer({
  day,
  dayIndex,
  hourlyForDay,
  unit,
  onClose,
  onAskAiAboutDay,
}: DayDetailDrawerProps) {
  if (!day) return null;

  const wmo = getWmoInfo(day.weatherCode, true);
  const uv = getUvInfo(day.uvIndexMax);
  const dayTitle = formatDayNameFr(day.date, dayIndex);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-slate-950/55"
      role="dialog"
      aria-modal="true"
      aria-label={`Détails météorologiques pour ${dayTitle}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl bg-white dark:bg-[#111827] h-[88dvh] sm:h-full rounded-t-3xl sm:rounded-none overflow-y-auto border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col animate-sheet-up sm:animate-none pb-safe">
        <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5"
          />
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {day.date} · Détail journalier
              </p>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {dayTitle} — {wmo.label}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le détail journalier"
              className="w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6 flex-1">
          {/* Summary KPI strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Températures</p>
              <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatTemp(day.temperatureMin, unit)} / {formatTemp(day.temperatureMax, unit)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Ressenti {formatTemp(day.apparentTemperatureMin, unit)} · {formatTemp(day.apparentTemperatureMax, unit)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Précipitations</p>
              <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatPrecip(day.precipitationSum, unit)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Prob. {Math.round(day.precipitationProbabilityMax)}% · {Math.round(day.precipitationHours)}h
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Vent & Rafales</p>
              <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatWind(day.windSpeedMax, unit)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Rafales {formatWind(day.windGustsMax, unit)} · {degreesToCompassFr(day.windDirectionDominant)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">UV & Soleil</p>
              <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                UV {safeFixed(day.uvIndexMax, 1)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {uv.label} · {safeFixed(day.shortwaveRadiationSum, 1)} MJ/m²
              </p>
            </div>
          </div>

          {/* Ephemeris & Water balance */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-6 border-b border-slate-200 dark:border-slate-800 text-sm">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Lever / Coucher</p>
              <p className="mt-1 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {formatTimeFr(day.sunrise)} · {formatTimeFr(day.sunset)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Durée du jour</p>
              <p className="mt-1 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {formatDurationSeconds(day.daylightDuration)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Ensoleillement</p>
              <p className="mt-1 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {formatDurationSeconds(day.sunshineDuration)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Évapotranspiration ET0</p>
              <p className="mt-1 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {safeFixed(day.et0FaoSum, 2)} mm
              </p>
            </div>
          </div>

          {/* Hourly breakdown if available (first 7 days) */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Détail heure par heure
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAskAiAboutDay(
                    `Fais-moi un bilan complet et des conseils pratiques pour ${dayTitle} (${day.date}) : températures, risque de pluie, vent, UV et activités conseillées.`
                  );
                }}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Analyser cette journée avec l'IA
              </button>
            </div>

            {hourlyForDay.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                La résolution horaire détaillée est disponible pour les 7 prochains jours. Les tendances journalières complètes ci-dessus couvrent jusqu'à 16 jours.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3 font-medium">Heure</th>
                      <th className="py-2.5 px-3 font-medium">Temps</th>
                      <th className="py-2.5 px-3 font-medium text-right">Temp.</th>
                      <th className="py-2.5 px-3 font-medium text-right">Pluie</th>
                      <th className="py-2.5 px-3 font-medium text-right">Vent</th>
                      <th className="py-2.5 px-3 font-medium text-right">Pression</th>
                      <th className="py-2.5 px-3 font-medium text-right">Visib.</th>
                      <th className="py-2.5 px-3 font-medium text-right">CAPE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {hourlyForDay.map((h) => {
                      const cape = getCapeInfo(h.cape);
                      return (
                        <tr
                          key={h.time}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200"
                        >
                          <td className="py-2 px-3 font-medium">{formatHourFr(h.time)}</td>
                          <td className="py-2 px-3 font-sans">
                            <span className="inline-flex items-center gap-1.5">
                              <WeatherIcon code={h.weatherCode} isDay={h.isDay} className="w-4 h-4 shrink-0" />
                              <span className="truncate max-w-[110px]">
                                {getWmoInfo(h.weatherCode, h.isDay).shortLabel}
                              </span>
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-semibold">
                            {formatTemp(h.temperature, unit, 1)}
                          </td>
                          <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-400">
                            {h.precipitation > 0 ? formatPrecip(h.precipitation, unit) : `${Math.round(h.precipitationProbability)}%`}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {formatWind(h.windSpeed10m, unit)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400">
                            {formatPressure(h.pressureMsl, unit)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400">
                            {formatVisibility(h.visibility, unit)}
                          </td>
                          <td className="py-2 px-3 text-right" title={cape.label}>
                            {Math.round(h.cape)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
