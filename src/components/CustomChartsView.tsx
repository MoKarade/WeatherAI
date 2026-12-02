import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  Brush,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { CompleteWeatherBundle, UnitSystem } from '../types/weather';
import {
  buildChartDataset,
  buildNormalizedDataset,
  CHART_PRESETS,
  CHART_VARIABLES,
  planChartAxes,
  type ChartDataRow,
  type ChartSeriesKind,
  type ChartTimeframe,
} from '../utils/chartConfig';
import { buildHourlyCsv } from '../utils/weatherMath';
import { getInitialMobilePanelState, isCompactPhoneWidth } from '../utils/mobileViewport';

interface CustomChartsViewProps {
  bundle: CompleteWeatherBundle;
  unit: UnitSystem;
  initialPresetId?: string;
  darkMode: boolean;
  onAskAi: (prompt: string) => void;
}

type StyleOverride = 'auto' | ChartSeriesKind;
type ScaleMode = 'multi' | 'normalized';

interface NightBand {
  start: string;
  end: string;
}

function computeNightBands(rows: ChartDataRow[]): NightBand[] {
  const bands: NightBand[] = [];
  let startKey: string | null = null;
  let lastKey: string | null = null;

  for (const row of rows) {
    const key = String(row.xKey ?? '');
    const isNight = row.isDay === false;
    if (isNight) {
      if (!startKey) startKey = key;
      lastKey = key;
    } else if (startKey && lastKey) {
      bands.push({ start: startKey, end: lastKey });
      startKey = null;
      lastKey = null;
    }
  }
  if (startKey && lastKey) {
    bands.push({ start: startKey, end: lastKey });
  }
  return bands;
}

export function CustomChartsView({
  bundle,
  unit,
  initialPresetId,
  darkMode,
  onAskAi,
}: CustomChartsViewProps) {
  const [activePresetId, setActivePresetId] = useState<string>(initialPresetId || 'temp-rain');
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('48h');
  const [selectedVars, setSelectedVars] = useState<string[]>([
    'temperature',
    'apparentTemperature',
    'precipitation',
  ]);
  const [styleMode, setStyleMode] = useState<StyleOverride>('auto');
  const [scaleMode, setScaleMode] = useState<ScaleMode>('multi');
  const [showPicker, setShowPicker] = useState<boolean>(() =>
    getInitialMobilePanelState(typeof window !== 'undefined' ? window.innerWidth : 1024)
  );
  const [isMobileChart, setIsMobileChart] = useState<boolean>(() =>
    isCompactPhoneWidth(typeof window !== 'undefined' ? window.innerWidth : 1024)
  );
  const [activeCategory, setActiveCategory] = useState<string>('Toutes');

  useEffect(() => {
    const onResize = () => setIsMobileChart(isCompactPhoneWidth(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (initialPresetId) {
      const preset = CHART_PRESETS.find((p) => p.id === initialPresetId);
      if (preset) {
        setActivePresetId(preset.id);
        setTimeframe(preset.timeframe);
        setSelectedVars(preset.variables);
      }
    }
  }, [initialPresetId]);

  const applyPreset = (presetId: string) => {
    const preset = CHART_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePresetId(preset.id);
    setTimeframe(preset.timeframe);
    setSelectedVars(preset.variables);
  };

  const toggleVariable = (varId: string) => {
    setActivePresetId('custom');
    setSelectedVars((prev) => {
      if (prev.includes(varId)) {
        return prev.length > 1 ? prev.filter((id) => id !== varId) : prev;
      }
      if (prev.length >= 7) {
        return [...prev.slice(1), varId];
      }
      return [...prev, varId];
    });
  };

  const isVarAvailableForTimeframe = (
    v: (typeof CHART_VARIABLES)[number],
    tf: ChartTimeframe
  ) => {
    if (tf === '3h') return Boolean(v.availableIn15Min);
    if (tf === '16d') return v.availableInDaily;
    return true;
  };

  const activeVarDefs = useMemo(() => {
    return selectedVars
      .map((id) => CHART_VARIABLES.find((v) => v.id === id))
      .filter((v): v is NonNullable<typeof v> => Boolean(v))
      .filter((v) => isVarAvailableForTimeframe(v, timeframe));
  }, [selectedVars, timeframe]);

  const effectiveVars = activeVarDefs.length > 0 ? activeVarDefs : [CHART_VARIABLES[0]];

  const rawData = useMemo(
    () => buildChartDataset(bundle, timeframe, unit),
    [bundle, timeframe, unit]
  );

  const axisPlan = useMemo(
    () => planChartAxes(effectiveVars, rawData, unit),
    [effectiveVars, rawData, unit]
  );

  const effectiveScaleMode: ScaleMode =
    scaleMode === 'normalized' && axisPlan.axes.length >= 2 ? 'normalized' : 'multi';

  const chartData = useMemo(
    () =>
      effectiveScaleMode === 'normalized'
        ? buildNormalizedDataset(rawData, effectiveVars)
        : rawData,
    [effectiveScaleMode, rawData, effectiveVars]
  );

  const rowByXKey = useMemo(() => {
    const map = new Map<string, ChartDataRow>();
    for (const r of rawData) {
      map.set(String(r.xKey ?? ''), r);
    }
    return map;
  }, [rawData]);

  // Day boundary markers (midnights) and nighttime bands for effortless time-scale readability
  const dayBoundaries = useMemo(() => {
    if (timeframe === '16d' || timeframe === '3h') return [];
    const seen = new Set<string>();
    const list: Array<{ xKey: string; dayLabel: string }> = [];
    for (let i = 0; i < rawData.length; i++) {
      const r = rawData[i];
      const dk = String(r.dayKey ?? '');
      if (i > 0 && dk && !seen.has(dk) && r.isNewDay) {
        seen.add(dk);
        list.push({ xKey: String(r.xKey), dayLabel: String(r.dayLabel) });
      } else if (i === 0 && dk) {
        seen.add(dk);
      }
    }
    return list;
  }, [rawData, timeframe]);

  const nightBands = useMemo(() => {
    if (timeframe === '16d') return [];
    return computeNightBands(rawData);
  }, [rawData, timeframe]);

  // Clean explicit X-axis ticks aligned to natural meteorological hours (00h, 06h, 12h, 18h / every 3h / every 30m)
  const explicitXTicks = useMemo(() => {
    if (rawData.length === 0) return [];
    if (timeframe === '16d') {
      return rawData
        .filter((_, idx) => idx % 2 === 0 || idx === rawData.length - 1)
        .map((r) => String(r.xKey));
    }
    if (timeframe === '3h') {
      return rawData
        .filter((_, idx) => idx % 2 === 0)
        .map((r) => String(r.xKey));
    }
    if (timeframe === '24h') {
      return rawData
        .filter((r, idx) => {
          const h = Number(String(r.fullTime ?? '').slice(11, 13));
          return idx === 0 || h % 3 === 0;
        })
        .map((r) => String(r.xKey));
    }
    if (timeframe === '48h') {
      return rawData
        .filter((r, idx) => {
          const h = Number(String(r.fullTime ?? '').slice(11, 13));
          return idx === 0 || h % 6 === 0;
        })
        .map((r) => String(r.xKey));
    }
    // 7d (3h step): mark 00h and 12h each day so every day has midnight + noon clearly spaced
    return rawData
      .filter((r, idx) => {
        const h = Number(String(r.fullTime ?? '').slice(11, 13));
        return idx === 0 || h === 0 || h === 12;
      })
      .map((r) => String(r.xKey));
  }, [rawData, timeframe]);

  const categories = useMemo(() => {
    const set = new Set<string>(['Toutes']);
    for (const v of CHART_VARIABLES) {
      if (isVarAvailableForTimeframe(v, timeframe)) {
        set.add(v.category);
      }
    }
    return Array.from(set);
  }, [timeframe]);

  const visibleVariables = useMemo(() => {
    return CHART_VARIABLES.filter((v) => {
      if (!isVarAvailableForTimeframe(v, timeframe)) return false;
      if (activeCategory !== 'Toutes' && v.category !== activeCategory) return false;
      return true;
    });
  }, [timeframe, activeCategory]);

  const handleExportCsv = () => {
    const csv = buildHourlyCsv(bundle);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meteoscope-${bundle.location.name.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const gridStroke = darkMode ? '#1e293b' : '#e2e8f0';
  const tickFill = darkMode ? '#94a3b8' : '#64748b';
  const dayTickFill = darkMode ? '#e2e8f0' : '#0f172a';
  const dayLineStroke = darkMode ? '#334155' : '#cbd5e1';
  const nightFill = darkMode ? '#0f172a' : '#1e293b';

  // Two-line crisp SVG tick: Hour on line 1, bold Day label on line 2 when a day starts
  const renderTimeTick = (props: {
    x?: number | string;
    y?: number | string;
    payload?: { value?: string };
    index?: number;
  }) => {
    const x = Number(props.x ?? 0);
    const y = Number(props.y ?? 0);
    const xKey = String(props.payload?.value ?? '');
    const row = rowByXKey.get(xKey);
    if (!row) return null;

    if (timeframe === '16d') {
      return (
        <g transform={`translate(${x},${y})`}>
          <text
            x={0}
            y={0}
            dy={14}
            textAnchor="middle"
            fill={dayTickFill}
            fontSize={11}
            fontWeight={600}
            fontFamily="JetBrains Mono, monospace"
          >
            {String(row.dayLabel)}
          </text>
        </g>
      );
    }

    const hourStr = String(row.tickHour ?? '');
    const showDaySecondLine = Boolean(row.isMidnight || row.isNewDay || props.index === 0);

    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={0}
          y={0}
          dy={13}
          textAnchor="middle"
          fill={showDaySecondLine ? dayTickFill : tickFill}
          fontSize={11}
          fontWeight={showDaySecondLine ? 600 : 400}
          fontFamily="JetBrains Mono, monospace"
        >
          {hourStr}
        </text>
        {showDaySecondLine && (
          <text
            x={0}
            y={0}
            dy={28}
            textAnchor="middle"
            fill={darkMode ? '#38bdf8' : '#0284c7'}
            fontSize={10}
            fontWeight={700}
            fontFamily="DM Sans, sans-serif"
          >
            {String(row.dayLabel)}
          </text>
        )}
      </g>
    );
  };

  // Custom tooltip showing full French date/hour + exact real values even in normalized mode
  const renderCustomTooltip = ({
    active,
    payload,
    label,
  }: {
    active?: boolean;
    payload?: Array<{
      dataKey?: string;
      name?: string;
      value?: number | null;
      color?: string;
      payload?: ChartDataRow;
    }>;
    label?: string;
  }) => {
    if (!active || !payload || payload.length === 0) return null;
    const rawRow = rowByXKey.get(String(label ?? '')) ?? payload[0]?.payload;
    const heading = String(rawRow?.tooltipTime ?? label ?? '');
    const isNight = rawRow?.isDay === false;

    return (
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg px-3.5 py-2.5 text-xs min-w-[210px]">
        <div className="flex items-center justify-between gap-3 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
          <span className="font-semibold text-slate-900 dark:text-white">{heading}</span>
          {timeframe !== '16d' && (
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {isNight ? 'Nuit' : 'Jour'}
            </span>
          )}
        </div>
        <div className="space-y-1">
          {payload.map((entry) => {
            const varId = String(entry.dataKey ?? '');
            const def = CHART_VARIABLES.find((v) => v.id === varId);
            const rawVal =
              effectiveScaleMode === 'normalized'
                ? rawRow?.[varId]
                : entry.value;
            const formattedVal =
              typeof rawVal === 'number' && Number.isFinite(rawVal)
                ? `${rawVal} ${def ? def.unit(unit) : ''}`.trim()
                : '—';

            return (
              <div key={varId} className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: def?.color || entry.color || '#0284c7' }}
                  />
                  <span>{def?.label || entry.name}</span>
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white shrink-0">
                  {formattedVal}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const firstAxisId =
    effectiveScaleMode === 'normalized'
      ? 'norm-axis'
      : axisPlan.axes[0]?.id ?? 'axis-temp';

  return (
    <div className="space-y-4 sm:space-y-6 animate-view-enter">
      {/* Header + Presets */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 sm:gap-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              Graphiques prévisionnels — {bundle.location.name}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Combinez librement jusqu’à 7 variables : chaque unité physique reçoit automatiquement sa propre échelle Y adaptée (ou mode normalisé) avec repères jour/nuit.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPicker((v) => !v)}
              aria-expanded={showPicker}
              className="touch-press min-h-[42px] sm:min-h-[40px] px-3 py-2 text-xs font-medium rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{showPicker ? 'Masquer variables' : `Variables (${selectedVars.length})`}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="touch-press min-h-[42px] sm:min-h-[40px] px-3 py-2 text-xs font-medium rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onAskAi(
                  `Analyse l'évolution des variables suivantes sur ${timeframe} à ${bundle.location.name} : ${effectiveVars.map((v) => v.label).join(', ')}. Mets en évidence les pics, minimums, divergences de modèles et changements clés.`
                )
              }
              className="touch-press min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl sm:rounded-lg bg-sky-600 text-white hover:bg-sky-700 whitespace-nowrap cursor-pointer"
            >
              Interpréter via IA
            </button>
          </div>
        </div>

        {/* Presets Row */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 pt-3.5 sm:pt-4 border-t border-slate-100 dark:border-slate-800">
          <div
            className="mobile-snap-row flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-0.5"
            role="group"
            aria-label="Modèles de graphiques prédéfinis"
          >
            {CHART_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  aria-pressed={active}
                  className={`touch-press min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="mobile-snap-row flex items-center gap-2 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-0.5">
            {/* Timeframe Selector */}
            <div
              role="group"
              aria-label="Horizon temporel"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl sm:rounded-lg"
            >
              {(
                [
                  { id: '3h', label: '15 min' },
                  { id: '24h', label: '24 h' },
                  { id: '48h', label: '48 h' },
                  { id: '7d', label: '7 j' },
                  { id: '16d', label: '16 j' },
                ] as Array<{ id: ChartTimeframe; label: string }>
              ).map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  aria-pressed={timeframe === tf.id}
                  className={`touch-press min-h-[34px] sm:min-h-0 px-2.5 py-1 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    timeframe === tf.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Adaptive Scale Mode Selector (when 2+ physical units are combined) */}
            {axisPlan.axes.length >= 2 && (
              <div
                role="group"
                aria-label="Mode d'échelle verticale"
                className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => setScaleMode('multi')}
                  aria-pressed={effectiveScaleMode === 'multi'}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    effectiveScaleMode === 'multi'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Axes auto ({axisPlan.axes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScaleMode('normalized')}
                  aria-pressed={effectiveScaleMode === 'normalized'}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    effectiveScaleMode === 'normalized'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Normalisé (0–100%)
                </button>
              </div>
            )}

            {/* Chart Style Selector */}
            <div
              role="group"
              aria-label="Style de tracé"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              {(
                [
                  { id: 'auto', label: 'Combiné' },
                  { id: 'line', label: 'Courbes' },
                  { id: 'area', label: 'Aires' },
                  { id: 'bar', label: 'Barres' },
                ] as Array<{ id: StyleOverride; label: string }>
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyleMode(s.id)}
                  aria-pressed={styleMode === s.id}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    styleMode === s.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Main Chart Viewport */}
      <section
        aria-label="Zone graphique prévisionnelle"
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl p-3.5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {effectiveScaleMode === 'normalized' ? (
              <span>
                Mode corrélation normalisée <strong className="text-slate-900 dark:text-white">0 → 100 %</strong>
              </span>
            ) : (
              axisPlan.axes.map((ax) => (
                <span key={ax.id} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: ax.color }}
                  />
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {ax.orientation === 'left' ? 'Gauche' : 'Droite'} ({ax.unitLabel})
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    {ax.domain[0]} → {ax.domain[1]}
                  </span>
                </span>
              ))
            )}
            {timeframe !== '16d' && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <span className="w-3 h-2.5 rounded-xs bg-slate-800/15 dark:bg-slate-200/10 border border-slate-300 dark:border-slate-700 inline-block" />
                Zones ombrées = Nuit
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => applyPreset('temp-rain')}
            className="min-h-[32px] text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Réinitialiser</span>
          </button>
        </div>

        <div className="w-full h-[300px] sm:h-[450px]" data-testid="custom-forecast-chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={
                isMobileChart
                  ? { top: 18, right: 4, left: -4, bottom: 8 }
                  : { top: 22, right: 12, left: 4, bottom: 16 }
              }
            >
              <defs>
                {effectiveVars.map((v) => (
                  <linearGradient key={v.id} id={`grad-${v.id}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={v.color} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={v.color} stopOpacity={0.01} />
                  </linearGradient>
                ))}
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />

              {/* Subtle Night Shading Bands */}
              {nightBands.map((band, idx) => (
                <ReferenceArea
                  key={`night-${idx}`}
                  x1={band.start}
                  x2={band.end}
                  yAxisId={firstAxisId}
                  fill={nightFill}
                  fillOpacity={darkMode ? 0.35 : 0.045}
                  ifOverflow="extendDomain"
                />
              ))}

              {/* Vertical Day-Boundary Separators at Midnight */}
              {dayBoundaries.map((b) => (
                <ReferenceLine
                  key={`day-${b.xKey}`}
                  x={b.xKey}
                  yAxisId={firstAxisId}
                  stroke={dayLineStroke}
                  strokeDasharray="4 4"
                  strokeWidth={1.2}
                  label={{
                    value: b.dayLabel,
                    position: 'top',
                    fill: darkMode ? '#38bdf8' : '#0284c7',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
              ))}

              <XAxis
                dataKey="xKey"
                ticks={explicitXTicks}
                interval={0}
                tick={renderTimeTick as never}
                tickLine={{ stroke: gridStroke }}
                axisLine={{ stroke: gridStroke }}
                height={42}
              />

              {effectiveScaleMode === 'normalized' ? (
                <YAxis
                  yAxisId="norm-axis"
                  orientation="left"
                  domain={[0, 100]}
                  tick={{ fill: tickFill, fontSize: isMobileChart ? 10 : 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                  unit={isMobileChart ? '%' : ' %'}
                  width={isMobileChart ? 36 : 52}
                />
              ) : (
                axisPlan.axes.map((ax) => (
                  <YAxis
                    key={ax.id}
                    yAxisId={ax.id}
                    orientation={ax.orientation}
                    domain={ax.domain}
                    allowDataOverflow={false}
                    tick={{ fill: ax.color, fontSize: isMobileChart ? 10 : 11, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                    axisLine={{ stroke: ax.color, strokeOpacity: 0.45 }}
                    unit={isMobileChart ? '' : ` ${ax.unitLabel}`}
                    width={isMobileChart ? 36 : ax.width}
                  />
                ))
              )}

              <Tooltip content={renderCustomTooltip as never} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />

              {effectiveVars.map((v) => {
                const axisId =
                  effectiveScaleMode === 'normalized'
                    ? 'norm-axis'
                    : axisPlan.axisByVarId[v.id] ?? firstAxisId;
                const kind: ChartSeriesKind = styleMode === 'auto' ? v.defaultKind : styleMode;
                const displayName = `${v.label} (${v.unit(unit)})`;

                if (kind === 'bar') {
                  return (
                    <Bar
                      key={v.id}
                      yAxisId={axisId}
                      dataKey={v.id}
                      name={displayName}
                      fill={v.color}
                      fillOpacity={0.65}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={22}
                      animationDuration={280}
                    />
                  );
                }

                if (kind === 'area') {
                  return (
                    <Area
                      key={v.id}
                      yAxisId={axisId}
                      type="monotone"
                      dataKey={v.id}
                      name={displayName}
                      stroke={v.color}
                      strokeWidth={2}
                      fill={`url(#grad-${v.id})`}
                      dot={false}
                      activeDot={{ r: 4 }}
                      connectNulls
                      animationDuration={280}
                    />
                  );
                }

                return (
                  <Line
                    key={v.id}
                    yAxisId={axisId}
                    type="monotone"
                    dataKey={v.id}
                    name={displayName}
                    stroke={v.color}
                    strokeWidth={2.2}
                    dot={false}
                    activeDot={{ r: 4 }}
                    connectNulls
                    animationDuration={280}
                  />
                );
              })}

              {!isMobileChart &&
                (timeframe === '48h' || timeframe === '7d' || timeframe === '16d') &&
                chartData.length > 10 && (
                  <Brush
                    dataKey="label"
                    height={24}
                    stroke={darkMode ? '#38bdf8' : '#0284c7'}
                    fill={darkMode ? '#0f172a' : '#f8fafc'}
                    travellerWidth={10}
                  />
                )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Variable Customizer Panel */}
      {showPicker && (
        <section
          aria-label="Sélecteur de variables météorologiques"
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Bibliothèque des variables ({selectedVars.length}/7 sélectionnées)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Activez ou désactivez les courbes : les échelles Y s’adaptent automatiquement à chaque combinaison.
              </p>
            </div>
            <div
              className="flex items-center gap-1 overflow-x-auto flex-nowrap sm:flex-wrap no-scrollbar pb-0.5"
              role="group"
              aria-label="Filtrer les variables par catégorie"
            >
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  aria-pressed={activeCategory === cat}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeCategory === cat
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {visibleVariables.map((v) => {
              const active = selectedVars.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => toggleVariable(v.id)}
                  aria-pressed={active}
                  className={`px-3 py-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    active
                      ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/40 dark:border-sky-500 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: v.color }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium truncate">{v.label}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {v.unit(unit)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
