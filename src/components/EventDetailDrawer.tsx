import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Compass,
  ExternalLink,
  MapPin,
  Navigation,
  ShieldAlert,
  Sparkles,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { GlobalEventCategory, GlobalWeatherEvent } from '../types/weather';
import { getEventCategoryMeta } from '../utils/globalMath';
import { safeFixed, safeFormatDateFr, sanitizeExternalHttpUrl } from '../utils/safeFormat';
import { EventHazardAnimator, type HazardAnimationMode } from './EventHazardAnimator';

interface EventDetailDrawerProps {
  event: GlobalWeatherEvent | null;
  onClose: () => void;
  onLocateOnMap: (lat: number, lon: number, zoom?: number, label?: string) => void;
  onInspectEpicenterWeather: (event: GlobalWeatherEvent) => void;
  onAskAi: (prompt: string) => void;
}

function formatFullDateFr(raw?: string): string {
  if (!raw) return '—';
  return safeFormatDateFr(
    raw,
    {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    },
    raw
  );
}

function getDefaultSafetyProtocol(cat: GlobalEventCategory): string {
  switch (cat) {
    case 'tsunami':
      return "Éloignez-vous immédiatement des plages, ports et côtes basses vers un point surélevé (> 30 m d'altitude ou > 2 km dans les terres). Attendez la levée officielle avant de redescendre : plusieurs vagues successives peuvent survenir pendant des heures.";
    case 'earthquake':
      return "En cas de secousse ou de réplique : mettez-vous à l'abri sous une table solide loin des fenêtres et façades. À l'extérieur, éloignez-vous des immeubles, ponts et câbles électriques. Vérifiez d'éventuelles fuites de gaz.";
    case 'volcano':
      return "Respectez strictement le périmètre d'exclusion volcanique. Protégez les voies respiratoires (masque FFP2/N95) et les yeux contre les cendres volcaniques, fermez portes/fenêtres et évitez les vallées exposées aux lahars.";
    case 'tornado':
      return "Mettez-vous immédiatement à l'abri dans un sous-sol, une cave ou une pièce intérieure sans fenêtre au rez-de-chaussée. Évitez les véhicules, mobil-homes et grandes structures à toit plat.";
    case 'cyclone':
      return "Confinez-vous dans un bâtiment en dur loin des fenêtres, constituez des réserves d'eau potable et restez vigilant face à l'onde de tempête côtière et aux crues soudaines même après le passage de l'œil.";
    case 'flood':
      return "Ne traversez jamais une route inondée ni à pied ni en voiture. Montez dans les étages si nécessaire et coupez l'alimentation électrique si l'eau pénètre dans le bâtiment.";
    case 'wildfire':
      return "Suivez immédiatement les ordres d'évacuation des secours. Fermez les volets et aérations pour limiter l'infiltration des fumées fines (PM2.5) et ne revenez pas en zone brûlée.";
    default:
      return "Suivez les bulletins des autorités météorologiques locales et adaptez vos déplacements selon l'évolution de la vigilance.";
  }
}

function getSeverityBanner(sev: GlobalWeatherEvent['severity']): {
  label: string;
  classes: string;
} {
  if (sev === 'red') {
    return {
      label: 'Alerte Rouge · Critique',
      classes: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70',
    };
  }
  if (sev === 'orange') {
    return {
      label: 'Vigilance Orange · Élevée',
      classes: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70',
    };
  }
  return {
    label: 'Suivi Actif · Observation',
    classes: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700',
  };
}

export function EventDetailDrawer({
  event,
  onClose,
  onLocateOnMap,
  onInspectEpicenterWeather,
  onAskAi,
}: EventDetailDrawerProps) {
  useEffect(() => {
    if (!event) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [event, onClose]);

  if (!event) return null;

  const catMeta = getEventCategoryMeta(event.category);
  const sevBanner = getSeverityBanner(event.severity);
  const d = event.details;

  const metrics: Array<{ label: string; value: string; accent?: string }> = [];
  if (event.magnitude) {
    metrics.push({ label: 'Magnitude / Intensité', value: event.magnitude });
  }
  if (d?.depthKm !== undefined) {
    const depthLabel =
      d.depthKm < 35 ? `${d.depthKm} km (superficiel)` : d.depthKm < 120 ? `${d.depthKm} km (intermédiaire)` : `${d.depthKm} km (profond)`;
    metrics.push({ label: 'Profondeur hypocentrale', value: depthLabel });
  }
  if (d?.tsunamiFlag !== undefined || event.category === 'earthquake' || event.category === 'tsunami') {
    metrics.push({
      label: 'Signal Tsunami',
      value: d?.tsunamiFlag || event.category === 'tsunami' ? 'ALERTE ACTIVE' : 'Aucun signal détecté',
      accent: d?.tsunamiFlag || event.category === 'tsunami' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400',
    });
  }
  if (d?.mmi != null) {
    metrics.push({ label: 'Intensité secousse (MMI)', value: `MMI ${safeFixed(d.mmi, 1)} / 10` });
  }
  if (d?.feltReports !== undefined && d.feltReports > 0) {
    metrics.push({ label: 'Témoignages ressentis', value: d.feltReports.toLocaleString('fr-FR') });
  }
  if (d?.pagerAlert) {
    metrics.push({ label: 'Niveau PAGER USGS', value: d.pagerAlert.toUpperCase() });
  }
  if (d?.windKts != null) {
    metrics.push({
      label: 'Vent soutenu max',
      value: `${Math.round(d.windKts)} kt (${Math.round(d.windKts * 1.852)} km/h)`,
    });
  }
  if (d?.pressureHpa != null) {
    metrics.push({ label: 'Pression centrale', value: `${Math.round(d.pressureHpa)} hPa` });
  }
  if (d?.movement) {
    metrics.push({ label: 'Déplacement', value: d.movement });
  }
  if (d?.urgency) {
    metrics.push({ label: 'Urgence', value: d.urgency });
  }
  if (d?.certainty) {
    metrics.push({ label: 'Certitude', value: d.certainty });
  }
  if (d?.affectedPopulation) {
    metrics.push({ label: 'Population exposée', value: d.affectedPopulation });
  }
  if (d?.alertScore != null) {
    metrics.push({ label: 'Score d’impact GDACS', value: `${safeFixed(d.alertScore, 1)} / 5` });
  }
  if (d?.expiresAt) {
    metrics.push({ label: 'Expiration du bulletin', value: formatFullDateFr(d.expiresAt) });
  }

  metrics.push({
    label: 'Coordonnées',
    value: `${safeFixed(event.latitude, 3)}°, ${safeFixed(event.longitude, 3)}°`,
  });

  const safetyText = d?.instruction || getDefaultSafetyProtocol(event.category);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-slate-950/55"
      role="dialog"
      aria-modal="true"
      aria-label={`Dossier détaillé : ${event.title}`}
      data-testid="event-detail-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl bg-white dark:bg-[#0E1627] h-[88dvh] sm:h-full rounded-t-3xl sm:rounded-none shadow-2xl border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-sheet-up sm:animate-view-enter">
        {/* Mobile Drag Handle */}
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 shrink-0"
        />

        {/* Top Sticky Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 sm:gap-4 shrink-0">
          <div className="space-y-1.5 sm:space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: catMeta.color }}
                  aria-hidden="true"
                />
                <span>{catMeta.label}</span>
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${sevBanner.classes}`}>
                {sevBanner.label}
              </span>
            </div>

            <h2 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white leading-snug font-[var(--font-display)]">
              {event.title}
            </h2>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {d?.sourceAgency || event.source}
              {event.country ? ` · ${event.country}` : ''}
              {' · '}
              <span className="font-mono tabular-nums">{formatFullDateFr(event.date)}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le dossier d'événement"
            className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5 sm:space-y-6">
          {/* Live Hazard Physics Mini-Animation (Seismic P/S waves, Tsunami shoaling, Cyclone vortex, Volcano plume) */}
          {(event.category === 'earthquake' ||
            event.category === 'tsunami' ||
            event.category === 'cyclone' ||
            event.category === 'volcano') && (() => {
            const animMode: HazardAnimationMode =
              event.category === 'tsunami' || event.details?.tsunamiFlag
                ? 'tsunami'
                : event.category === 'earthquake'
                  ? 'earthquake'
                  : event.category === 'cyclone'
                    ? 'cyclone'
                    : 'volcano';
            const magNum = event.magnitude
              ? parseFloat(event.magnitude.replace(/[^0-9.]/g, ''))
              : 5.5;
            const secondary =
              animMode === 'earthquake' && d?.depthKm !== undefined
                ? `FOYER ${d.depthKm} km · ${event.magnitude ?? ''}`
                : animMode === 'tsunami'
                  ? 'ALERTE ONDE OCÉANIQUE · HAUTEUR AMPLIFIÉE PRÈS DES CÔTES'
                  : event.magnitude ?? undefined;
            return (
              <section aria-label="Simulation animée du phénomène">
                <EventHazardAnimator
                  mode={animMode}
                  intensity={Number.isFinite(magNum) ? magNum : 5.5}
                  secondaryMetric={secondary}
                />
              </section>
            );
          })()}

          {/* Technical Measurements Grid */}
          <section aria-label="Paramètres scientifiques mesurés">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3 inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Paramètres techniques & mesures</span>
            </h3>

            <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4">
              {metrics.map((m) => (
                <div key={m.label} className="min-w-0">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</dt>
                  <dd
                    className={`mt-0.5 text-sm font-semibold font-mono tabular-nums break-words ${
                      m.accent ?? 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {m.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Summary & Affected Area */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Bulletin & analyse de situation</span>
            </h3>
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {event.description}
            </p>
            {d?.areaDesc && (
              <div className="pt-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Zones géographiques concernées :
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 rounded-lg p-3">
                  {d.areaDesc}
                </p>
              </div>
            )}
          </section>

          {/* Track History Table (Cyclones, Moving Systems) */}
          {event.track && event.track.length > 1 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>Historique de trajectoire ({event.track.length} relevés)</span>
              </h3>
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3">Date / Heure</th>
                      <th className="py-2 px-3 text-right">Position</th>
                      <th className="py-2 px-3 text-right">Intensité</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {[...event.track].reverse().slice(0, 10).map((pt, i) => (
                      <tr key={`${pt.date}-${i}`}>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {safeFormatDateFr(
                            pt.date,
                            {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            },
                            pt.date || '—'
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {safeFixed(pt.lat, 2)}°, {safeFixed(pt.lon, 2)}°
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                          {pt.magnitude !== undefined ? `${pt.magnitude} kt` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Safety & Protection Instructions */}
          <section className="rounded-xl border border-amber-200/90 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300 inline-flex items-center gap-1.5">
              {event.category === 'tsunami' ? (
                <Waves className="w-3.5 h-3.5" aria-hidden="true" />
              ) : event.category === 'tornado' || event.category === 'cyclone' ? (
                <Wind className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Consignes & conduite à tenir</span>
            </h3>
            <p className="text-xs text-amber-950/90 dark:text-amber-100/90 leading-relaxed">
              {safetyText}
            </p>
          </section>
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 pb-safe border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1220] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onLocateOnMap(event.latitude, event.longitude, 6, event.title);
                onClose();
              }}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Localiser sur le Globe 3D</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onInspectEpicenterWeather(event);
                onClose();
              }}
              className="min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-sky-500 cursor-pointer"
            >
              Météo sur place
            </button>

            <button
              type="button"
              onClick={() => {
                onAskAi(
                  `Explique-moi en détail cet événement exceptionnel : "${event.title}" (${catMeta.label}, source ${event.source}, coordonnées ${event.latitude.toFixed(2)}°, ${event.longitude.toFixed(2)}°${event.magnitude ? `, intensité ${event.magnitude}` : ''}). Quels sont les risques, les mécanismes physiques et les impacts locaux attendus ?`
                );
                onClose();
              }}
              className="min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 hover:border-sky-500 inline-flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Analyser IA</span>
            </button>
          </div>

          {(() => {
            const safeLink = sanitizeExternalHttpUrl(event.link);
            if (!safeLink) return null;
            return (
              <a
                href={safeLink}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 inline-flex items-center gap-1"
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bulletin officiel</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            );
          })()}
        </div>
      </div>
    </div>,
    document.body
  );
}
