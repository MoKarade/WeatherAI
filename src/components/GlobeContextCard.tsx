import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Crosshair,
  ExternalLink,
  MapPin,
  Orbit,
  ShieldCheck,
  Sparkles,
  Waves,
  X,
} from 'lucide-react';
import type { SpaceWeatherData } from '../types/weather';
import type { GlobeContextCardData } from '../utils/globeContextData';
import { buildTrajectoryAltitudeProfile } from '../utils/space3dGeometry';
import { sanitizeExternalHttpUrl } from '../utils/safeFormat';
import { EventHazardAnimator, type HazardAnimationMode } from './EventHazardAnimator';

interface GlobeContextCardProps {
  card: GlobeContextCardData;
  spaceWeather?: SpaceWeatherData | null;
  referenceTimeMs?: number;
  onClose: () => void;
  onFocus3D: (lat: number, lon: number, zoom: number, pitch?: number) => void;
  onOpenLocationWeather?: (lat: number, lon: number, label: string, country?: string) => void;
  onOpenSpaceDetails?: () => void;
  onTriggerShockwave?: () => void;
  onAskAi?: (prompt: string) => void;
}

export function GlobeContextCard({
  card,
  spaceWeather = null,
  referenceTimeMs,
  onClose,
  onFocus3D,
  onOpenLocationWeather,
  onOpenSpaceDetails,
  onTriggerShockwave,
  onAskAi,
}: GlobeContextCardProps) {
  const [waveRequested, setWaveRequested] = useState(false);

  useEffect(() => {
    setWaveRequested(false);
  }, [card.id]);

  const altitudeProfile = buildTrajectoryAltitudeProfile(card, spaceWeather, referenceTimeMs);

  const severityTextClass =
    card.severityTone === 'critical'
      ? 'text-rose-300'
      : card.severityTone === 'warning'
        ? 'text-amber-300'
        : card.severityTone === 'active'
          ? 'text-emerald-300'
          : 'text-sky-300';

  const borderClass =
    card.severityTone === 'critical'
      ? 'border-rose-500/45'
      : card.severityTone === 'warning'
        ? 'border-amber-400/40'
        : card.severityTone === 'active'
          ? 'border-emerald-400/40'
          : 'border-sky-400/35';

  return (
    <aside
      role="dialog"
      aria-label={`Fiche détaillée : ${card.title}`}
      data-testid="globe-context-card"
      className={`absolute bottom-0 inset-x-0 sm:bottom-auto sm:top-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-30 sm:w-[460px] max-w-full sm:max-w-[calc(100%-20px)] rounded-t-3xl sm:rounded-xl bg-[#060c1a]/96 backdrop-blur-md border-t sm:border ${borderClass} shadow-2xl text-white overflow-hidden animate-sheet-up sm:animate-view-enter`}
    >
      {/* Mobile bottom-sheet drag handle */}
      <div aria-hidden="true" className="sm:hidden w-10 h-1 rounded-full bg-white/25 mx-auto mt-2" />

      {/* Top Header */}
      <div className="px-4 pt-2.5 sm:pt-3.5 pb-2.5 border-b border-white/10 flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] leading-none">
            {card.kind === 'weather-event' ? (
              <AlertTriangle
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: card.accentColor }}
                aria-hidden="true"
              />
            ) : card.kind === 'ocean-current' ||
              card.kind === 'tide-station' ||
              card.kind === 'rogue-wave' ? (
              <Waves
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: card.accentColor }}
                aria-hidden="true"
              />
            ) : (
              <Orbit
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: card.accentColor }}
                aria-hidden="true"
              />
            )}
            <span className="text-slate-300 font-medium truncate">{card.kicker}</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className={`font-semibold font-mono tabular-nums ${severityTextClass}`}>
              {card.severityLabel}
            </span>
          </div>

          <h3 className="text-sm sm:text-[15px] font-bold text-white leading-snug">
            {card.title}
          </h3>
          <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
            {card.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer la carte contextuelle"
          data-testid="close-globe-context-card-btn"
          className="touch-press w-11 h-11 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-xl sm:rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Telemetry Grid, Visual Altitude Cross-Section & Description */}
      <div className="px-4 py-3 space-y-3 max-h-[46dvh] sm:max-h-[58vh] overflow-y-auto">
        {/* On-Demand Hazard Wave Animation (shown ONLY after clicking "Jouer l'onde") */}
        {waveRequested &&
          (() => {
            let animMode: HazardAnimationMode | null = null;
            let intensityVal = 5.2;
            if (card.kind === 'rogue-wave') {
              animMode = 'rogue_wave';
              const hsMetric = card.metrics.find((m) => m.label.includes('Hs'));
              intensityVal = hsMetric ? parseFloat(hsMetric.value) || 4.0 : 4.0;
            } else if (card.kind === 'weather-event' && card.rawEvent) {
              const cat = card.rawEvent.category;
              if (cat === 'tsunami' || card.rawEvent.details?.tsunamiFlag) {
                animMode = 'tsunami';
              } else if (cat === 'earthquake') {
                animMode = 'earthquake';
                intensityVal = card.rawEvent.magnitude
                  ? parseFloat(card.rawEvent.magnitude.replace(/[^0-9.]/g, '')) || 5.2
                  : 5.2;
              } else if (cat === 'cyclone') {
                animMode = 'cyclone';
              } else if (cat === 'volcano') {
                animMode = 'volcano';
              }
            }
            if (!animMode) return null;
            return <EventHazardAnimator mode={animMode} intensity={intensityVal} compact />;
          })()}

        {altitudeProfile && (
          <div
            data-testid="trajectory-altitude-diagram"
            className="rounded-lg bg-[#030712] border border-white/10 p-2.5 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
              <span className="text-slate-300 font-semibold truncate">
                {altitudeProfile.trajectoryTypeLabel}
              </span>
              <span style={{ color: altitudeProfile.accentColor }} className="font-bold shrink-0">
                {altitudeProfile.primaryAltitudeLabel}
              </span>
            </div>

            <svg
              viewBox="0 0 380 128"
              className="w-full h-[122px] block overflow-visible"
              role="img"
              aria-label={`Profil d'altitude réel : ${altitudeProfile.primaryAltitudeLabel}`}
            >
              <defs>
                <linearGradient id="earthLimbGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
                  <stop offset="45%" stopColor="#0284c7" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#0f172a" stopOpacity="0.95" />
                </linearGradient>
                <linearGradient id="altStemGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={altitudeProfile.accentColor} stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.3" />
                </linearGradient>
              </defs>

              {/* Logarithmic Reference Altitude Bands */}
              {altitudeProfile.bands.map((band) => {
                const y = 104 - band.normY * 92;
                return (
                  <g key={band.id}>
                    <line
                      x1="0"
                      y1={y}
                      x2="380"
                      y2={y}
                      stroke="rgba(148,163,184,0.18)"
                      strokeWidth="1"
                      strokeDasharray="3 4"
                    />
                    <text
                      x="6"
                      y={y - 3}
                      fill="rgba(148,163,184,0.75)"
                      fontSize="8.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {band.label}
                    </text>
                  </g>
                );
              })}

              {/* Curved Earth Horizon Limb */}
              <path
                d="M 0 116 Q 190 96 380 116 L 380 128 L 0 128 Z"
                fill="url(#earthLimbGrad)"
              />
              <path
                d="M 0 116 Q 190 96 380 116"
                fill="none"
                stroke="#7dd3fc"
                strokeWidth="1.5"
              />
              <text
                x="190"
                y="123"
                textAnchor="middle"
                fill="rgba(226,232,240,0.85)"
                fontSize="8.5"
                fontFamily="JetBrains Mono, monospace"
              >
                SURFACE TERRESTRE · 0 km
              </text>

              {/* Trajectory Curve + Vertical Height Drop-Stem + Live Beacon */}
              {(() => {
                const objY = 104 - altitudeProfile.objectNormY * 92;
                const earthSurfaceY = 106;
                const arcD = altitudeProfile.isFlybyArc
                  ? `M 36 ${Math.max(6, objY - 26)} Q 190 ${Math.min(98, objY + 18)} 344 ${Math.max(6, objY - 22)}`
                  : `M 24 ${objY + 4} Q 190 ${objY - 6} 356 ${objY + 4}`;
                return (
                  <g>
                    <path
                      d={arcD}
                      fill="none"
                      stroke={altitudeProfile.accentColor}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeDasharray={altitudeProfile.isFlybyArc ? '6 4' : undefined}
                      opacity="0.9"
                    />
                    {/* Real-height vertical drop stem down to Earth surface */}
                    <line
                      x1="190"
                      y1={objY}
                      x2="190"
                      y2={earthSurfaceY}
                      stroke="url(#altStemGrad)"
                      strokeWidth="1.6"
                      strokeDasharray="2 3"
                    />
                    <circle cx="190" cy={earthSurfaceY} r="2.5" fill="#7dd3fc" />
                    {/* Object Halo & Core */}
                    <circle
                      cx="190"
                      cy={objY}
                      r="9"
                      fill={altitudeProfile.accentColor}
                      opacity="0.22"
                    />
                    <circle
                      cx="190"
                      cy={objY}
                      r="4.2"
                      fill={altitudeProfile.accentColor}
                      stroke="#ffffff"
                      strokeWidth="1.4"
                    />
                    {/* Velocity & Altitude Callout */}
                    <text
                      x="202"
                      y={Math.max(12, objY + 3)}
                      fill="#f8fafc"
                      fontSize="9"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {altitudeProfile.velocityLabel}
                    </text>
                  </g>
                );
              })()}
            </svg>

            <p className="text-[10px] text-slate-400 leading-snug">
              {altitudeProfile.scaleNote}
            </p>
          </div>
        )}

        <p className="text-xs text-slate-200 leading-relaxed">
          {card.description}
        </p>

        {card.metrics.length > 0 && (
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {card.metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-lg bg-white/[0.05] border border-white/10 px-2.5 py-2 min-w-0"
              >
                <dt className="text-[10px] text-slate-400 truncate">{m.label}</dt>
                <dd className="text-xs font-semibold font-mono tabular-nums text-white truncate mt-0.5">
                  {m.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {card.safetyNote && (
          <div className="rounded-lg bg-slate-900/90 border border-white/10 px-3 py-2 flex items-start gap-2 text-[11px] text-slate-200 leading-relaxed">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{card.safetyNote}</span>
          </div>
        )}

        <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums pt-0.5">
          <span>Source : {card.sourceLabel}</span>
          <span>
            {card.lat.toFixed(2)}°, {card.lon.toFixed(2)}°
          </span>
        </div>
      </div>

      {/* Interactive Action Bar */}
      <div className="px-4 py-2.5 border-t border-white/10 bg-slate-900/70 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            onFocus3D(
              card.lat,
              card.lon,
              card.kind === 'weather-event' ? 5.6 : 2.8,
              card.kind === 'weather-event' ? 44 : 26
            )
          }
          className="min-h-[34px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
        >
          <Crosshair className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
          <span>Zoomer en 3D</span>
        </button>

        {(card.kind === 'weather-event' || card.kind === 'rogue-wave') &&
          onTriggerShockwave && (
            <button
              type="button"
              data-testid="card-trigger-shockwave-btn"
              onClick={() => {
                setWaveRequested(true);
                onTriggerShockwave();
              }}
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/50 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Jouer l’onde</span>
            </button>
          )}

        {(card.kind === 'weather-event' ||
          card.kind === 'tide-station' ||
          card.kind === 'rogue-wave' ||
          card.kind === 'ocean-current') &&
          onOpenLocationWeather && (
            <button
              type="button"
              onClick={() =>
                onOpenLocationWeather(
                  card.lat,
                  card.lon,
                  card.rawEvent?.country || card.title.slice(0, 28),
                  card.rawEvent?.country || 'Zone marine'
                )
              }
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {card.kind === 'weather-event' ? 'Météo locale' : 'Marées & Marine'}
              </span>
            </button>
          )}

        {(card.kind === 'space-zone' || card.kind === 'space-object') && onOpenSpaceDetails && (
          <button
            type="button"
            onClick={onOpenSpaceDetails}
            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Orbit className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Détails spatiaux</span>
          </button>
        )}

        {onAskAi && (
          <button
            type="button"
            onClick={() =>
              onAskAi(
                `Analyse en détail cet élément observé sur le globe 3D : "${card.title}" (${card.kicker}, ${card.severityLabel}). Données : ${card.metrics.map((m) => `${m.label}: ${m.value}`).join(', ')}. ${card.description}`
              )
            }
            className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
            <span>Briefing IA</span>
          </button>
        )}

        {(() => {
          const safeUrl = sanitizeExternalHttpUrl(card.externalUrl);
          if (!safeUrl) return null;
          return (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto min-h-[34px] px-2 py-1.5 text-[11px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Bulletin</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          );
        })()}
      </div>
    </aside>
  );
}
