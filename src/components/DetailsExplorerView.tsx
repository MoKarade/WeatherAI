import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Download, MapPin, Search, Waves } from 'lucide-react';
import type {
  CompleteWeatherBundle,
  DetailSection,
  GeoLocation,
  UnitSystem,
} from '../types/weather';
import {
  analyzeSounding,
  buildHourlyCsv,
  calculateAuroraChance,
  calculateMoonPhase,
  computeModelConsensus,
  degreesToCompassFr,
  formatDurationSeconds,
  formatHourFr,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatTimeFr,
  formatVisibility,
  formatWind,
  getBeaufortScale,
  getCapeInfo,
  getDewPointComfort,
  getEuropeanAqiInfo,
  getPollenLevel,
  getUvInfo,
  getWmoInfo,
} from '../utils/weatherMath';
import { safeFixed } from '../utils/safeFormat';
import {
  analyzeTideSeries,
  assessRogueWaveRisk,
} from '../utils/oceanographyMath';
import { EventHazardAnimator } from './EventHazardAnimator';

interface DetailsExplorerViewProps {
  bundle: CompleteWeatherBundle;
  unit: UnitSystem;
  activeSection: DetailSection;
  onSelectSection: (section: DetailSection) => void;
  onOpenMap: () => void;
  onSelectLocation?: (loc: GeoLocation) => void;
  onAskAi: (prompt: string) => void;
}

const QUICK_COASTAL_PORTS: GeoLocation[] = [
  { name: 'Brest', country: 'France', admin1: 'Bretagne', latitude: 48.3904, longitude: -4.4861 },
  { name: 'Saint-Malo', country: 'France', admin1: 'Bretagne', latitude: 48.6493, longitude: -2.0257 },
  { name: 'Biarritz', country: 'France', admin1: 'Nouvelle-Aquitaine', latitude: 43.4832, longitude: -1.5586 },
  { name: 'Marseille', country: 'France', admin1: 'PACA', latitude: 43.2965, longitude: 5.3698 },
];

const SECTION_TABS: Array<{ id: DetailSection; label: string }> = [
  { id: 'sounding', label: 'Sondage Altitude' },
  { id: 'nowcast15', label: 'Pluie 15 min' },
  { id: 'air', label: 'Air & Pollens' },
  { id: 'solar', label: 'Solaire & Lune' },
  { id: 'soil', label: 'Sol & Hydrologie' },
  { id: 'marine', label: 'Marine & Marées' },
  { id: 'models', label: '6 Modèles & MET.no' },
  { id: 'table', label: 'Tableau Horaire' },
];

function toneTextClass(tone: 'emerald' | 'sky' | 'amber' | 'orange' | 'rose'): string {
  switch (tone) {
    case 'emerald':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'sky':
      return 'text-sky-600 dark:text-sky-400';
    case 'amber':
      return 'text-amber-600 dark:text-amber-400';
    case 'orange':
      return 'text-orange-600 dark:text-orange-400';
    case 'rose':
      return 'text-rose-600 dark:text-rose-400';
  }
}

export function DetailsExplorerView({
  bundle,
  unit,
  activeSection,
  onSelectSection,
  onOpenMap,
  onSelectLocation,
  onAskAi,
}: DetailsExplorerViewProps) {
  const [tableFilter, setTableFilter] = useState('');
  const [tableRange, setTableRange] = useState<24 | 72 | 168>(72);

  const {
    current,
    minutely15,
    sounding,
    hourly,
    daily,
    airQuality,
    marine,
    hydrology,
    models,
    ensemble,
    metNorway,
    spaceWeather,
    location,
  } = bundle;

  const h0 = hourly[0];
  const today = daily[0];
  const moon = calculateMoonPhase(new Date(current.time || Date.now()));
  const consensus = computeModelConsensus(models.hourly);
  const soundingStats = analyzeSounding(sounding);
  const auroraInfo = calculateAuroraChance(location.latitude, spaceWeather.kpIndex);
  const aq = airQuality.current;
  const aqiInfo = getEuropeanAqiInfo(aq?.europeanAqi);
  const uvInfo = getUvInfo(today?.uvIndexMax ?? h0?.uvIndex);

  const filteredTableRows = useMemo(() => {
    const slice = hourly.slice(0, tableRange);
    const q = tableFilter.trim().toLowerCase();
    if (!q) return slice;
    return slice.filter((row) => {
      const label = getWmoInfo(row.weatherCode, row.isDay).label.toLowerCase();
      return row.time.toLowerCase().includes(q) || label.includes(q);
    });
  }, [hourly, tableRange, tableFilter]);

  const handleExportCsv = () => {
    const csv = buildHourlyCsv(bundle);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meteoscope-telemetry-${location.name.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meteoscope-bundle-${location.name.toLowerCase().replace(/\s+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 sm:space-y-6 animate-view-enter">
      {/* Header + Sub-navigation */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              Données scientifiques complètes — {location.name}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Sondage vertical 1000→200 hPa, nowcast 15 min, 6 modèles + MET Norway, Ensemble 51 membres, CAMS, GloFAS et NOAA SWPC.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onAskAi(
                `Fais-moi une analyse technique experte de la section « ${SECTION_TABS.find((t) => t.id === activeSection)?.label} » pour ${location.name} à partir de toutes les données chargées.`
              )
            }
            className="touch-press min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl sm:rounded-lg bg-sky-600 text-white hover:bg-sky-700 whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            Expliquer cette section avec l'IA
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Catégories de données détaillées"
          className="mobile-snap-row flex items-center gap-1.5 overflow-x-auto flex-nowrap md:flex-wrap no-scrollbar pt-3 border-t border-slate-100 dark:border-slate-800"
        >
          {SECTION_TABS.map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectSection(tab.id)}
                className={`touch-press min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 1: VERTICAL SOUNDING (1000 -> 200 hPa) & WIND PROFILE */}
      {activeSection === 'sounding' && h0 && (
        <div className="space-y-6">
          {/* Vertical Atmospheric Sounding 1000 -> 200 hPa */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Sondage vertical de l'atmosphère (1000 hPa → 200 hPa · Surface à 12 km)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {soundingStats.stabilityLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Gradient 1000→500 hPa : </span>
                  <strong className="text-slate-900 dark:text-white">
                    {soundingStats.lapseRateCPerKm !== null ? `${soundingStats.lapseRateCPerKm} °C/km` : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Jet Stream : </span>
                  <strong className="text-violet-700 dark:text-violet-400">
                    {soundingStats.jetStreamKmh !== null ? formatWind(soundingStats.jetStreamKmh, unit) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Inversion : </span>
                  <strong className={soundingStats.hasInversion ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                    {soundingStats.hasInversion ? 'Détectée' : 'Aucune'}
                  </strong>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-medium">Niveau isobare</th>
                    <th className="py-2.5 px-3 font-medium text-right">Géopotentiel (Altitude)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Température</th>
                    <th className="py-2.5 px-3 font-medium text-right">Humidité relative</th>
                    <th className="py-2.5 px-3 font-medium text-right">Vent</th>
                    <th className="py-2.5 px-3 font-medium text-right">Direction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {[...sounding].reverse().map((lvl) => (
                    <tr key={lvl.levelHpa} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200">
                      <td className="py-2.5 px-3 font-semibold">
                        {lvl.levelHpa} hPa{' '}
                        <span className="font-sans font-normal text-slate-400 ml-1">
                          {lvl.levelHpa === 200
                            ? '(Tropopause / Jet)'
                            : lvl.levelHpa === 500
                              ? '(Moyenne tropo.)'
                              : lvl.levelHpa === 850
                                ? '(Masse d’air)'
                                : lvl.levelHpa === 1000
                                  ? '(Surface)'
                                  : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {lvl.geopotentialHeight !== null
                          ? `${Math.round(lvl.geopotentialHeight)} m`
                          : `~${lvl.approxAltMeters} m`}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-sky-700 dark:text-sky-400">
                        {formatTemp(lvl.temperature, unit, 1)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {lvl.relativeHumidity !== null ? `${Math.round(lvl.relativeHumidity)} %` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">
                        {formatWind(lvl.windSpeed, unit)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {degreesToCompassFr(lvl.windDirection)}
                        {lvl.windDirection !== null ? ` (${Math.round(lvl.windDirection)}°)` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Profil basses couches du vent (10 m → 180 m)
              </h2>
              <div className="space-y-4">
                {[
                  { alt: '10 m (Surface)', speed: h0.windSpeed10m, dir: h0.windDirection10m, note: `Rafales ${formatWind(h0.windGusts10m, unit)} · Beaufort ${getBeaufortScale(h0.windSpeed10m).level}` },
                  { alt: '80 m (Éolien / Drone)', speed: h0.windSpeed80m, dir: h0.windDirection80m, note: 'Couche basse atmosphérique' },
                  { alt: '120 m (Haute tour)', speed: h0.windSpeed120m, dir: h0.windDirection80m, note: 'Cisaillement modéré' },
                  { alt: '180 m (Couche limite)', speed: h0.windSpeed180m, dir: h0.windDirection80m, note: 'Flux synoptique libre' },
                ].map((row) => {
                  const maxWind = Math.max(40, h0.windSpeed180m, h0.windGusts10m);
                  const pct = Math.min(100, (row.speed / maxWind) * 100);
                  return (
                    <div key={row.alt} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{row.alt}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white shrink-0">
                          {formatWind(row.speed, unit)} · {degreesToCompassFr(row.dir)} ({Math.round(row.dir)}°)
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-teal-600 dark:bg-teal-400 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.note}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Thermodynamique, nuages et convection
              </h2>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pression niveau mer (MSL)</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatPressure(h0.pressureMsl, unit)}
                  </p>
                </div>
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pression surface locale</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatPressure(h0.surfacePressure, unit)}
                  </p>
                </div>
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Point de rosée</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatTemp(h0.dewPoint, unit, 1)} · <span className="font-sans font-normal text-xs text-slate-500">{getDewPointComfort(h0.dewPoint)}</span>
                  </p>
                </div>
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Déficit pression vapeur (VPD)</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {safeFixed(h0.vapourPressureDeficit, 2)} kPa
                  </p>
                </div>
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">CAPE / Lifted Index</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {Math.round(h0.cape ?? 0)} J/kg · LI {safeFixed(h0.liftedIndex, 1)}
                  </p>
                  <p className={`text-xs mt-0.5 ${toneTextClass(getCapeInfo(h0.cape).tone)}`}>
                    {getCapeInfo(h0.cape).label} (CIN {Math.round(h0.convectiveInhibition)} J/kg)
                  </p>
                </div>
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Isotherme 0°C / Couche limite</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {Math.round(h0.freezingLevelHeight)} m · {Math.round(h0.boundaryLayerHeight)} m
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Étages nuageux (Total {Math.round(h0.cloudCover)}% · Visibilité {formatVisibility(h0.visibility, unit)})
                </p>
                {[
                  { label: 'Nuages bas (< 3 km)', val: h0.cloudCoverLow },
                  { label: 'Nuages moyens (3–8 km)', val: h0.cloudCoverMid },
                  { label: 'Nuages hauts (> 8 km)', val: h0.cloudCoverHigh },
                ].map((layer) => (
                  <div key={layer.label} className="flex items-center gap-3 text-xs">
                    <span className="w-28 sm:w-40 text-slate-600 dark:text-slate-400 shrink-0 truncate">{layer.label}</span>
                    <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-sky-600 dark:bg-sky-400 rounded-full" style={{ width: `${Math.min(100, layer.val)}%` }} />
                    </div>
                    <span className="w-10 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {Math.round(layer.val)}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* SECTION 2: 15-MINUTE HIGH-FREQUENCY NOWCAST */}
      {activeSection === 'nowcast15' && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Prévision haute résolution 15 minutes (12 prochaines heures)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Suivi quart d'heure par quart d'heure des précipitations, chutes de neige, rafales, visibilité et potentiel de foudre.
            </p>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Heure</th>
                  <th className="py-2.5 px-3 font-medium">Condition</th>
                  <th className="py-2.5 px-3 font-medium text-right">Temp.</th>
                  <th className="py-2.5 px-3 font-medium text-right">Pluie (15m)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Neige</th>
                  <th className="py-2.5 px-3 font-medium text-right">Vent</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rafales</th>
                  <th className="py-2.5 px-3 font-medium text-right">Visibilité</th>
                  <th className="py-2.5 px-3 font-medium text-right">Foudre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {minutely15.map((m) => (
                  <tr key={m.time} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200">
                    <td className="py-2 px-3 whitespace-nowrap font-medium">{formatTimeFr(m.time)}</td>
                    <td className="py-2 px-3 font-sans whitespace-nowrap">{getWmoInfo(m.weatherCode, m.isDay).shortLabel}</td>
                    <td className="py-2 px-3 text-right font-semibold">{formatTemp(m.temperature, unit, 1)}</td>
                    <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-400 font-semibold">
                      {formatPrecip(m.precipitation, unit)}
                    </td>
                    <td className="py-2 px-3 text-right">{safeFixed(m.snowfall, 1, '0.0')} cm</td>
                    <td className="py-2 px-3 text-right">{formatWind(m.windSpeed10m, unit)}</td>
                    <td className="py-2 px-3 text-right">{formatWind(m.windGusts10m, unit)}</td>
                    <td className="py-2 px-3 text-right">{formatVisibility(m.visibility, unit)}</td>
                    <td className="py-2 px-3 text-right">
                      {m.lightningPotential != null ? `${Math.round(m.lightningPotential)} J/kg` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION 3: AIR QUALITY & POLLENS */}
      {activeSection === 'air' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Indices et polluants atmosphériques (CAMS)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{aqiInfo.advice}</p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">
                  EAQI {aq?.europeanAqi !== null && aq?.europeanAqi !== undefined ? Math.round(aq.europeanAqi) : '—'}
                </span>
                <span className={`block text-xs font-sans font-medium ${toneTextClass(aqiInfo.tone)}`}>
                  {aqiInfo.label} · US AQI {aq?.usAqi !== null && aq?.usAqi !== undefined ? Math.round(aq.usAqi) : '—'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
              {[
                { name: 'Particules PM2.5', value: aq?.pm25, unitLabel: 'µg/m³', limit: 'OMS : 15' },
                { name: 'Particules PM10', value: aq?.pm10, unitLabel: 'µg/m³', limit: 'OMS : 45' },
                { name: 'Dioxyde d’azote NO₂', value: aq?.nitrogenDioxide, unitLabel: 'µg/m³', limit: 'Trafic' },
                { name: 'Ozone O₃', value: aq?.ozone, unitLabel: 'µg/m³', limit: 'Photochim.' },
                { name: 'Dioxyde soufre SO₂', value: aq?.sulphurDioxide, unitLabel: 'µg/m³', limit: 'Industrie' },
                { name: 'Monoxyde CO', value: aq?.carbonMonoxide, unitLabel: 'µg/m³', limit: 'Combustion' },
                { name: 'Poussières désertiques', value: aq?.dust, unitLabel: 'µg/m³', limit: 'Aérosols' },
                { name: 'Profondeur optique AOD', value: aq?.aerosolOpticalDepth, unitLabel: '550 nm', limit: 'Brume' },
              ].map((item) => (
                <div key={item.name} className="pb-3 border-b border-slate-100 dark:border-slate-800/70">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.name}</p>
                  <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                    {item.value !== null && item.value !== undefined ? item.value.toFixed(1) : '—'}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">{item.unitLabel}</span>
                  </p>
                  <p className="text-[11px] text-slate-400">{item.limit}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Surveillance des 6 pollens européens
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Concentrations horaires en grains / m³ (données CAMS Europe).
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                { name: 'Graminées', val: aq?.grassPollen },
                { name: 'Bouleau', val: aq?.birchPollen },
                { name: 'Aulne', val: aq?.alderPollen },
                { name: 'Armoise', val: aq?.mugwortPollen },
                { name: 'Olivier', val: aq?.olivePollen },
                { name: 'Ambroisie', val: aq?.ragweedPollen },
              ].map((pol) => {
                const lvl = getPollenLevel(pol.val);
                return (
                  <div key={pol.name} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{pol.name}</span>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-slate-900 dark:text-white font-semibold">
                        {pol.val !== null && pol.val !== undefined ? `${pol.val.toFixed(1)} gr/m³` : '—'}
                      </span>
                      <span className={`text-xs font-sans font-medium w-20 text-right ${toneTextClass(lvl.tone)}`}>
                        {lvl.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* SECTION 4: SOLAR, UV & ASTRONOMY */}
      {activeSection === 'solar' && today && h0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Rayonnement solaire & photovoltaïque
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Rayonnement global (GHI)</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {Math.round(h0.shortwaveRadiation)} <span className="text-xs font-normal text-slate-400">W/m²</span>
                </p>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Rayonnement direct normal (DNI)</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {Math.round(h0.directNormalIrradiance)} <span className="text-xs font-normal text-slate-400">W/m²</span>
                </p>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Direct horizontal / Diffus</p>
                <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {Math.round(h0.directRadiation)} / {Math.round(h0.diffuseRadiation)} W/m²
                </p>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Énergie solaire du jour</p>
                <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {safeFixed(today.shortwaveRadiationSum, 2)} MJ/m² ({safeFixed((today.shortwaveRadiationSum ?? 0) / 3.6, 2)} kWh/m²)
                </p>
              </div>
            </div>
            <div className="pt-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">Indice UV maximum aujourd'hui</p>
              <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                UV {safeFixed(today.uvIndexMax, 1)}{' '}
                <span className={`text-sm font-sans font-medium ${toneTextClass(uvInfo.tone)}`}>
                  · {uvInfo.label}
                </span>
                <span className="text-xs font-normal text-slate-400 ml-2">
                  (ciel clair : {safeFixed(today.uvIndexClearSkyMax, 1)})
                </span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{uvInfo.advice}</p>
            </div>
          </section>

          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Éphémérides solaires & cycle lunaire
            </h2>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Lever du soleil</p>
                <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatTimeFr(today.sunrise)}
                </p>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Coucher du soleil</p>
                <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatTimeFr(today.sunset)}
                </p>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Durée du jour</p>
                <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatDurationSeconds(today.daylightDuration)}
                </p>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Ensoleillement effectif</p>
                <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatDurationSeconds(today.sunshineDuration)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-5 pt-2">
              <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
                <circle cx="32" cy="32" r="28" fill="#1e293b" stroke="#475569" strokeWidth="1.5" />
                <path
                  d={`M 32 4 A 28 28 0 1 ${moon.phase < 0.5 ? 1 : 0} 32 60 A ${Math.abs(28 * Math.cos(moon.phase * 2 * Math.PI))} 28 0 1 ${moon.phase < 0.25 || moon.phase > 0.75 ? 0 : 1} 32 4 Z`}
                  fill="#FDE68A"
                />
              </svg>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Phase lunaire actuelle</p>
                <p className="text-lg font-semibold text-slate-900 dark:text-white">{moon.label}</p>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  Illumination {moon.illumination}% · Âge lunaire {moon.ageDays} jours / 29,5
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 5: SOIL, AGRICULTURE & HYDROLOGY */}
      {activeSection === 'soil' && h0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Profil thermique & hydrique du sol (Agronomie)
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {[
                { depth: 'Surface (0 cm)', temp: h0.soilTemp0cm, moisture: h0.soilMoisture0to1cm },
                { depth: '6 cm (Semis)', temp: h0.soilTemp6cm, moisture: h0.soilMoisture3to9cm },
                { depth: '18 cm (Racines)', temp: h0.soilTemp18cm, moisture: h0.soilMoisture9to27cm },
                { depth: '54 cm (Profond)', temp: h0.soilTemp54cm, moisture: null },
              ].map((s) => (
                <div key={s.depth} className="py-3 flex items-center justify-between gap-4">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{s.depth}</span>
                  <div className="flex items-center gap-6 font-mono tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {formatTemp(s.temp, unit, 1)}
                    </span>
                    <span className="text-xs text-sky-700 dark:text-sky-400 w-28 text-right">
                      {s.moisture !== null ? `${(s.moisture * 100).toFixed(1)}% vol.` : '—'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Évapotranspiration horaire</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {safeFixed(h0.evapotranspiration, 2)} mm/h
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">ET0 FAO (cumul du jour)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {today ? `${safeFixed(today.et0FaoSum, 2)} mm` : '—'}
                </span>
              </div>
            </div>
          </section>

          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Hydrologie & débit fluvial (GloFAS 14 jours)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Modélisation du ruissellement et du débit des cours d'eau du bassin local (m³/s).
              </p>
            </div>
            {!hydrology.available ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                Aucune donnée de bassin fluvial modélisée à cette coordonnée exacte.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium text-right">Débit prévu</th>
                      <th className="py-2 px-3 font-medium text-right">Moyenne</th>
                      <th className="py-2 px-3 font-medium text-right">Max ensemble</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {hydrology.daily.slice(0, 12).map((row) => (
                      <tr key={row.date} className="text-slate-800 dark:text-slate-200">
                        <td className="py-2 px-3">{row.date}</td>
                        <td className="py-2 px-3 text-right font-semibold">
                          {row.riverDischarge != null ? `${safeFixed(row.riverDischarge, 1)} m³/s` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                          {row.riverDischargeMean != null ? `${safeFixed(row.riverDischargeMean, 1)} m³/s` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-400">
                          {row.riverDischargeMax != null ? `${safeFixed(row.riverDischargeMax, 1)} m³/s` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 6: MARINE, TIDES, OCEAN CURRENTS & ROGUE WAVES */}
      {activeSection === 'marine' && (() => {
        const tideAnalysis = marine.available
          ? analyzeTideSeries(marine.hourly, location.latitude, location.longitude, bundle.current.time)
          : null;
        const rogueRisk =
          marine.available && marine.current
            ? assessRogueWaveRisk({
                waveHeight: marine.current.waveHeight,
                wavePeriod: marine.current.wavePeakPeriod ?? marine.current.wavePeriod,
                waveDirection: marine.current.waveDirection,
                windWaveHeight: marine.current.windWaveHeight,
                swellWaveHeight: marine.current.swellWaveHeight,
                swellWaveDirection: marine.current.swellWaveDirection,
                oceanCurrentVelocity: marine.current.oceanCurrentVelocity,
                oceanCurrentDirection: marine.current.oceanCurrentDirection,
              })
            : null;

        return (
          <div className="space-y-5" data-testid="marine-tides-section">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  <Waves className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Marine, courants marins, marées & vagues scélérates</span>
                </h2>
                {onSelectLocation && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_COASTAL_PORTS.map((port) => {
                      const active = location.name.toLowerCase() === port.name.toLowerCase();
                      return (
                        <button
                          key={port.name}
                          type="button"
                          onClick={() => onSelectLocation(port)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-600 text-white border-sky-600'
                              : 'bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-500'
                          }`}
                        >
                          {port.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {!marine.available || !marine.current ? (
                <div className="space-y-4 py-3">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {location.name} est une localisation continentale sans grille océanique directe. Sélectionnez un port ci-dessus ou choisissez n’importe quel point maritime sur le Globe 3D (courants, marées et zones de vagues scélérates y sont affichés en direct) :
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={onOpenMap}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Voir courants & marées sur le Globe 3D</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Core Marine & Current Telemetry Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Vagues signif. (Hs)</p>
                      <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {marine.current.waveHeight?.toFixed(2) ?? '—'} m
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {degreesToCompassFr(marine.current.waveDirection)} · {(marine.current.wavePeakPeriod ?? marine.current.wavePeriod)?.toFixed(1) ?? '—'} s
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Houle primaire</p>
                      <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {marine.current.swellWaveHeight?.toFixed(2) ?? '—'} m
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {degreesToCompassFr(marine.current.swellWaveDirection)} · {marine.current.swellWavePeriod?.toFixed(1) ?? '—'} s
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Houle sec. / Mer vent</p>
                      <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {marine.current.secondarySwellHeight?.toFixed(2) ?? '—'} / {marine.current.windWaveHeight?.toFixed(2) ?? '—'} m
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Courant océanique</p>
                      <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {marine.current.oceanCurrentVelocity?.toFixed(2) ?? '—'} m/s
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Dir. {degreesToCompassFr(marine.current.oceanCurrentDirection)}
                        {marine.current.oceanCurrentVelocity != null
                          ? ` · ${(marine.current.oceanCurrentVelocity * 1.944).toFixed(1)} kt`
                          : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Température de l’eau</p>
                      <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatTemp(marine.current.seaSurfaceTemperature, unit, 1)}
                      </p>
                    </div>
                  </div>

                  {/* Two-Column Tides & Rogue Waves Visual Telemetry */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Tide Curve & Next High/Low Tides */}
                    {tideAnalysis && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                              Marées 24 h & niveau de la mer (MSL)
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 mt-0.5">
                              {tideAnalysis.trend === 'rising' ? (
                                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                              ) : (
                                <ArrowDownRight className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
                              )}
                              <span>{tideAnalysis.trendLabel}</span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                Coef {tideAnalysis.coefficient} ({tideAnalysis.coefficientLabel})
                              </span>
                            </p>
                          </div>
                          <span className="text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-300">
                            {tideAnalysis.currentHeightM >= 0 ? '+' : ''}
                            {tideAnalysis.currentHeightM.toFixed(2)} m
                          </span>
                        </div>

                        <div className="h-[155px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={tideAnalysis.series} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                              <defs>
                                <linearGradient id="tideAreaGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.45} />
                                  <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.04} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                              <XAxis
                                dataKey="hourLabel"
                                tick={{ fontSize: 10, fill: '#94a3b8' }}
                                interval={3}
                                axisLine={false}
                                tickLine={false}
                              />
                              <YAxis
                                tick={{ fontSize: 10, fill: '#94a3b8' }}
                                axisLine={false}
                                tickLine={false}
                                tickFormatter={(v) => `${v}m`}
                              />
                              <ReferenceLine y={0} stroke="rgba(148,163,184,0.35)" strokeDasharray="3 3" />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: '#0f172a',
                                  borderColor: '#334155',
                                  borderRadius: '8px',
                                  fontSize: '11px',
                                  color: '#f8fafc',
                                }}
                                formatter={(val) => {
                                  const num = Number(val ?? 0);
                                  return [`${num >= 0 ? '+' : ''}${num.toFixed(2)} m`, 'Niveau MSL'];
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="levelM"
                                stroke="#14b8a6"
                                strokeWidth={2.2}
                                fill="url(#tideAreaGrad)"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>

                        <dl className="grid grid-cols-3 gap-2.5 text-xs">
                          <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                            <dt className="text-[10px] text-slate-500 dark:text-slate-400">Pleine mer</dt>
                            <dd className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {tideAnalysis.nextHigh
                                ? `${tideAnalysis.nextHigh.hourLabel} (${tideAnalysis.nextHigh.heightM >= 0 ? '+' : ''}${tideAnalysis.nextHigh.heightM.toFixed(1)}m)`
                                : '—'}
                            </dd>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                            <dt className="text-[10px] text-slate-500 dark:text-slate-400">Basse mer</dt>
                            <dd className="font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400 mt-0.5">
                              {tideAnalysis.nextLow
                                ? `${tideAnalysis.nextLow.hourLabel} (${tideAnalysis.nextLow.heightM >= 0 ? '+' : ''}${tideAnalysis.nextLow.heightM.toFixed(1)}m)`
                                : '—'}
                            </dd>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                            <dt className="text-[10px] text-slate-500 dark:text-slate-400">Marnage 24 h</dt>
                            <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                              {tideAnalysis.tidalRangeM.toFixed(2)} m
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}

                    {/* Rogue Wave Risk Index & Live Physics Animation */}
                    {rogueRisk && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                              Risque de vagues scélérates (Hmax ≥ 2×Hs)
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {rogueRisk.summary}
                            </p>
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums shrink-0"
                            style={{
                              color: rogueRisk.accentColor,
                              backgroundColor: `${rogueRisk.accentColor}20`,
                              border: `1px solid ${rogueRisk.accentColor}55`,
                            }}
                          >
                            {rogueRisk.level} · {rogueRisk.riskScore}/100
                          </span>
                        </div>

                        <EventHazardAnimator
                          mode="rogue_wave"
                          intensity={Math.max(1.2, rogueRisk.significantWaveM)}
                          secondaryMetric={`Hs ${rogueRisk.significantWaveM.toFixed(1)}m → Hmax ${rogueRisk.maxExpectedWaveM.toFixed(1)}m · Prob. ${rogueRisk.rogueProbabilityPct}%`}
                          compact
                        />

                        <dl className="grid grid-cols-3 gap-2.5 text-xs">
                          <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                            <dt className="text-[10px] text-slate-500 dark:text-slate-400">Hmax estimée</dt>
                            <dd className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
                              {rogueRisk.maxExpectedWaveM.toFixed(1)} m
                            </dd>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                            <dt className="text-[10px] text-slate-500 dark:text-slate-400">Prob. 3 h</dt>
                            <dd className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-300 mt-0.5">
                              {rogueRisk.rogueProbabilityPct} %
                            </dd>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                            <dt className="text-[10px] text-slate-500 dark:text-slate-400">Courant opposé</dt>
                            <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                              {Math.round(rogueRisk.opposingCurrentFactor * 100)} %
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>

                  {/* Hourly Marine, Tide & Current Table */}
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-3 font-medium">Heure</th>
                          <th className="py-2 px-3 font-medium text-right">Vagues (Hs)</th>
                          <th className="py-2 px-3 font-medium text-right">Houle</th>
                          <th className="py-2 px-3 font-medium text-right">Marée (MSL)</th>
                          <th className="py-2 px-3 font-medium text-right">Courant</th>
                          <th className="py-2 px-3 font-medium text-right">Temp. Mer</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                        {marine.hourly.slice(0, 24).map((m) => (
                          <tr key={m.time} className="text-slate-800 dark:text-slate-200">
                            <td className="py-2 px-3">{m.time.slice(5, 16).replace('T', ' ')}</td>
                            <td className="py-2 px-3 text-right font-semibold">{m.waveHeight?.toFixed(2) ?? '—'} m</td>
                            <td className="py-2 px-3 text-right">{m.swellWaveHeight?.toFixed(2) ?? '—'} m</td>
                            <td className="py-2 px-3 text-right text-teal-700 dark:text-teal-400">
                              {m.seaLevelHeightMsl != null
                                ? `${m.seaLevelHeightMsl >= 0 ? '+' : ''}${safeFixed(m.seaLevelHeightMsl, 2)} m`
                                : '—'}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {m.oceanCurrentVelocity != null ? `${safeFixed(m.oceanCurrentVelocity, 2)} m/s` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-400">
                              {formatTemp(m.seaSurfaceTemperature, unit, 1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </div>
        );
      })()}

      {/* SECTION 7: 6 NWP MODELS + MET NORWAY + 51-MEMBER ENSEMBLE */}
      {activeSection === 'models' && (
        <div className="space-y-6">
          {/* Independent MET Norway Cross-Validation Card */}
          {metNorway.available && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Validation croisée indépendante : Institut Météorologique de Norvège (MET.no)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Flux API distinct d’Open-Meteo permettant une double vérification temps réel.
                  </p>
                </div>
                {metNorway.updatedAt && (
                  <span className="text-xs font-mono tabular-nums text-slate-400">
                    MàJ {formatTimeFr(metNorway.updatedAt)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Température</span>
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatTemp(metNorway.temperature, unit, 1)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Humidité</span>
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {metNorway.humidity !== null ? `${Math.round(metNorway.humidity)} %` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Pression MSL</span>
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatPressure(metNorway.pressureMsl, unit)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Vent</span>
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatWind(metNorway.windSpeedKmh, unit)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Pluie 1 h</span>
                  <span className="text-base font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
                    {formatPrecip(metNorway.next1hPrecip, unit)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Pluie 6 h</span>
                  <span className="text-base font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
                    {formatPrecip(metNorway.next6hPrecip, unit)}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* 10-Source Global Model Comparison Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Comparaison multi-modèles mondiaux ({Math.max(consensus.modelsCount, models.sourcesActive.length)} agences)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Évaluez la fiabilité en mesurant la dispersion entre ECMWF IFS, NOAA GFS, DWD ICON, Météo-France, GEM Canada, UK Met Office, JMA Japon, BOM Australie, CMA Chine et MET.no.
                </p>
              </div>
              <div className="font-mono tabular-nums text-right">
                <p className="text-xl font-bold text-slate-900 dark:text-white">
                  Confiance {consensus.confidencePct} %
                </p>
                <p className={`text-xs font-sans font-medium ${toneTextClass(consensus.tone)}`}>
                  {consensus.label} (écart moyen ±{consensus.avgSpreadC} °C)
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-medium">Échéance</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">ECMWF</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">GFS</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">ICON</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">Météo-Fr</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">GEM</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">UKMO</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">JMA</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">BOM</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">CMA</th>
                    <th className="py-2.5 px-2.5 font-medium text-right">MET.no</th>
                    <th className="py-2.5 px-3 font-medium text-right">Écart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {models.hourly
                    .filter((_, idx) => idx % 3 === 0)
                    .slice(0, 24)
                    .map((row) => {
                      const vals = [
                        row.ecmwfTemp,
                        row.gfsTemp,
                        row.iconTemp,
                        row.meteofranceTemp,
                        row.gemTemp,
                        row.ukmoTemp,
                        row.jmaTemp ?? null,
                        row.bomTemp ?? null,
                        row.cmaTemp ?? null,
                        row.metNorwayTemp,
                      ].filter((v): v is number => v !== null);
                      const spread = vals.length >= 2 ? Math.max(...vals) - Math.min(...vals) : null;
                      return (
                        <tr key={row.time} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200">
                          <td className="py-2 px-3 font-medium whitespace-nowrap">{row.time.slice(5, 16).replace('T', ' ')}</td>
                          <td className="py-2 px-2.5 text-right text-sky-700 dark:text-sky-400 font-semibold">{formatTemp(row.ecmwfTemp, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.gfsTemp, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.iconTemp, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.meteofranceTemp, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.gemTemp, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.ukmoTemp, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.jmaTemp ?? null, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.bomTemp ?? null, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right">{formatTemp(row.cmaTemp ?? null, unit, 1)}</td>
                          <td className="py-2 px-2.5 text-right font-semibold">{formatTemp(row.metNorwayTemp, unit, 1)}</td>
                          <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                            {spread !== null ? `±${spread.toFixed(1)}°` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>

          {/* 51-Member ECMWF Probabilistic Ensemble Table */}
          {ensemble.available && ensemble.hourly.length > 0 && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Prévision d'Ensemble Probabiliste ECMWF ({ensemble.memberCount} membres · P10 / P50 / P90)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Scénario bas (P10), médian (P50) et haut (P90) issus de {ensemble.memberCount} simulations parallèles perturbées.
                </p>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3 font-medium">Échéance</th>
                      <th className="py-2 px-3 font-medium text-right">Temp. P10 (bas)</th>
                      <th className="py-2 px-3 font-medium text-right">Temp. P50 (médiane)</th>
                      <th className="py-2 px-3 font-medium text-right">Temp. P90 (haut)</th>
                      <th className="py-2 px-3 font-medium text-right">Pluie P50</th>
                      <th className="py-2 px-3 font-medium text-right">Pluie P90 (risque)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {ensemble.hourly
                      .filter((_, i) => i % 6 === 0)
                      .slice(0, 16)
                      .map((row) => (
                        <tr key={row.time} className="text-slate-800 dark:text-slate-200">
                          <td className="py-2 px-3">{row.time.slice(5, 16).replace('T', ' ')}</td>
                          <td className="py-2 px-3 text-right text-sky-600 dark:text-sky-400">{formatTemp(row.tempP10, unit, 1)}</td>
                          <td className="py-2 px-3 text-right font-semibold">{formatTemp(row.tempP50, unit, 1)}</td>
                          <td className="py-2 px-3 text-right text-orange-600 dark:text-orange-400">{formatTemp(row.tempP90, unit, 1)}</td>
                          <td className="py-2 px-3 text-right">{formatPrecip(row.precipP50, unit)}</td>
                          <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-400 font-semibold">
                            {formatPrecip(row.precipP90, unit)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* SECTION 8: NOAA SWPC SPACE WEATHER & AURORA */}
      {activeSection === 'space' && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Météo spatiale temps réel & visibilité des aurores (NOAA SWPC)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Mesures satellitaires DSCOVR / NOAA Space Weather Prediction Center et calcul de probabilité aurorale à {location.latitude.toFixed(2)}° de latitude.
              </p>
            </div>
            {spaceWeather.observedAt && (
              <span className="text-xs font-mono tabular-nums text-slate-400">
                Obs. UTC {spaceWeather.observedAt.slice(0, 16)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 pb-5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Indice Géomagnétique Kp</p>
              <p className="mt-1 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {spaceWeather.kpIndex != null ? safeFixed(spaceWeather.kpIndex, 1) : '—'}
                <span className="text-xs font-normal text-slate-400 ml-1">/ 9</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{spaceWeather.kpStatus}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Probabilité Aurores ici</p>
              <p className="mt-1 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {auroraInfo.probabilityPct} %
              </p>
              <p className={`text-xs mt-0.5 font-medium ${toneTextClass(auroraInfo.tone)}`}>
                {auroraInfo.label}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Vent solaire (DSCOVR)</p>
              <p className="mt-1 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {spaceWeather.solarWindSpeedKms !== null ? `${spaceWeather.solarWindSpeedKms}` : '—'}
                <span className="text-xs font-normal text-slate-400 ml-1">km/s</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Densité {spaceWeather.solarWindDensity !== null ? `${spaceWeather.solarWindDensity} p/cm³` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Champ Magnétique Bz</p>
              <p className="mt-1 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {spaceWeather.bzGsmNt !== null ? `${spaceWeather.bzGsmNt}` : '—'}
                <span className="text-xs font-normal text-slate-400 ml-1">nT</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {spaceWeather.bzGsmNt !== null && spaceWeather.bzGsmNt < -5
                  ? 'Orientation sud favorable aux aurores'
                  : 'Couplage magnétosphérique calme'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 block">Échelle Tempête Géomagnétique (G)</span>
              <span className="mt-1 block text-lg font-bold font-mono text-slate-900 dark:text-white">
                {spaceWeather.geomagneticScale}
              </span>
            </div>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 block">Échelle Tempête Radiations Solaires (S)</span>
              <span className="mt-1 block text-lg font-bold font-mono text-slate-900 dark:text-white">
                {spaceWeather.solarRadiationScale}
              </span>
            </div>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 block">Échelle Perturbation Radio (R)</span>
              <span className="mt-1 block text-lg font-bold font-mono text-slate-900 dark:text-white">
                {spaceWeather.radioBlackoutScale}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 9: RAW HOURLY TELEMETRY TABLE */}
      {activeSection === 'table' && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="relative flex-1 sm:max-w-xs">
              <label htmlFor="telemetry-filter" className="sr-only">
                Filtrer le tableau horaire par date ou condition
              </label>
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="telemetry-filter"
                type="text"
                value={tableFilter}
                onChange={(e) => setTableFilter(e.target.value)}
                placeholder="Filtrer (ex: pluie, 2026-11...)"
                className="w-full h-10 sm:h-9 pl-8 pr-3 text-base sm:text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
                {([24, 72, 168] as Array<24 | 72 | 168>).map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    onClick={() => setTableRange(hours)}
                    aria-pressed={tableRange === hours}
                    className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      tableRange === hours
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {hours} h
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>JSON</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Date / Heure</th>
                  <th className="py-2.5 px-3 font-medium">Condition</th>
                  <th className="py-2.5 px-3 font-medium text-right">Temp.</th>
                  <th className="py-2.5 px-3 font-medium text-right">850 hPa</th>
                  <th className="py-2.5 px-3 font-medium text-right">Pluie</th>
                  <th className="py-2.5 px-3 font-medium text-right">Vent</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rafales</th>
                  <th className="py-2.5 px-3 font-medium text-right">Pression</th>
                  <th className="py-2.5 px-3 font-medium text-right">UV</th>
                  <th className="py-2.5 px-3 font-medium text-right">CAPE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {filteredTableRows.map((h) => (
                  <tr key={h.time} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200">
                    <td className="py-2 px-3 whitespace-nowrap">
                      {h.time.slice(5, 10)} {formatHourFr(h.time)}
                    </td>
                    <td className="py-2 px-3 font-sans whitespace-nowrap">
                      {getWmoInfo(h.weatherCode, h.isDay).shortLabel}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold">{formatTemp(h.temperature, unit, 1)}</td>
                    <td className="py-2 px-3 text-right text-indigo-700 dark:text-indigo-400">
                      {formatTemp(h.temp850hPa, unit, 1)}
                    </td>
                    <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-400">
                      {formatPrecip(h.precipitation, unit)}
                    </td>
                    <td className="py-2 px-3 text-right">{formatWind(h.windSpeed10m, unit)}</td>
                    <td className="py-2 px-3 text-right">{formatWind(h.windGusts10m, unit)}</td>
                    <td className="py-2 px-3 text-right">{formatPressure(h.pressureMsl, unit)}</td>
                    <td className="py-2 px-3 text-right">{safeFixed(h.uvIndex, 1)}</td>
                    <td className="py-2 px-3 text-right">{Math.round(h.cape ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
