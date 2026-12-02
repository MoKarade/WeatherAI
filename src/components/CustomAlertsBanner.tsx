import { AlertTriangle, BellRing, CloudRain, Orbit, Thermometer, Wind, X } from 'lucide-react';
import type { TriggeredCustomAlert } from '../utils/customAlerts';

interface CustomAlertsBannerProps {
  locationName: string;
  alerts: TriggeredCustomAlert[];
  onDismiss: () => void;
}

function AlertMetricIcon({ metric }: { metric: TriggeredCustomAlert['metric'] }) {
  if (metric === 'temperature') return <Thermometer className="w-4 h-4 shrink-0" aria-hidden="true" />;
  if (metric === 'wind') return <Wind className="w-4 h-4 shrink-0" aria-hidden="true" />;
  if (metric === 'space') return <Orbit className="w-4 h-4 shrink-0" aria-hidden="true" />;
  return <CloudRain className="w-4 h-4 shrink-0" aria-hidden="true" />;
}

export function CustomAlertsBanner({
  locationName,
  alerts,
  onDismiss,
}: CustomAlertsBannerProps) {
  if (alerts.length === 0) return null;

  const hasCritical = alerts.some((a) => a.severity === 'critical' || a.timing === 'now');

  return (
    <section
      role="alert"
      aria-label={`Alertes automatiques actives pour ${locationName}`}
      data-testid="custom-alerts-banner"
      className={`mb-6 rounded-xl border overflow-hidden shadow-xs ${
        hasCritical
          ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/90 dark:bg-rose-950/35'
          : 'border-amber-300 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/35'
      }`}
    >
      <div
        className={`px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border-b ${
          hasCritical
            ? 'border-rose-200/80 dark:border-rose-800/60 bg-rose-100/70 dark:bg-rose-950/55'
            : 'border-amber-200/80 dark:border-amber-800/60 bg-amber-100/70 dark:bg-amber-950/55'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {hasCritical ? (
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
          ) : (
            <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          )}
          <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
            Vigilance auto · {locationName}
          </span>
          <span
            className={`text-[11px] sm:text-xs font-mono font-semibold px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
              hasCritical
                ? 'bg-rose-600 text-white'
                : 'bg-amber-600 text-white'
            }`}
          >
            {alerts.length} {alerts.length > 1 ? 'anomalies' : 'anomalie'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Masquer les alertes automatiques"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
        {alerts.map((alert) => (
          <li
            key={alert.id}
            data-testid={`triggered-alert-${alert.id}`}
            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`p-1.5 rounded-lg ${
                  alert.severity === 'critical' || alert.timing === 'now'
                    ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                }`}
              >
                <AlertMetricIcon metric={alert.metric} />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-white leading-snug">
                  {alert.title}
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                  {alert.summary}
                </p>
              </div>
            </div>

            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${
                alert.timing === 'now'
                  ? 'bg-rose-600/12 border-rose-500/35 text-rose-700 dark:text-rose-300'
                  : 'bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-300'
              }`}
            >
              {alert.timing === 'now' ? 'En cours' : 'Prévu (24 h)'}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
