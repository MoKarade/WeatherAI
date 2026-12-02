import { ArrowDownRight, ArrowRight, ArrowUpRight, Droplets, Gauge, Navigation, Sunrise, Sunset, Thermometer } from 'lucide-react';
import type { CompleteWeatherBundle, DailyPoint, DetailSection, UnitSystem } from '../types/weather';
import {
  degreesToCompassFr,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatTempShort,
  formatTimeFr,
  formatWind,
  getWmoInfo,
} from '../utils/weatherMath';
import { WeatherIcon } from './WeatherIcon';

interface AtmosphericSkyHeroProps {
  bundle: CompleteWeatherBundle;
  today?: DailyPoint;
  unit: UnitSystem;
  next24hPrecip: number;
  next24hMaxProb: number;
  dewPoint: number | null;
  pressureTrend: { label: string; trend: 'rising' | 'falling' | 'steady' };
  onNavigateDetail: (section: DetailSection) => void;
}

type SkyAtmosphere = 'clear-day' | 'clear-night' | 'cloudy-day' | 'cloudy-night' | 'rain' | 'snow' | 'storm';

function resolveSkyAtmosphere(code: number, isDay: boolean, tempC: number): SkyAtmosphere {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86 || (tempC <= 0.5 && code >= 51)) {
    return 'snow';
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 0 || code === 1) return isDay ? 'clear-day' : 'clear-night';
  return isDay ? 'cloudy-day' : 'cloudy-night';
}

const SKY_THEMES: Record<SkyAtmosphere, { bg: string; accentGlow: string }> = {
  'clear-day': {
    bg: 'bg-gradient-to-br from-[#1d6fa5] via-[#2b8bc6] to-[#1a4e7a]',
    accentGlow: 'bg-amber-200/35',
  },
  'clear-night': {
    bg: 'bg-gradient-to-br from-[#0b132b] via-[#152245] to-[#1c2b52]',
    accentGlow: 'bg-sky-300/18',
  },
  'cloudy-day': {
    bg: 'bg-gradient-to-br from-[#37516d] via-[#4c6985] to-[#2c3f57]',
    accentGlow: 'bg-slate-200/20',
  },
  'cloudy-night': {
    bg: 'bg-gradient-to-br from-[#11192e] via-[#1d2942] to-[#152035]',
    accentGlow: 'bg-indigo-300/14',
  },
  rain: {
    bg: 'bg-gradient-to-br from-[#1b2d45] via-[#27405e] to-[#162436]',
    accentGlow: 'bg-cyan-300/18',
  },
  snow: {
    bg: 'bg-gradient-to-br from-[#23395b] via-[#34547a] to-[#1e314d]',
    accentGlow: 'bg-sky-100/25',
  },
  storm: {
    bg: 'bg-gradient-to-br from-[#1a1a35] via-[#2a274f] to-[#121629]',
    accentGlow: 'bg-violet-300/22',
  },
};

const RAIN_STREAKS = [8, 17, 26, 35, 44, 53, 62, 71, 80, 89, 94];
const SNOW_FLAKES = [6, 14, 22, 31, 40, 49, 58, 67, 76, 85, 92];
const NIGHT_STARS = [
  { x: 12, y: 18, s: 2, d: 0 },
  { x: 24, y: 34, s: 1.5, d: 1.1 },
  { x: 38, y: 14, s: 2.2, d: 2.0 },
  { x: 52, y: 26, s: 1.5, d: 0.7 },
  { x: 66, y: 16, s: 2.4, d: 1.8 },
  { x: 78, y: 30, s: 1.5, d: 2.6 },
  { x: 88, y: 19, s: 2, d: 0.4 },
  { x: 44, y: 42, s: 1.5, d: 1.4 },
  { x: 92, y: 44, s: 1.8, d: 2.1 },
];

function computeDaylightProgress(currentTime: string, sunrise?: string, sunset?: string): number | null {
  if (!sunrise || !sunset) return null;
  const parseHm = (iso: string): number | null => {
    const m = iso.match(/T(\d{2}):(\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const nowMin = parseHm(currentTime);
  const riseMin = parseHm(sunrise);
  const setMin = parseHm(sunset);
  if (nowMin === null || riseMin === null || setMin === null || setMin <= riseMin) return null;
  return Math.max(0, Math.min(1, (nowMin - riseMin) / (setMin - riseMin)));
}

export function AtmosphericSkyHero({
  bundle,
  today,
  unit,
  next24hPrecip,
  next24hMaxProb,
  dewPoint,
  pressureTrend,
  onNavigateDetail,
}: AtmosphericSkyHeroProps) {
  const { current, location } = bundle;
  const wmo = getWmoInfo(current.weatherCode, current.isDay);
  const atmosphere = resolveSkyAtmosphere(current.weatherCode, current.isDay, current.temperature);
  const theme = SKY_THEMES[atmosphere];
  const sunProgress = computeDaylightProgress(current.time, today?.sunrise, today?.sunset);

  return (
    <section
      aria-label={`Conditions actuelles à ${location.name}`}
      className={`relative overflow-hidden rounded-2xl ${theme.bg} text-white shadow-sm`}
    >
      {/* Living Atmospheric Sky Backdrop (Compositor-only GPU transforms & opacity) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Ambient zenith radial light */}
        <div
          className={`absolute -top-24 -right-20 w-80 h-80 rounded-full blur-3xl ${theme.accentGlow} ${
            atmosphere === 'clear-day' ? 'animate-sky-sun' : ''
          }`}
        />
        <div className="absolute -bottom-28 -left-24 w-96 h-72 rounded-full blur-3xl bg-black/20" />

        {/* Calm twinkling stars on clear/partly clear nights */}
        {(atmosphere === 'clear-night' || atmosphere === 'cloudy-night') &&
          NIGHT_STARS.map((st, idx) => (
            <span
              key={idx}
              className="absolute rounded-full bg-white animate-sky-star"
              style={{
                left: `${st.x}%`,
                top: `${st.y}%`,
                width: `${st.s}px`,
                height: `${st.s}px`,
                animationDelay: `${st.d}s`,
              }}
            />
          ))}

        {/* Soft drifting cloud layers */}
        {(atmosphere === 'cloudy-day' ||
          atmosphere === 'cloudy-night' ||
          atmosphere === 'rain' ||
          atmosphere === 'snow' ||
          atmosphere === 'storm') && (
          <>
            <div className="absolute top-6 left-[8%] w-72 h-24 rounded-full bg-white/[0.08] blur-2xl animate-sky-cloud" />
            <div className="absolute top-16 right-[14%] w-96 h-28 rounded-full bg-white/[0.06] blur-2xl animate-sky-cloud-slow" />
          </>
        )}

        {/* Crisp falling rain streaks */}
        {(atmosphere === 'rain' || atmosphere === 'storm') &&
          RAIN_STREAKS.map((xPct, idx) => (
            <span
              key={idx}
              className="absolute top-0 w-[1.5px] h-7 rounded-full bg-gradient-to-b from-transparent via-sky-200/75 to-white/40 animate-sky-rain"
              style={{
                left: `${xPct}%`,
                animationDelay: `${(idx * 0.21) % 1.3}s`,
                animationDuration: `${1.15 + (idx % 3) * 0.2}s`,
              }}
            />
          ))}

        {/* Soft drifting snow crystals */}
        {atmosphere === 'snow' &&
          SNOW_FLAKES.map((xPct, idx) => (
            <span
              key={idx}
              className="absolute top-0 rounded-full bg-white/80 animate-sky-snow"
              style={{
                left: `${xPct}%`,
                width: `${3 + (idx % 3)}px`,
                height: `${3 + (idx % 3)}px`,
                animationDelay: `${(idx * 0.65) % 4.8}s`,
                animationDuration: `${4.6 + (idx % 4) * 0.7}s`,
              }}
            />
          ))}
      </div>

      {/* Main Editorial Content */}
      <div className="relative z-10 p-4 sm:p-8 lg:p-9">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5 sm:gap-8">
          {/* Left: Location & Sculptural Temperature Anchor */}
          <div className="space-y-3.5 sm:space-y-4 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-white/75">
              <span>{[location.admin1, location.country].filter(Boolean).join(', ') || 'Position GPS'}</span>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span className="font-mono tabular-nums">
                {formatTimeFr(current.time)} ({bundle.timezoneAbbreviation})
              </span>
              {location.elevation !== undefined && (
                <>
                  <span aria-hidden="true" className="opacity-50">·</span>
                  <span className="font-mono tabular-nums">Alt. {Math.round(location.elevation)} m</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-6 sm:gap-x-8 gap-y-3 sm:gap-y-4">
              <div className="space-y-1 min-w-0">
                <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white truncate">
                  {location.name}
                </h1>
                <div className="flex items-center gap-2 text-sm sm:text-base text-white/90">
                  <WeatherIcon code={current.weatherCode} isDay={current.isDay} className="w-5 h-5 sm:w-6 sm:h-6 shrink-0 drop-shadow-xs" />
                  <span>{wmo.label}</span>
                </div>
              </div>

              <div className="flex items-baseline gap-4 sm:gap-5">
                <span
                  data-testid="hero-current-temp"
                  className="text-5xl sm:text-7xl font-light tracking-tighter tabular-nums font-[var(--font-display)] text-white leading-none"
                >
                  {formatTemp(current.temperature, unit)}
                </span>
                <div className="space-y-0.5 sm:space-y-1 text-xs sm:text-sm text-white/80 font-mono tabular-nums">
                  <p>Ressenti {formatTemp(current.apparentTemperature, unit)}</p>
                  {today && (
                    <p className="text-white/70">
                      Min {formatTempShort(today.temperatureMin, unit)} · Max {formatTempShort(today.temperatureMax, unit)}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Subtle Daylight Trajectory Progress Bar */}
            {today && (
              <button
                type="button"
                onClick={() => onNavigateDetail('solar')}
                className="min-h-[36px] inline-flex items-center gap-2.5 sm:gap-3 text-[11px] font-mono tabular-nums text-white/75 hover:text-white transition-colors pt-0.5 cursor-pointer group"
              >
                <span className="inline-flex items-center gap-1">
                  <Sunrise className="w-3.5 h-3.5 text-amber-200/90" aria-hidden="true" />
                  {formatTimeFr(today.sunrise)}
                </span>
                <span className="relative w-20 sm:w-32 h-1 rounded-full bg-white/20 overflow-visible block">
                  {sunProgress !== null && (
                    <>
                      <span
                        className="absolute left-0 top-0 bottom-0 rounded-full bg-amber-200/80"
                        style={{ width: `${Math.round(sunProgress * 100)}%` }}
                      />
                      <span
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-amber-200 shadow-xs ring-2 ring-white/40 transition-transform group-hover:scale-125"
                        style={{ left: `${Math.round(sunProgress * 100)}%` }}
                      />
                    </>
                  )}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Sunset className="w-3.5 h-3.5 text-orange-200/90" aria-hidden="true" />
                  {formatTimeFr(today.sunset)}
                </span>
              </button>
            )}
          </div>

          {/* Right: 4 Clean Translucent Atmospheric Metrics (Single Surface, Zero Card Sandwiches) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateDetail('nowcast15')}
              className="text-left px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-xl bg-white/[0.11] hover:bg-white/[0.18] backdrop-blur-md border border-white/15 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer min-w-0 sm:min-w-[132px]"
            >
              <div className="flex items-center justify-between text-[11px] text-white/70">
                <span>Pluie 24 h</span>
                <Droplets className="w-3.5 h-3.5 text-sky-200 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-1 sm:mt-1.5 text-base sm:text-lg font-semibold font-mono tabular-nums text-white truncate">
                {formatPrecip(next24hPrecip, unit)}
              </p>
              <p className="text-[11px] text-white/70 font-mono tabular-nums truncate">
                Risque {Math.round(next24hMaxProb)} %
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDetail('sounding')}
              className="text-left px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-xl bg-white/[0.11] hover:bg-white/[0.18] backdrop-blur-md border border-white/15 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer min-w-0 sm:min-w-[132px]"
            >
              <div className="flex items-center justify-between text-[11px] text-white/70">
                <span>Vent</span>
                <Navigation
                  className="w-3.5 h-3.5 text-teal-200 transition-transform duration-500 shrink-0"
                  style={{ transform: `rotate(${(current.windDirection10m + 180) % 360}deg)` }}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-1 sm:mt-1.5 text-base sm:text-lg font-semibold font-mono tabular-nums text-white truncate">
                {formatWind(current.windSpeed10m, unit)}
              </p>
              <p className="text-[11px] text-white/70 font-mono tabular-nums truncate">
                Raf. {formatWind(current.windGusts10m, unit)} · {degreesToCompassFr(current.windDirection10m)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDetail('air')}
              className="text-left px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-xl bg-white/[0.11] hover:bg-white/[0.18] backdrop-blur-md border border-white/15 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer min-w-0 sm:min-w-[132px]"
            >
              <div className="flex items-center justify-between text-[11px] text-white/70">
                <span>Humidité</span>
                <Thermometer className="w-3.5 h-3.5 text-cyan-200 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-1 sm:mt-1.5 text-base sm:text-lg font-semibold font-mono tabular-nums text-white truncate">
                {Math.round(current.relativeHumidity)} %
              </p>
              <p className="text-[11px] text-white/70 font-mono tabular-nums truncate">
                Rosée {dewPoint !== null ? formatTemp(dewPoint, unit) : '—'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateDetail('sounding')}
              className="text-left px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-xl bg-white/[0.11] hover:bg-white/[0.18] backdrop-blur-md border border-white/15 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer min-w-0 sm:min-w-[132px]"
            >
              <div className="flex items-center justify-between text-[11px] text-white/70">
                <span>Pression</span>
                <Gauge className="w-3.5 h-3.5 text-indigo-200 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-1 sm:mt-1.5 text-base sm:text-lg font-semibold font-mono tabular-nums text-white truncate">
                {formatPressure(current.pressureMsl, unit)}
              </p>
              <p className="text-[11px] text-white/70 inline-flex items-center gap-1 truncate max-w-full">
                {pressureTrend.trend === 'rising' ? (
                  <ArrowUpRight className="w-3 h-3 text-emerald-200 shrink-0" aria-hidden="true" />
                ) : pressureTrend.trend === 'falling' ? (
                  <ArrowDownRight className="w-3 h-3 text-amber-200 shrink-0" aria-hidden="true" />
                ) : (
                  <ArrowRight className="w-3 h-3 text-white/60 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{pressureTrend.label}</span>
              </p>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
