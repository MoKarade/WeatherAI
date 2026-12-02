import { useMemo } from 'react';
import { Crosshair, Orbit } from 'lucide-react';
import type { SpaceWeatherData } from '../types/weather';

interface SpaceLiveDiagramProps {
  data: SpaceWeatherData | null;
  cloudCoverPct?: number | null;
  locationName?: string;
  onFocusOnGlobe?: (lat: number, lon: number, zoom: number, title: string, subtitle?: string) => void;
}

/**
 * Interactive SVG + CSS compositor-animated Sun -> Magnetosphere -> Earth -> ISS -> Near-Earth Asteroids
 * live schematic observatory diagram so users visually grasp orbital distances (LD), solar wind impact,
 * auroral cusps, and local Earth protection at a glance.
 */
export function SpaceLiveDiagram({
  data,
  cloudCoverPct = null,
  locationName,
  onFocusOnGlobe,
}: SpaceLiveDiagramProps) {
  const kp = data?.kpIndex ?? 1.8;
  const windKms = data?.solarWindSpeedKms ?? 420;
  const iss = data?.iss ?? null;
  const neos = useMemo(() => (data?.nearEarthAsteroids ?? []).slice(0, 4), [data?.nearEarthAsteroids]);
  const windDurationSec = Math.max(2.0, Math.min(6.5, 2200 / Math.max(260, windKms)));
  const auroraColor = kp >= 6 ? '#e879f9' : kp >= 4 ? '#22d3ee' : '#34d399';

  return (
    <section
      aria-label="Simulation visuelle interactive Soleil, Magnétosphère, ISS et Astéroïdes"
      data-testid="space-live-diagram"
      className="rounded-xl bg-[#040917] border border-slate-800 p-3.5 sm:p-4 space-y-3 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Orbit className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <h3 className="text-xs sm:text-sm font-semibold text-white truncate">
            Dynamique Soleil – Bouclier Terrestre – Orbite ISS & Astéroïdes en direct
          </h3>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-400">
          Vent {windKms} km/s · Kp {kp.toFixed(1)} · 1 DL = 384 400 km
        </span>
      </div>

      <div className="relative w-full aspect-[16/7] min-h-[185px] rounded-lg bg-[#020612] border border-slate-800/90 overflow-hidden">
        <svg
          viewBox="0 0 760 310"
          className="w-full h-full select-none"
          role="img"
          aria-label="Schéma animé du vent solaire frappant le bouclier magnétique terrestre, avec l'orbite de l'ISS et les astéroïdes géocroiseurs"
        >
          <defs>
            <radialGradient id="diagSunCore" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fef9c3" />
              <stop offset="45%" stopColor="#fbbf24" />
              <stop offset="80%" stopColor="#ea580c" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#ea580c" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="diagEarthDayNight" cx="32%" cy="45%" r="65%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="48%" stopColor="#0284c7" />
              <stop offset="75%" stopColor="#0f172a" />
              <stop offset="100%" stopColor="#020617" />
            </radialGradient>
            <linearGradient id="diagWindFlow" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#fde047" stopOpacity="0.08" />
              <stop offset="50%" stopColor={kp >= 5 ? '#f97316' : '#38bdf8'} stopOpacity="0.85" />
              <stop offset="100%" stopColor="#34d399" stopOpacity="0.1" />
            </linearGradient>
          </defs>

          {/* Subtle background lunar distance calibration rings centered on Earth (x=375, y=155) */}
          {[
            { r: 96, label: '1 DL (Lune)' },
            { r: 175, label: '3 DL' },
            { r: 255, label: '6 DL' },
          ].map(({ r, label }) => (
            <g key={r}>
              <circle
                cx="375"
                cy="155"
                r={r}
                fill="none"
                stroke="rgba(148, 163, 184, 0.14)"
                strokeWidth="1"
                strokeDasharray="3 5"
              />
              <text
                x={375 + r - 18}
                y="296"
                fill="rgba(148, 163, 184, 0.62)"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {label}
              </text>
            </g>
          ))}

          {/* Animated Solar Corona & Sun on Left */}
          <g className="animate-sky-sun" style={{ transformOrigin: '34px 155px' }}>
            <circle cx="34" cy="155" r="68" fill="url(#diagSunCore)" opacity="0.5" />
            <circle cx="24" cy="155" r="38" fill="url(#diagSunCore)" />
          </g>
          <text x="14" y="220" fill="#fde68a" fontSize="10" fontFamily="JetBrains Mono, monospace">
            Soleil · {data?.latestFlares?.[0]?.classType ?? data?.radioBlackoutScale ?? 'R0'}
          </text>

          {/* Animated Solar Wind Streamlines deflecting around Bow Shock */}
          {[
            'M 68 95 C 165 95, 215 62, 355 42',
            'M 74 125 C 175 125, 225 88, 365 68',
            'M 78 155 L 242 155',
            'M 74 185 C 175 185, 225 222, 365 242',
            'M 68 215 C 165 215, 215 248, 355 268',
          ].map((d, i) => (
            <path
              key={d}
              d={d}
              fill="none"
              stroke="url(#diagWindFlow)"
              strokeWidth={i === 2 ? '2.2' : '1.6'}
              strokeDasharray="16 28"
              className="animate-solar-wind-stream"
              style={{
                animationDuration: `${windDurationSec + (i % 2) * 0.5}s`,
                animationDelay: `${i * -0.45}s`,
              }}
            />
          ))}

          {/* Earth's Magnetopause & Bow Shock Shield */}
          <path
            d="M 395 26 C 235 45, 235 265, 395 284"
            fill="none"
            stroke={auroraColor}
            strokeWidth="2"
            strokeDasharray="5 6"
            opacity="0.72"
          />
          <path
            d="M 425 54 C 282 72, 282 238, 425 256"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.3"
            opacity="0.52"
          />
          <text x="246" y="34" fill="#7dd3fc" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
            Magnétosphère (Bouclier)
          </text>

          {/* Earth 3D Sphere + Animated Cloud Veil + Shimmering North & South Auroral Ovals */}
          <g>
            {/* Outer atmospheric glow */}
            <circle cx="375" cy="155" r="42" fill={auroraColor} opacity="0.14" className="animate-sky-sun" />
            <circle cx="375" cy="155" r="34" fill="url(#diagEarthDayNight)" stroke="#38bdf8" strokeWidth="1" />

            {/* Stylized Cloud Bands drifting */}
            <ellipse
              cx="372"
              cy="146"
              rx="24"
              ry="4.5"
              fill="rgba(255,255,255,0.34)"
              className="animate-sky-cloud"
            />
            <ellipse
              cx="379"
              cy="165"
              rx="20"
              ry="3.5"
              fill="rgba(255,255,255,0.25)"
              className="animate-sky-cloud-slow"
            />

            {/* North & South Polar Auroral Crowns */}
            <ellipse
              cx="375"
              cy="124"
              rx="15"
              ry="4.2"
              fill="none"
              stroke={auroraColor}
              strokeWidth="3.2"
              className="animate-aurora-ribbon"
            />
            <ellipse
              cx="375"
              cy="186"
              rx="15"
              ry="4.2"
              fill="none"
              stroke={auroraColor}
              strokeWidth="2.8"
              className="animate-aurora-ribbon"
            />
          </g>

          <text x="345" y="212" fill="#e2e8f0" fontSize="10" fontWeight="600">
            Terre {cloudCoverPct !== null ? `· Nuages ${cloudCoverPct}%` : ''}
          </text>

          {/* Live ISS Orbiting Ring around Earth */}
          <g
            className="origin-[375px_155px]"
            style={{
              animation: 'orbitalSpin360 16s linear infinite',
              transformOrigin: '375px 155px',
            }}
          >
            <ellipse
              cx="375"
              cy="155"
              rx="54"
              ry="22"
              transform="rotate(-24 375 155)"
              fill="none"
              stroke="rgba(56, 189, 248, 0.55)"
              strokeWidth="1.2"
              strokeDasharray="4 4"
            />
            <g transform="translate(423, 134)">
              <circle r="5" fill="#0284c7" stroke="#ffffff" strokeWidth="1.4" />
              <line x1="-8" y1="0" x2="8" y2="0" stroke="#7dd3fc" strokeWidth="2" />
            </g>
          </g>
          {iss && (
            <text x="415" y="116" fill="#7dd3fc" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              ISS · {iss.altitudeKm} km
            </text>
          )}

          {/* Near-Earth Asteroids plotted by Lunar Distance (LD) on right side with animated flyby arcs */}
          {neos.map((neo, idx) => {
            const clampedLd = Math.max(0.8, Math.min(7, neo.distanceLd));
            const rx = 375 + 96 + ((clampedLd - 0.8) / 6.2) * 165;
            const py = 54 + idx * 62;
            const color = neo.isPotentiallyHazardous ? '#fb7185' : '#fbbf24';
            return (
              <g
                key={neo.id}
                onClick={() =>
                  onFocusOnGlobe?.(
                    neo.subEarthLat,
                    neo.subEarthLon,
                    2.4,
                    `Astéroïde ${neo.name}`,
                    `${neo.distanceLd.toFixed(2)} DL · ~${neo.estimatedDiameterM} m · ${neo.velocityKms} km/s`
                  )
                }
                className={onFocusOnGlobe ? 'cursor-pointer' : undefined}
              >
                <path
                  d={`M ${rx - 32} ${py - 22} Q ${rx + 8} ${py} ${rx - 24} ${py + 26}`}
                  fill="none"
                  stroke={color}
                  strokeWidth="1.4"
                  strokeDasharray="4 4"
                  className="animate-solar-wind-stream"
                  style={{ animationDuration: `${Math.max(2.2, 5.5 - idx * 0.6)}s` }}
                />
                <circle cx={rx - 6} cy={py + 1} r="5.5" fill={color} stroke="#fef3c7" strokeWidth="1.4" />
                <text
                  x={Math.min(625, rx + 6)}
                  y={py - 1}
                  fill="#f8fafc"
                  fontSize="10"
                  fontWeight="600"
                >
                  {neo.name}
                </text>
                <text
                  x={Math.min(625, rx + 6)}
                  y={py + 11}
                  fill="#cbd5e1"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {neo.distanceLd.toFixed(2)} DL · {neo.velocityKms} km/s
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
        <span>
          {locationName ? `Référence au sol : ${locationName}` : 'Bouclier magnétique actif'} · 0 impact d’astéroïde prévu
        </span>
        {onFocusOnGlobe && iss && (
          <button
            type="button"
            onClick={() =>
              onFocusOnGlobe(
                iss.latitude,
                iss.longitude,
                2.5,
                'Station Spatiale Internationale (ISS)',
                `Alt. ${iss.altitudeKm} km · ${iss.velocityKmh.toLocaleString('fr-FR')} km/h`
              )
            }
            className="text-sky-300 hover:text-sky-200 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Centrer l’ISS en direct sur le globe 3D</span>
          </button>
        )}
      </div>
    </section>
  );
}
