import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerCode from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudRain,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Link2,
  Loader2,
  Map as MapFlatIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Mountain,
  Navigation,
  Orbit,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sun,
  Thermometer,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type {
  GeoLocation,
  GlobalAnalysisResponse,
  GlobalEventCategory,
  GlobalWeatherEvent,
  OceanLiveResponse,
  RadarTimelineData,
  RegionalForecastGridResponse,
  SpaceWeatherData,
  UnitSystem,
} from '../types/weather';
import {
  GEOMET_WMS_LAYERS,
  HEATMAP_LEGENDS,
  buildCachedGeometProxyTileUrl,
  buildContinuousForecastTimeline,
  computeZoomDetailSpan,
  estimateCameraAltitudeKm,
  extractGridLayerValues,
  extractGridWindUvValues,
  renderWeatherTileCanvas,
  sampleWeatherFieldAtLatLon,
  type CloudTileDynamicsGrids,
  type ColorStop,
  type HeatmapLayerKey,
  type LayerVisualPattern,
} from '../utils/mapHeatmap';
import {
  computeAdaptiveWxTileBudget,
  safeFormatDateFr,
  sanitizeCssHexColor,
} from '../utils/safeFormat';
import { fetchJsonSafe } from '../utils/safeJson';
import {
  GLOBAL_GRID_REFRESH_MS,
  RADAR_TIMELINE_REFRESH_MS,
  shouldTriggerStaleRefresh,
} from '../utils/refreshSchedule';
import {
  buildLookaheadStepIndices,
  buildPressureCentersGeoJson,
  buildStormLightningGeoJson,
  buildUnifiedForecastTimeline,
  buildUvSunMarkersGeoJson,
  buildWindArrowsGeoJson,
  computeViewportColorScale,
  computeVisibleTileCoords,
  resolveClosestStepIndex,
  resolveLayerTimestamp,
  tileCoordToEpsg3857Bbox,
  type ColorScaleMode,
  type DynamicColorScale,
  type ViewportBounds,
} from '../utils/mapPreload';
import {
  getDoubleBufferSwapTiming,
  getWorkerSafeGeoJsonCadence,
  resolveUseHdStationGrid,
  shouldCommitDoubleBufferSwap,
  shouldCommitOnSoftTimeout,
} from '../utils/layerStabilizer';
import { getEventCategoryMeta } from '../utils/globalMath';
import { analyzeViewportAtmosphere } from '../utils/weatherInsights';
import {
  buildComprehensiveSpaceGlobeGeoJson,
  buildSolarTerminatorGeoJson,
  computeOrbitalVisibility,
  computeSubsolarPoint,
  type OrbitalSpaceTopic,
  type SpaceGlobePointProperties,
} from '../utils/orbitalSpace';
import {
  buildAnimatedAuroralCurtainsGeoJson,
  buildGuidedSpaceTourStops,
  buildKineticSpaceOverlayGeoJson,
} from '../utils/spaceKinematics';
import {
  buildEventGlobeContextCard,
  buildOceanCurrentGlobeContextCard,
  buildRogueWaveGlobeContextCard,
  buildSpacePointGlobeContextCard,
  buildSpaceZoneGlobeContextCard,
  buildTideStationGlobeContextCard,
  type GlobeContextCardData,
} from '../utils/globeContextData';
import {
  buildDynamicRogueWaveSimulation,
  buildGlobalOceanCurrentsGeoJson,
  buildGlobalTideStationsGeoJson,
  buildHazardShockwaveGeoJson,
  buildOceanCurrentStreamlineGeometry,
  buildOceanCurrentVectorsGeoJson,
} from '../utils/oceanographyMath';
import {
  resolveClosestMapClickCandidate,
  type GlobeClickCandidate,
} from '../utils/globeHitTest';
import { GlobeContextCard } from './GlobeContextCard';
import { GlobeShockwaveController } from './GlobeShockwaveController';
import { OrbitalSpaceOverlay } from './OrbitalSpaceOverlay';
import { UnifiedMapFilterPanel } from './UnifiedMapFilterPanel';
import {
  countTotalActiveFilters,
  createEventCategoryFilters,
  toggleCategorizedItem,
  toggleCategoryMaster,
  type EventCategoryFilters,
  type OceanItemKey,
} from '../utils/mapFilterHub';
import {
  degreesToCompassFr,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatTempShort,
  formatWind,
} from '../utils/weatherMath';
import {
  buildSmoothWindDashFrames,
  buildWind3dStreamlineGeometry,
  computeAtmosphericDepthMetrics,
  computeSubsolarUnitSphereVec,
  packAtmosphericDataTexture,
  resolveMapTransportMode,
  type MapTransportMode,
} from '../utils/volumetricAtmosphere';
import {
  createAtmosphericDepthLayer,
  createEarthDayNightAtmosphereLayer,
  createOceanCurrents3dLayer,
  createSpace3dTrajectoriesLayer,
  createVolumetricCloudsLayer,
  createVolumetricWindLayer,
  type EarthLightingSharedState,
  type OceanCurrents3dSharedState,
  type ProjectedSpaceAnchor,
  type Space3dSharedState,
  type VolumetricSharedState,
  type Wind3dSharedState,
} from '../utils/globeVolumetricLayers';
import {
  buildHoveredBolide3dGeometry,
  buildSpace3dGeometry,
  buildSpaceEventFilterCatalog,
  DEFAULT_SPACE_CATEGORY_FILTERS,
  filterFeatureCollectionBySpaceCategories,
  hasAnySpaceCategoryActive,
  SPACE_CATEGORY_META,
  type Space3dAnchor,
  type SpaceCategoryFilters,
  type SpaceCategoryKey,
  type SpaceEventFilterItem,
} from '../utils/space3dGeometry';
import { buildPrecipitationMotionVectorsGeoJson } from '../utils/precipMotionVectors';
import {
  buildIsolatedDemSources,
  HILLSHADE_DEM_SOURCE_ID,
  resolveTerrainRenderPolicy,
  TERRAIN_3D_DEM_SOURCE_ID,
} from '../utils/globeTerrainConfig';
import { clamp01, lerpOceanCurrentVectors } from '../utils/vectorLerp';
import {
  recycleGeoJsonSourcesWithGc,
  type GeoJsonSourceData,
  type ManagedVectorSourceSpec,
} from '../utils/mapVectorGc';
import { buildSafeGeodesicRingSegments } from '../utils/shockwaveAnimation';
import {
  buildSatelliteTileUrl,
  fetchGlobalSatelliteCloudAtlas,
  type PackedSatelliteCloudAtlas,
  type SatelliteTimesResponse,
} from '../utils/satelliteCloudAtlas';

const OCEAN_VECTOR_GC_SPECS: readonly ManagedVectorSourceSpec[] = [
  {
    sourceId: 'ocean-currents-source',
    layerIds: [
      'ocean-currents-glow-layer',
      'ocean-currents-line-layer',
      'ocean-currents-flow-layer',
    ],
  },
  {
    sourceId: 'ocean-currents-vectors-source',
    layerIds: ['ocean-currents-vectors-glow-layer', 'ocean-currents-vectors-layer'],
  },
  {
    sourceId: 'ocean-currents-vector-points-source',
    layerIds: ['ocean-currents-vector-labels-layer'],
  },
];

function buildOnDemandHazardWaveGeoJson(
  ev: GlobalWeatherEvent,
  phase01: number
): GeoJsonSourceData {
  const builtin = buildHazardShockwaveGeoJson([ev], phase01);
  if (builtin.features.length > 0) {
    return builtin as unknown as GeoJsonSourceData;
  }
  const p = ((phase01 % 1) + 1) % 1;
  const meta = getEventCategoryMeta(ev.category);
  const features: Array<{
    type: 'Feature';
    properties: Record<string, string | number>;
    geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  }> = [];
  for (let w = 0; w < 2; w++) {
    const wp = (p + w * 0.5) % 1;
    const radiusKm = 45 + wp * 340;
    const segs = buildSafeGeodesicRingSegments(ev.latitude, ev.longitude, radiusKm, 36);
    const opacity = Number(Math.max(0.08, (1 - wp) * 0.82).toFixed(2));
    for (const seg of segs) {
      features.push({
        type: 'Feature',
        properties: {
          eventId: ev.id,
          hazardKind: ev.category,
          color: meta.color,
          opacity,
          width: Number((2.6 - wp * 1.1).toFixed(2)),
        },
        geometry: { type: 'LineString', coordinates: seg },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export interface MapFocusTarget {
  lat: number;
  lon: number;
  zoom?: number;
  label?: string;
}

interface InteractiveMapViewProps {
  location: GeoLocation | null;
  unit: UnitSystem;
  darkMode: boolean;
  globalAnalysis: GlobalAnalysisResponse | null;
  spaceWeather: SpaceWeatherData | null;
  bundleCloudCoverPct?: number | null;
  bundleUvIndex?: number | null;
  focusTarget?: MapFocusTarget | null;
  onClearFocusTarget?: () => void;
  onSelectLocation: (loc: GeoLocation, switchToOverview?: boolean) => void;
  onAddLocation: (loc: GeoLocation) => void;
  onOpenSpaceTab?: () => void;
  onAskAi?: (prompt: string) => void;
}

type CoreOverlayKey = 'temperature' | 'clouds' | 'uv' | 'wind' | 'precipitation';
type NasaLayerKey = 'nasa_truecolor' | 'nasa_sst' | 'nasa_imerg';
type ExtraOverlayKey = 'pressure' | 'cape' | 'aqi' | NasaLayerKey | 'radar' | 'satellite';
type BaseMapStyle = 'earth' | 'topo' | 'plan' | 'dark';
type PlaybackSpeed = 1 | 2 | 4;

interface PointWeatherReading {
  temperatureC: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  uvIndex: number | null;
}

// Render order on the 3D globe (bottom -> top) so luminous clouds, rain, UV, and wind stack harmoniously over Temperature
const CORE_OVERLAY_ORDER: CoreOverlayKey[] = ['temperature', 'clouds', 'wind', 'uv', 'precipitation'];

const CORE_OVERLAY_META: Array<{
  id: CoreOverlayKey;
  label: string;
  shortLabel: string;
  patternTag: string;
  hudGlyph: string;
  defaultOpacity: number;
  activeCardClass: string;
  checkboxClass: string;
  iconActiveClass: string;
  badgeClass: string;
  sliderAccent: string;
}> = [
  {
    id: 'temperature',
    label: 'Températures',
    shortLabel: 'Temp.',
    patternTag: 'Gradient',
    hudGlyph: '■',
    defaultOpacity: 0.56,
    activeCardClass: 'bg-orange-500/14 border-orange-400/55',
    checkboxClass: 'bg-orange-500 border-orange-400 text-white',
    iconActiveClass: 'text-orange-300',
    badgeClass: 'bg-orange-500/25 text-orange-200',
    sliderAccent: 'accent-orange-400',
  },
  {
    id: 'clouds',
    label: 'Nuages 3D volumétriques',
    shortLabel: 'Nuages 3D',
    patternTag: 'Shader 3D',
    hudGlyph: '☁',
    defaultOpacity: 0.92,
    activeCardClass: 'bg-slate-400/18 border-slate-300/55',
    checkboxClass: 'bg-sky-500 border-sky-300 text-white',
    iconActiveClass: 'text-slate-100',
    badgeClass: 'bg-white/15 text-slate-100',
    sliderAccent: 'accent-sky-300',
  },
  {
    id: 'precipitation',
    label: 'Précipitations',
    shortLabel: 'Pluie',
    patternTag: 'Fronts & pluies',
    hudGlyph: '≈',
    defaultOpacity: 0.84,
    activeCardClass: 'bg-cyan-500/15 border-cyan-400/55',
    checkboxClass: 'bg-cyan-500 border-cyan-400 text-white',
    iconActiveClass: 'text-cyan-300',
    badgeClass: 'bg-cyan-500/25 text-cyan-200',
    sliderAccent: 'accent-cyan-400',
  },
  {
    id: 'wind',
    label: 'Vent 10 m',
    shortLabel: 'Vent',
    patternTag: 'Flux courbes',
    hudGlyph: '⇝',
    defaultOpacity: 0.68,
    activeCardClass: 'bg-emerald-500/15 border-emerald-400/55',
    checkboxClass: 'bg-emerald-500 border-emerald-400 text-white',
    iconActiveClass: 'text-emerald-300',
    badgeClass: 'bg-emerald-500/25 text-emerald-200',
    sliderAccent: 'accent-emerald-400',
  },
  {
    id: 'uv',
    label: 'Indices UV',
    shortLabel: 'UV',
    patternTag: 'Halo solaire',
    hudGlyph: '☼',
    defaultOpacity: 0.78,
    activeCardClass: 'bg-fuchsia-500/15 border-fuchsia-400/55',
    checkboxClass: 'bg-fuchsia-500 border-fuchsia-400 text-white',
    iconActiveClass: 'text-fuchsia-300',
    badgeClass: 'bg-fuchsia-500/25 text-fuchsia-200',
    sliderAccent: 'accent-fuchsia-400',
  },
];

function getVisualPatternForLayer(layer: HeatmapLayerKey, superposed: boolean): LayerVisualPattern {
  if (layer === 'precipitation') return 'rain-clouds';
  if (layer === 'uv') return 'uv-glow';
  if (layer === 'clouds') return 'clouds-veil';
  if (layer === 'wind') return superposed ? 'smooth' : 'wind-isotach';
  return 'smooth';
}

const EXTRA_OVERLAY_OPTIONS: Array<{
  id: ExtraOverlayKey;
  label: string;
  group: 'geomet' | 'grid' | 'nasa' | 'live';
}> = [
  { id: 'pressure', label: 'Pression MSL', group: 'geomet' },
  { id: 'cape', label: 'Orages CAPE', group: 'geomet' },
  { id: 'aqi', label: 'Qualité Air (HD)', group: 'grid' },
  { id: 'nasa_truecolor', label: 'Satellite NASA', group: 'nasa' },
  { id: 'nasa_sst', label: 'Temp. Océans', group: 'nasa' },
  { id: 'nasa_imerg', label: 'Pluie Satellite', group: 'nasa' },
  { id: 'radar', label: 'Radar Live', group: 'live' },
  { id: 'satellite', label: 'Satellite IR', group: 'live' },
];

// Multi-channel live store + LRU ImageBitmap memory buffer for zero-stutter wxgrid:// tile rendering & lookahead preloading
interface WxChannelSnapshot {
  layer: HeatmapLayerKey;
  globalGrid: RegionalForecastGridResponse | null;
  regionalGrid: RegionalForecastGridResponse | null;
  stops: ColorStop[];
  rangeKey: string;
  stepIdx: number;
  pattern: LayerVisualPattern;
  referenceTimeMs?: number;
  forecastHourOffset?: number;
}

const wxChannelStore = new Map<string, WxChannelSnapshot>();
const wxBitmapBuffer = new Map<string, ImageBitmap>();
const wxExtractedValuesCache = new WeakMap<
  RegionalForecastGridResponse,
  Map<string, Array<number | null>>
>();
const wxExtractedWindUvCache = new WeakMap<
  RegionalForecastGridResponse,
  Map<number, { u: Array<number | null>; v: Array<number | null> }>
>();
let wxMapMountEpoch = 0;
let wxTileSerialChain: Promise<void> = Promise.resolve();
let cachedIsSoftwareGl: boolean | null = null;
const preloadedWmsUrls = new Set<string>();
const MAX_PRELOADED_WMS_URLS = 450;

function isSoftwareWebGl(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = (dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '') || String(gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|Software|Basic Render Driver|Mesa/i.test(renderer);
    return cachedIsSoftwareGl;
  } catch {
    cachedIsSoftwareGl = false;
    return false;
  }
}

function getCachedGridLayerValues(
  grid: RegionalForecastGridResponse | null,
  layer: HeatmapLayerKey,
  stepIdx: number
): Array<number | null> | null {
  if (!grid) return null;
  let byKey = wxExtractedValuesCache.get(grid);
  if (!byKey) {
    byKey = new Map();
    wxExtractedValuesCache.set(grid, byKey);
  }
  const key = `${layer}:${stepIdx}`;
  const hit = byKey.get(key);
  if (hit) return hit;
  const computed = extractGridLayerValues(grid, layer, stepIdx);
  byKey.set(key, computed);
  return computed;
}

function getCachedGridWindUv(
  grid: RegionalForecastGridResponse | null,
  stepIdx: number
): { u: Array<number | null>; v: Array<number | null> } | null {
  if (!grid) return null;
  let byStep = wxExtractedWindUvCache.get(grid);
  if (!byStep) {
    byStep = new Map();
    wxExtractedWindUvCache.set(grid, byStep);
  }
  const hit = byStep.get(stepIdx);
  if (hit) return hit;
  const computed = extractGridWindUvValues(grid, stepIdx);
  byStep.set(stepIdx, computed);
  return computed;
}

function clearWxBitmapBuffer(clearChannels = false): void {
  if (clearChannels) {
    wxMapMountEpoch += 1;
    wxChannelStore.clear();
  }
  for (const bmp of wxBitmapBuffer.values()) {
    try {
      bmp.close();
    } catch {
      // ignore already-closed bitmaps
    }
  }
  wxBitmapBuffer.clear();
}

async function createEmptyWxBitmap(): Promise<ImageBitmap> {
  const empty = document.createElement('canvas');
  empty.width = 1;
  empty.height = 1;
  return createImageBitmap(empty);
}

async function getOrRenderWxTileBitmap(
  channel: string,
  z: number,
  x: number,
  y: number,
  stepOverride?: number,
  sizeOverride?: number,
  signal?: AbortSignal
): Promise<ImageBitmap> {
  if (signal?.aborted) {
    return createEmptyWxBitmap();
  }
  const snap = wxChannelStore.get(channel);
  if (!snap || (!snap.globalGrid && !snap.regionalGrid)) {
    return createEmptyWxBitmap();
  }

  const softGl = isSoftwareWebGl();
  // Keep tile resolution invariant to play/pause state so pausing NEVER triggers a visual reload or jump
  const budget = computeAdaptiveWxTileBudget(
    typeof window !== 'undefined' ? window.innerWidth : 1024,
    false
  );
  const targetStep = stepOverride ?? snap.stepIdx;
  const tileSize =
    sizeOverride ??
    (snap.layer === 'clouds'
      ? softGl
        ? 120
        : 208
      : softGl
        ? Math.min(96, budget.tileSize)
        : budget.tileSize);
  const regSig = snap.regionalGrid
    ? `${snap.regionalGrid.centerLat.toFixed(2)}_${snap.regionalGrid.centerLon.toFixed(2)}_${snap.regionalGrid.spanDeg.toFixed(2)}`
    : 'n';
  const sunSlot =
    snap.layer === 'clouds' && typeof snap.referenceTimeMs === 'number'
      ? Math.round(snap.referenceTimeMs / 900_000)
      : 0;
  const cacheKey = `${snap.layer}|${snap.pattern}|${snap.rangeKey}|s${targetStep}|sun${sunSlot}|px${tileSize}|${z}/${x}/${y}|g${snap.globalGrid?.points.length ?? 0}|r${regSig}`;

  const hit = wxBitmapBuffer.get(cacheKey);
  if (hit) {
    wxBitmapBuffer.delete(cacheKey);
    wxBitmapBuffer.set(cacheKey, hit);
    try {
      return await createImageBitmap(hit);
    } catch {
      wxBitmapBuffer.delete(cacheKey);
    }
  }

  const reqEpoch = wxMapMountEpoch;

  // Serialize CPU tile synthesis one tile per macrotask so concurrent bursts of 12-20 tiles
  // never starve user clicks, tab switches, or pointer gestures!
  let rendered: ImageBitmap | null = null;
  const task = wxTileSerialChain.then(async () => {
    if (signal?.aborted || reqEpoch !== wxMapMountEpoch) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 6));
    if (signal?.aborted || reqEpoch !== wxMapMountEpoch) return;

    const secondCheck = wxBitmapBuffer.get(cacheKey);
    if (secondCheck) {
      try {
        rendered = await createImageBitmap(secondCheck);
        return;
      } catch {
        wxBitmapBuffer.delete(cacheKey);
      }
    }

    const latestSnap = wxChannelStore.get(channel);
    if (!latestSnap || (!latestSnap.globalGrid && !latestSnap.regionalGrid)) return;

    const globalVals = getCachedGridLayerValues(latestSnap.globalGrid, latestSnap.layer, targetStep);
    const regionalVals = getCachedGridLayerValues(
      latestSnap.regionalGrid,
      latestSnap.layer,
      targetStep
    );

    let cloudDynamics: CloudTileDynamicsGrids | undefined;
    if (latestSnap.layer === 'clouds') {
      const gUv = getCachedGridWindUv(latestSnap.globalGrid, targetStep);
      const rUv = getCachedGridWindUv(latestSnap.regionalGrid, targetStep);
      cloudDynamics = {
        globalWindU: gUv?.u ?? null,
        globalWindV: gUv?.v ?? null,
        regionalWindU: rUv?.u ?? null,
        regionalWindV: rUv?.v ?? null,
        globalPrecip: getCachedGridLayerValues(latestSnap.globalGrid, 'precipitation', targetStep),
        regionalPrecip: getCachedGridLayerValues(latestSnap.regionalGrid, 'precipitation', targetStep),
        globalPress: getCachedGridLayerValues(latestSnap.globalGrid, 'pressure', targetStep),
        regionalPress: getCachedGridLayerValues(latestSnap.regionalGrid, 'pressure', targetStep),
      };
    }

    const canvas = renderWeatherTileCanvas(
      z,
      x,
      y,
      latestSnap.globalGrid,
      globalVals,
      latestSnap.regionalGrid,
      regionalVals,
      latestSnap.layer,
      tileSize,
      latestSnap.stops,
      latestSnap.pattern,
      latestSnap.referenceTimeMs,
      latestSnap.forecastHourOffset ?? 0,
      cloudDynamics
    );
    if (!canvas || signal?.aborted || reqEpoch !== wxMapMountEpoch) return;

    const bmp = await createImageBitmap(canvas);
    if (signal?.aborted || reqEpoch !== wxMapMountEpoch) {
      try {
        bmp.close();
      } catch {
        // ignore
      }
      return;
    }

    const maxEntries = softGl ? Math.min(48, budget.maxBufferEntries) : budget.maxBufferEntries;
    while (wxBitmapBuffer.size >= maxEntries) {
      const oldestKey = wxBitmapBuffer.keys().next().value;
      if (!oldestKey) break;
      const oldBmp = wxBitmapBuffer.get(oldestKey);
      try {
        oldBmp?.close();
      } catch {
        // ignore
      }
      wxBitmapBuffer.delete(oldestKey);
    }
    wxBitmapBuffer.set(cacheKey, bmp);
    rendered = await createImageBitmap(bmp);
  });

  wxTileSerialChain = task.catch(() => {});
  await task;

  return rendered ?? createEmptyWxBitmap();
}

let wxProtocolRegistered = false;
let cachedWorkerBlobUrl: string | null = null;

function getInlineMaplibreWorkerUrl(): string {
  if (cachedWorkerBlobUrl) return cachedWorkerBlobUrl;
  const blob = new Blob([maplibreWorkerCode], { type: 'text/javascript' });
  cachedWorkerBlobUrl = URL.createObjectURL(blob);
  return cachedWorkerBlobUrl;
}

function buildSameOriginTileUrl(provider: string, query = ''): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/api/weather/basemap-tile/${provider}/{z}/{x}/{y}${query}`;
}

function ensureWxGridProtocol(): void {
  if (wxProtocolRegistered || typeof window === 'undefined') return;
  wxProtocolRegistered = true;
  maplibregl.setWorkerUrl(getInlineMaplibreWorkerUrl());

  maplibregl.addProtocol('wxgrid', async (params, abortController) => {
    const [pathPart, queryPart] = params.url.replace(/^wxgrid:\/\/tile\//, '').split('?');
    const parts = pathPart.split('/');
    // Format: wxgrid://tile/{channel}/{z}/{x}/{y}?s={step}&k={rangeKey}
    if (parts.length >= 4) {
      const channel = parts[0];
      const z = Number(parts[1]);
      const x = Number(parts[2]);
      const y = Number(parts[3]);
      if (!Number.isNaN(z) && !Number.isNaN(x) && !Number.isNaN(y)) {
        const searchParams = new URLSearchParams(queryPart ?? '');
        const stepParam = searchParams.get('s');
        const stepIdx = stepParam !== null ? Number(stepParam) : undefined;
        const sizeParam = searchParams.get('px');
        const sizeOverride = sizeParam !== null ? Number(sizeParam) : undefined;
        const bitmap = await getOrRenderWxTileBitmap(
          channel,
          z,
          x,
          y,
          Number.isFinite(stepIdx) ? stepIdx : undefined,
          Number.isFinite(sizeOverride) ? sizeOverride : undefined,
          abortController?.signal
        );
        return { data: bitmap };
      }
    }

    return { data: await createEmptyWxBitmap() };
  });
}

const BASE_STYLES: Record<
  BaseMapStyle,
  { provider: string; attribution: string; label: string; maxzoom: number }
> = {
  earth: {
    provider: 'earth',
    attribution: '&copy; Esri World Imagery · Terrarium 3D DEM',
    label: 'Terre 3D',
    maxzoom: 17,
  },
  topo: {
    provider: 'topo',
    attribution: '&copy; Esri World Topo',
    label: 'Relief',
    maxzoom: 17,
  },
  plan: {
    provider: 'osm',
    attribution: '&copy; OpenStreetMap · CARTO',
    label: 'Plan',
    maxzoom: 18,
  },
  dark: {
    provider: 'osm',
    attribution: '&copy; OpenStreetMap · CARTO',
    label: 'Nuit',
    maxzoom: 18,
  },
};

const NASA_LAYER_CONFIG: Record<
  NasaLayerKey,
  {
    layerId: string;
    matrixSet: string;
    ext: 'jpg' | 'png';
    maxNativeZoom: number;
    description: string;
    legendTicks?: Array<{ label: string; color: string }>;
  }
> = {
  nasa_truecolor: {
    layerId: 'MODIS_Terra_CorrectedReflectance_TrueColor',
    matrixSet: 'GoogleMapsCompatible_Level9',
    ext: 'jpg',
    maxNativeZoom: 9,
    description: 'Imagerie satellite planétaire NASA GIBS (MODIS Terra).',
  },
  nasa_sst: {
    layerId: 'GHRSST_L4_MUR_Sea_Surface_Temperature',
    matrixSet: 'GoogleMapsCompatible_Level7',
    ext: 'png',
    maxNativeZoom: 7,
    description: 'Température de surface des océans (NASA GHRSST MUR L4).',
    legendTicks: [
      { label: '0°C', color: '#1d4ed8' },
      { label: '12°C', color: '#06b6d4' },
      { label: '22°C', color: '#22c55e' },
      { label: '28°C', color: '#f97316' },
      { label: '32°C+', color: '#b91c1c' },
    ],
  },
  nasa_imerg: {
    layerId: 'IMERG_Precipitation_Rate',
    matrixSet: 'GoogleMapsCompatible_Level6',
    ext: 'png',
    maxNativeZoom: 6,
    description: 'Précipitations satellitaires mondiales en direct (NOAA CMORPH2 / GPM).',
    legendTicks: [
      { label: 'Faible', color: '#38bdf8' },
      { label: 'Modéré', color: '#22c55e' },
      { label: 'Fort', color: '#eab308' },
      { label: 'Intense', color: '#dc2626' },
    ],
  },
};

const QUICK_TIME_JUMPS: Array<{ label: string; hours: number }> = [
  { label: 'Maint.', hours: 0 },
  { label: '+6 h', hours: 6 },
  { label: '+12 h', hours: 12 },
  { label: '+24 h', hours: 24 },
  { label: '+48 h', hours: 48 },
  { label: '+72 h', hours: 72 },
  { label: '+5 j', hours: 120 },
];

const QUICK_3D_VIEWS: Array<{ label: string; lat: number; lon: number; zoom: number; pitch: number; bearing: number }> = [
  { label: 'Alpes · Mont-Blanc 3D', lat: 45.8326, lon: 6.8652, zoom: 11.4, pitch: 64, bearing: 32 },
  { label: 'Grand Canyon 3D', lat: 36.1069, lon: -112.1129, zoom: 11.2, pitch: 62, bearing: -25 },
  { label: 'Himalaya · Everest 3D', lat: 27.9881, lon: 86.925, zoom: 10.8, pitch: 65, bearing: 15 },
];

function isNasaLayer(mode: ExtraOverlayKey | null): mode is NasaLayerKey {
  return mode === 'nasa_truecolor' || mode === 'nasa_sst' || mode === 'nasa_imerg';
}

function isGeometExtraLayer(mode: ExtraOverlayKey | null): mode is 'pressure' | 'cape' {
  return mode === 'pressure' || mode === 'cape';
}

function escapeHtml(str?: string | null): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatForecastStepLabel(
  iso: string | undefined,
  baseIso: string | undefined,
  liveReferenceMs?: number,
  subHourFrac = 0
): string {
  if (!iso) return '—';
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) return iso;
  const clampedFrac = Math.max(0, Math.min(0.99, Number.isFinite(subHourFrac) ? subHourFrac : 0));
  const subMs = Math.round(clampedFrac * 3_600_000);
  const offsetH =
    baseIso && Number.isFinite(Date.parse(baseIso))
      ? Math.max(0, Math.round((parsedMs - Date.parse(baseIso)) / 3600_000))
      : 0;
  const isLiveDirect = offsetH === 0 && clampedFrac < 0.01;
  const displayMs = isLiveDirect && typeof liveReferenceMs === 'number'
    ? liveReferenceMs
    : parsedMs + subMs;
  const dt = new Date(displayMs);
  const dayStr = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(dt);
  const localTime = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
  const utcH = String(dt.getUTCHours()).padStart(2, '0');
  const utcM = String(dt.getUTCMinutes()).padStart(2, '0');
  const subMin = Math.round(clampedFrac * 60);
  const offsetTag = isLiveDirect
    ? 'Direct'
    : subMin > 0
      ? `+${offsetH}h${String(subMin).padStart(2, '0')}`
      : `+${offsetH} h`;
  const capDay = dayStr.charAt(0).toUpperCase() + dayStr.slice(1);
  if (localTime === `${utcH}:${utcM}`) {
    return `${capDay} · ${utcH}:${utcM} UTC (${offsetTag})`;
  }
  return `${capDay} · ${localTime} (${utcH}:${utcM} UTC · ${offsetTag})`;
}

function formatLatLonHud(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'O';
  return `${Math.abs(lat).toFixed(3)}° ${ns}, ${Math.abs(lon).toFixed(3)}° ${ew}`;
}

function CoreOverlayIcon({ id, className }: { id: CoreOverlayKey; className?: string }) {
  if (id === 'temperature') return <Thermometer className={className} aria-hidden="true" />;
  if (id === 'clouds') return <Cloud className={className} aria-hidden="true" />;
  if (id === 'precipitation') return <CloudRain className={className} aria-hidden="true" />;
  if (id === 'wind') return <Wind className={className} aria-hidden="true" />;
  return <Sun className={className} aria-hidden="true" />;
}

/**
 * Draws crisp 2x HiDPI vector-like meteorological sprites directly onto offscreen canvases
 * and registers them with MapLibre GL JS (zero external glyph/sprite server dependencies).
 */
function registerWeatherSprites(map: maplibregl.Map): void {
  const registerCanvas = (id: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) => {
    if (map.hasImage(id)) return;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    draw(ctx);
    const imgData = ctx.getImageData(0, 0, w, h);
    map.addImage(id, imgData, { pixelRatio: 2 });
  };

  // Crisp HiDPI sprites for UV sun, CAPE lightning, and synoptic H/L pressure centers
  // (No raindrop icons — precipitation renders purely as clean atmospheric fronts & gradients)

  // 2. Radiant UV sun badge
  registerCanvas('wx-uv-sun', 40, 40, (ctx) => {
    const cx = 20;
    const cy = 20;
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 19);
    glow.addColorStop(0, 'rgba(254, 240, 138, 0.96)');
    glow.addColorStop(0.5, 'rgba(249, 115, 22, 0.58)');
    glow.addColorStop(1, 'rgba(192, 38, 211, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.fill();

    // 8 crisp solar rays
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 9.5, cy + Math.sin(a) * 9.5);
      ctx.lineTo(cx + Math.cos(a) * 14.2, cy + Math.sin(a) * 14.2);
      ctx.stroke();
    }

    // Crisp sun disc with subtle dark outline
    ctx.beginPath();
    ctx.arc(cx, cy, 6.8, 0, Math.PI * 2);
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.72)';
    ctx.stroke();
  });

  // 3. Electric lightning bolt for CAPE thunderstorms
  registerCanvas('wx-lightning', 32, 38, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.65)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(19, 3);
    ctx.lineTo(7, 20);
    ctx.lineTo(15, 20);
    ctx.lineTo(12, 35);
    ctx.lineTo(25, 16);
    ctx.lineTo(17, 16);
    ctx.closePath();
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#7c2d12';
    ctx.stroke();
    ctx.restore();
  });

  // 4. Crisp +30 min Precipitation Motion Vector directional chevron (points North at 0° rotation)
  registerCanvas('precip-arrow-30m', 32, 32, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.78)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(16, 4);
    ctx.lineTo(27, 25);
    ctx.lineTo(16, 19.5);
    ctx.lineTo(5, 25);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#020617';
    ctx.stroke();
    ctx.restore();
  });

  // 4 & 5. Synoptic High ('H' Anticyclone) & Low ('L' Dépression) badges
  const drawPressureBadge = (id: string, letter: 'H' | 'L', fill: string) => {
    registerCanvas(id, 46, 46, (ctx) => {
      ctx.save();
      ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.arc(23, 23, 17, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 20px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, 23, 24);
    });
  };
  drawPressureBadge('wx-pressure-h', 'H', '#1d4ed8');
  drawPressureBadge('wx-pressure-l', 'L', '#dc2626');

  // 6. Space Globe Sprites: Near-Earth Asteroid, Live ISS, Fireball Bolide, Meteor Radiant, Aurora, Solar, SAA
  registerCanvas('wx-space-asteroid', 44, 44, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.75)';
    ctx.shadowBlur = 5;
    // Orbital trajectory ellipse ring
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(22, 22, 18, 8, -0.45, 0, Math.PI * 2);
    ctx.stroke();
    // Faceted rocky asteroid body
    ctx.beginPath();
    ctx.moveTo(22, 10);
    ctx.lineTo(31, 14);
    ctx.lineTo(33, 24);
    ctx.lineTo(26, 32);
    ctx.lineTo(15, 31);
    ctx.lineTo(11, 21);
    ctx.lineTo(15, 13);
    ctx.closePath();
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fef3c7';
    ctx.stroke();
    // Crater detail
    ctx.beginPath();
    ctx.arc(20, 20, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.restore();
  });

  registerCanvas('wx-space-iss', 48, 48, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.85)';
    ctx.shadowBlur = 6;
    // Central truss
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(7, 24);
    ctx.lineTo(41, 24);
    ctx.stroke();
    // Solar array wings (left & right pairs)
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    for (const x of [9, 15, 29, 35]) {
      ctx.fillRect(x, 12, 4.5, 24);
      ctx.strokeRect(x, 12, 4.5, 24);
    }
    // Habitation module core
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(21.5, 18, 5, 12);
    ctx.restore();
  });

  registerCanvas('wx-space-fireball', 40, 40, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(249, 115, 22, 0.85)';
    ctx.shadowBlur = 6;
    const tail = ctx.createLinearGradient(7, 7, 28, 28);
    tail.addColorStop(0, 'rgba(249, 115, 22, 0)');
    tail.addColorStop(0.6, 'rgba(249, 115, 22, 0.85)');
    tail.addColorStop(1, '#fef08a');
    ctx.strokeStyle = tail;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, 8);
    ctx.lineTo(27, 27);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(28, 28, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#ea580c';
    ctx.stroke();
    ctx.restore();
  });

  registerCanvas('wx-space-meteor', 38, 38, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(167, 139, 250, 0.8)';
    ctx.shadowBlur = 5;
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, 29);
    ctx.lineTo(27, 11);
    ctx.stroke();
    // 4-point star sparkle head
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(27, 11, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8b5cf6';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  });

  registerCanvas('wx-space-aurora', 40, 40, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(16, 185, 129, 0.8)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(20, 20, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#ecfdf5';
    ctx.stroke();
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(13, 22);
    ctx.quadraticCurveTo(17, 14, 20, 20);
    ctx.quadraticCurveTo(23, 26, 27, 17);
    ctx.stroke();
    ctx.restore();
  });

  registerCanvas('wx-space-saa', 40, 40, (ctx) => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(20, 20, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(168, 85, 247, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#f3e8ff';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(20, 20, 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  });
}

function buildInitialStyle(softGl: boolean): maplibregl.StyleSpecification {
  const emptyTile = 'wxgrid://tile/empty/{z}/{x}/{y}?s=0';
  const fadeMs = softGl ? 0 : 180;

  const isolatedDem = buildIsolatedDemSources(buildSameOriginTileUrl);

  const sources: maplibregl.StyleSpecification['sources'] = {
    // Hillshade uses its own strictly isolated DEM source; 3D terrain DEM is added lazily ONLY in Mercator mode
    [HILLSHADE_DEM_SOURCE_ID]: isolatedDem.hillshadeSource,
    'base-source': {
      type: 'raster',
      tiles: [buildSameOriginTileUrl(BASE_STYLES.earth.provider)],
      tileSize: 256,
      maxzoom: BASE_STYLES.earth.maxzoom,
      attribution: BASE_STYLES.earth.attribution,
    },
  };

  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'base-layer',
      type: 'raster',
      source: 'base-source',
      paint: {
        'raster-opacity': 1,
        'raster-contrast': 0.18,
        'raster-saturation': 0.22,
        'raster-brightness-min': 0.02,
        'raster-fade-duration': fadeMs,
        'raster-resampling': 'linear',
      },
    },
    {
      id: 'earth-hillshade-layer',
      type: 'hillshade',
      source: HILLSHADE_DEM_SOURCE_ID,
      minzoom: softGl ? 5.5 : 2.2,
      paint: {
        'hillshade-exaggeration': 0.52,
        'hillshade-shadow-color': 'rgba(2, 6, 23, 0.58)',
        'hillshade-highlight-color': 'rgba(255, 250, 224, 0.34)',
        'hillshade-accent-color': 'rgba(15, 23, 42, 0.38)',
        'hillshade-illumination-direction': 315,
      },
    },
  ];

  // Dedicated double-buffered raster slots for all core layers
  // Zero per-tile fade & zero opacity transition allow atomic cinema-frame swaps with ZERO dip or flash!
  for (const key of CORE_OVERLAY_ORDER) {
    for (const buf of [0, 1] as const) {
      const srcId = `overlay-${key}-source-${buf}`;
      const lyrId = `overlay-${key}-layer-${buf}`;
      sources[srcId] = {
        type: 'raster',
        tiles: [emptyTile],
        tileSize: 512,
        maxzoom: 12,
      };
      layers.push({
        id: lyrId,
        type: 'raster',
        source: srcId,
        layout: { visibility: 'none' },
        paint: {
          'raster-opacity': 0,
          'raster-opacity-transition': { duration: 0, delay: 0 },
          'raster-fade-duration': 0,
          'raster-resampling': 'linear',
        },
      });
    }
  }

  // Dedicated live satellite precipitation layer (NOAA CMORPH2, native maxzoom 7 -> smooth MapLibre overzoom)
  sources['sat-precip-source'] = {
    type: 'raster',
    tiles: [emptyTile],
    tileSize: 256,
    maxzoom: 7,
  };
  layers.push({
    id: 'sat-precip-layer',
    type: 'raster',
    source: 'sat-precip-source',
    layout: { visibility: 'none' },
    paint: {
      'raster-opacity': 0,
      'raster-opacity-transition': { duration: 0, delay: 0 },
      'raster-fade-duration': 0,
      'raster-resampling': 'linear',
    },
  });

  // Extra single-overlay double buffer (Pressure / Clouds / CAPE / AQI / NASA / RainViewer)
  for (const buf of [0, 1] as const) {
    sources[`extra-source-${buf}`] = {
      type: 'raster',
      tiles: [emptyTile],
      tileSize: 512,
      maxzoom: 12,
    };
    layers.push({
      id: `extra-layer-${buf}`,
      type: 'raster',
      source: `extra-source-${buf}`,
      layout: { visibility: 'none' },
      paint: {
        'raster-opacity': 0,
        'raster-opacity-transition': { duration: 0, delay: 0 },
        'raster-fade-duration': 0,
        'raster-resampling': 'linear',
      },
    });
  }

  // Dedicated live satellite extra layer (NOAA CMORPH2 Pluie Satellite & SSEC Global IR Satellite, maxzoom 7)
  sources['sat-extra-source'] = {
    type: 'raster',
    tiles: [emptyTile],
    tileSize: 256,
    maxzoom: 7,
  };
  layers.push({
    id: 'sat-extra-layer',
    type: 'raster',
    source: 'sat-extra-source',
    layout: { visibility: 'none' },
    paint: {
      'raster-opacity': 0,
      'raster-opacity-transition': { duration: 0, delay: 0 },
      'raster-fade-duration': 0,
      'raster-resampling': 'linear',
    },
  });

  // Native WebGL curved aerodynamic wind streamlines + solar terminator + live auroral ovals
  sources['wind-arrows-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['uv-sun-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['extra-symbols-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['solar-terminator-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['aurora-ovals-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['orbital-space-zones-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['orbital-space-tracks-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['orbital-space-points-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['orbital-kinetic-trails-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['orbital-kinetic-tracers-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['precip-vectors-lines-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['precip-vectors-heads-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['ocean-currents-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['ocean-currents-vectors-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['ocean-currents-vector-points-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['tide-stations-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['rogue-waves-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['rogue-waves-fronts-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['rogue-waves-crests-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['hazard-shockwaves-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  layers.push(
    {
      id: 'earth-twilight-layer',
      type: 'fill',
      source: 'solar-terminator-source',
      filter: ['==', ['get', 'kind'], 'twilight-penumbra'],
      paint: {
        'fill-color': '#1e3a8a',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0.2, 0.15, 4.5, 0.09, 7, 0],
        'fill-antialias': true,
      },
    },
    {
      id: 'earth-night-shadow-layer',
      type: 'fill',
      source: 'solar-terminator-source',
      filter: ['==', ['get', 'kind'], 'night-core'],
      paint: {
        'fill-color': '#020617',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0.2, 0.44, 4.5, 0.26, 7, 0],
        'fill-antialias': true,
      },
    },
    {
      id: 'orbital-space-zones-layer',
      type: 'fill',
      source: 'orbital-space-zones-source',
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['get', 'opacity'],
        'fill-antialias': true,
      },
    },
    {
      id: 'aurora-oval-outer-layer',
      type: 'fill',
      source: 'aurora-ovals-source',
      filter: ['==', ['get', 'band'], 'outer'],
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['get', 'opacity'],
        'fill-opacity-transition': { duration: 0, delay: 0 },
        'fill-antialias': true,
      },
    },
    {
      id: 'aurora-oval-curtain-layer',
      type: 'fill',
      source: 'aurora-ovals-source',
      filter: ['==', ['get', 'band'], 'curtain'],
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['get', 'opacity'],
        'fill-opacity-transition': { duration: 0, delay: 0 },
        'fill-antialias': true,
      },
    },
    {
      id: 'aurora-oval-core-layer',
      type: 'fill',
      source: 'aurora-ovals-source',
      filter: ['==', ['get', 'band'], 'core'],
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['get', 'opacity'],
        'fill-opacity-transition': { duration: 0, delay: 0 },
        'fill-antialias': true,
      },
    },
    {
      id: 'wind-arrows-casing',
      type: 'line',
      source: 'wind-arrows-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': 'rgba(2, 6, 23, 0.42)',
        'line-width': ['interpolate', ['linear'], ['get', 'speed'], 10, 1.5, 45, 2.2, 85, 3.0],
        'line-opacity': 0.52,
        'line-opacity-transition': { duration: 260, delay: 0 },
      },
    },
    {
      id: 'wind-arrows-layer',
      type: 'line',
      source: 'wind-arrows-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['get', 'speed'], 10, 0.9, 45, 1.4, 85, 2.0],
        'line-opacity': 0.58,
        'line-opacity-transition': { duration: 260, delay: 0 },
      },
    },
    {
      id: 'wind-arrows-flow',
      type: 'line',
      source: 'wind-arrows-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['get', 'speed'], 10, 1.0, 45, 1.5, 85, 2.1],
        'line-opacity': 0.78,
        'line-dasharray': [0, 3, 2.2, 3],
      },
    },
    {
      id: 'precip-vectors-glow-layer',
      type: 'line',
      source: 'precip-vectors-lines-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1.5, 5.5, 6, 7.5, 10, 9.5],
        'line-opacity': 0.28,
        'line-blur': 3,
      },
    },
    {
      id: 'precip-vectors-line-layer',
      type: 'line',
      source: 'precip-vectors-lines-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1.5, 2.0, 6, 2.8, 10, 3.6],
        'line-opacity': 0.92,
      },
    },
    {
      id: 'precip-vectors-flow-layer',
      type: 'line',
      source: 'precip-vectors-lines-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1.5, 1.4, 6, 1.9, 10, 2.4],
        'line-opacity': 0.85,
        'line-dasharray': [0, 2.5, 1.8, 2.5],
      },
    },
    {
      id: 'precip-vectors-target30-layer',
      type: 'circle',
      source: 'precip-vectors-heads-source',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 5.5, 6, 7.5, 10, 9.5],
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.22,
        'circle-stroke-width': 1.4,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-opacity': 0.88,
      },
    },
    {
      id: 'precip-vectors-head-layer',
      type: 'symbol',
      source: 'precip-vectors-heads-source',
      layout: {
        'icon-image': 'precip-arrow-30m',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 1.5, 0.56, 6, 0.72, 10, 0.88],
        'icon-rotate': ['get', 'bearingDeg'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': 0.96,
      },
    },
    {
      id: 'uv-sun-layer',
      type: 'symbol',
      source: 'uv-sun-source',
      layout: {
        'icon-image': 'wx-uv-sun',
        'icon-size': ['get', 'scale'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': 0.9,
        'icon-opacity-transition': { duration: 260, delay: 0 },
      },
    },
    {
      id: 'extra-symbols-layer',
      type: 'symbol',
      source: 'extra-symbols-source',
      layout: {
        'icon-image': [
          'match',
          ['get', 'kind'],
          'pressure-h',
          'wx-pressure-h',
          'pressure-l',
          'wx-pressure-l',
          'lightning',
          'wx-lightning',
          'wx-uv-sun',
        ],
        'icon-size': ['get', 'scale'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': 0.96,
      },
    }
  );

  // Hybrid roads & labels on top of weather layers so geography stays razor-sharp
  sources['ref-roads-source'] = {
    type: 'raster',
    tiles: [buildSameOriginTileUrl('roads')],
    tileSize: 256,
    maxzoom: 17,
  };
  sources['ref-labels-source'] = {
    type: 'raster',
    tiles: [buildSameOriginTileUrl('labels')],
    tileSize: 256,
    maxzoom: 17,
  };
  sources['events-tracks-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };
  sources['events-points-source'] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  };

  layers.push(
    {
      id: 'ref-roads-layer',
      type: 'raster',
      source: 'ref-roads-source',
      minzoom: 7.5,
      paint: {
        'raster-opacity': 0.72,
        'raster-fade-duration': fadeMs,
      },
    },
    {
      id: 'ref-labels-layer',
      type: 'raster',
      source: 'ref-labels-source',
      minzoom: 3.6,
      paint: {
        'raster-opacity': ['interpolate', ['linear'], ['zoom'], 3.6, 0, 4.4, 0.65, 6, 0.92],
        'raster-fade-duration': fadeMs,
      },
    },
    {
      id: 'ocean-currents-glow-layer',
      type: 'line',
      source: 'ocean-currents-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 5, 8.5, 9, 11],
        'line-opacity': 0.24,
        'line-blur': 3.5,
      },
    },
    {
      id: 'ocean-currents-line-layer',
      type: 'line',
      source: 'ocean-currents-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.9, 5, 3.0, 9, 4.0],
        'line-opacity': 0.82,
      },
    },
    {
      id: 'ocean-currents-flow-layer',
      type: 'line',
      source: 'ocean-currents-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.2, 5, 1.9, 9, 2.5],
        'line-opacity': 0.78,
        'line-dasharray': [0, 3, 2.2, 3],
      },
    },
    {
      id: 'ocean-currents-vectors-glow-layer',
      type: 'line',
      source: 'ocean-currents-vectors-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['+', ['get', 'width'], 3.2],
        'line-opacity': 0.28,
        'line-blur': 2.6,
      },
    },
    {
      id: 'ocean-currents-vectors-layer',
      type: 'line',
      source: 'ocean-currents-vectors-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': 0.94,
      },
    },
    {
      id: 'ocean-currents-vector-labels-layer',
      type: 'symbol',
      source: 'ocean-currents-vector-points-source',
      minzoom: 3.1,
      layout: {
        'text-field': ['get', 'badge'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3.1, 9.5, 6, 11],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-offset': [0, 1.1],
        'text-allow-overlap': false,
        'text-optional': true,
      },
      paint: {
        'text-color': ['get', 'color'],
        'text-halo-color': 'rgba(4, 10, 24, 0.92)',
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'tide-stations-halo-layer',
      type: 'circle',
      source: 'tide-stations-source',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 5, 8.5, 9, 11],
        'circle-color': [
          'match',
          ['get', 'trend'],
          'rising',
          '#34d399',
          'falling',
          '#38bdf8',
          '#94a3b8',
        ],
        'circle-opacity': 0.24,
      },
    },
    {
      id: 'tide-stations-core-layer',
      type: 'circle',
      source: 'tide-stations-source',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.2, 5, 4.8, 9, 6.2],
        'circle-color': [
          'match',
          ['get', 'trend'],
          'rising',
          '#10b981',
          'falling',
          '#0ea5e9',
          '#64748b',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.3,
        'circle-opacity': 0.94,
      },
    },
    {
      id: 'rogue-waves-fronts-glow-layer',
      type: 'line',
      source: 'rogue-waves-fronts-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['+', ['get', 'width'], 4.2],
        'line-opacity': ['*', ['get', 'opacity'], 0.34],
        'line-opacity-transition': { duration: 0, delay: 0 },
        'line-blur': 3.2,
      },
    },
    {
      id: 'rogue-waves-fronts-layer',
      type: 'line',
      source: 'rogue-waves-fronts-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': ['get', 'opacity'],
        'line-opacity-transition': { duration: 0, delay: 0 },
      },
    },
    {
      id: 'rogue-waves-crests-layer',
      type: 'circle',
      source: 'rogue-waves-crests-source',
      paint: {
        'circle-radius': ['get', 'radius'],
        'circle-radius-transition': { duration: 0, delay: 0 },
        'circle-color': '#fef08a',
        'circle-opacity': ['*', ['get', 'opacity'], 0.55],
        'circle-opacity-transition': { duration: 0, delay: 0 },
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.8,
        'circle-stroke-opacity': ['get', 'opacity'],
        'circle-stroke-opacity-transition': { duration: 0, delay: 0 },
        'circle-blur': 0.25,
      },
    },
    {
      id: 'rogue-waves-pulse-layer',
      type: 'circle',
      source: 'rogue-waves-source',
      paint: {
        'circle-radius': 11,
        'circle-radius-transition': { duration: 0, delay: 0 },
        'circle-color': ['get', 'color'],
        'circle-opacity': 0,
        'circle-opacity-transition': { duration: 0, delay: 0 },
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.3,
        'circle-stroke-opacity': 0,
      },
    },
    {
      id: 'rogue-waves-core-layer',
      type: 'circle',
      source: 'rogue-waves-source',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4.4, 5, 6.4, 9, 8.2],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.6,
        'circle-opacity': 0.96,
      },
    },
    {
      id: 'hazard-shockwaves-layer',
      type: 'line',
      source: 'hazard-shockwaves-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': ['get', 'opacity'],
        'line-opacity-transition': { duration: 0, delay: 0 },
      },
    },
    {
      id: 'events-tracks-layer',
      type: 'line',
      source: 'events-tracks-source',
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 2.5,
        'line-opacity': 0.9,
        'line-dasharray': [2, 2],
      },
    },
    {
      id: 'events-points-layer',
      type: 'circle',
      source: 'events-points-source',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 0.2, 2.2, 1.4, 3.2, 2.6, ['get', 'radius']],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 0.2, 0.65, 2.2, 1.5],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 0.2, 0.36, 1.4, 0.62, 2.4, 0.92],
      },
    },
    {
      id: 'orbital-space-tracks-solid-layer',
      type: 'line',
      source: 'orbital-space-tracks-source',
      filter: ['==', ['get', 'dashed'], false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': 0.9,
      },
    },
    {
      id: 'orbital-space-tracks-dashed-layer',
      type: 'line',
      source: 'orbital-space-tracks-source',
      filter: ['==', ['get', 'dashed'], true],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': 0.78,
        'line-dasharray': [2.5, 2.5],
      },
    },
    {
      id: 'orbital-kinetic-trails-layer',
      type: 'line',
      source: 'orbital-kinetic-trails-source',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': ['get', 'opacity'],
        'line-opacity-transition': { duration: 0, delay: 0 },
      },
    },
    {
      id: 'orbital-kinetic-tracers-glow-layer',
      type: 'circle',
      source: 'orbital-kinetic-tracers-source',
      paint: {
        'circle-radius': ['*', ['get', 'radius'], 2.4],
        'circle-radius-transition': { duration: 0, delay: 0 },
        'circle-color': ['get', 'color'],
        'circle-opacity': ['*', ['get', 'opacity'], 0.38],
        'circle-opacity-transition': { duration: 0, delay: 0 },
        'circle-blur': 0.85,
      },
    },
    {
      id: 'orbital-kinetic-tracers-core-layer',
      type: 'circle',
      source: 'orbital-kinetic-tracers-source',
      paint: {
        'circle-radius': ['get', 'radius'],
        'circle-radius-transition': { duration: 0, delay: 0 },
        'circle-color': '#ffffff',
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.5,
        'circle-opacity': ['get', 'opacity'],
        'circle-opacity-transition': { duration: 0, delay: 0 },
      },
    },
    {
      id: 'orbital-space-halo-layer',
      type: 'circle',
      source: 'orbital-space-points-source',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 0.2, 14, 4, 17, 9, 20],
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.26,
        'circle-blur': 0.75,
      },
    },
    {
      id: 'orbital-space-points-layer',
      type: 'symbol',
      source: 'orbital-space-points-source',
      layout: {
        'icon-image': [
          'match',
          ['get', 'kind'],
          'asteroid',
          'wx-space-asteroid',
          'iss',
          'wx-space-iss',
          'fireball',
          'wx-space-fireball',
          'meteor',
          'wx-space-meteor',
          'aurora',
          'wx-space-aurora',
          'saa',
          'wx-space-saa',
          'wx-uv-sun',
        ],
        'icon-size': ['get', 'scale'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': 0.98,
      },
    }
  );

  return {
    version: 8,
    projection: { type: 'globe' },
    sky: {
      'sky-color': '#01030a',
      'sky-horizon-blend': 0.30,
      'horizon-color': '#3b9eff',
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0.2, 0.96, 2.8, 0.84, 5.8, 0.46, 9.5, 0.16],
    },
    sources,
    layers,
  };
}

interface BufferSlotState {
  activeBuf: 0 | 1;
  swapToken: number;
  lastUrl: string;
}

export function InteractiveMapView({
  location,
  unit,
  globalAnalysis,
  spaceWeather,
  bundleCloudCoverPct = null,
  bundleUvIndex = null,
  focusTarget,
  onClearFocusTarget,
  onSelectLocation,
  onAddLocation,
  onOpenSpaceTab,
  onAskAi,
}: InteractiveMapViewProps) {
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stationMarkersRef = useRef<maplibregl.Marker[]>([]);
  const activePopupRef = useRef<maplibregl.Popup | null>(null);
  const spaceHoverPopupRef = useRef<maplibregl.Popup | null>(null);
  const userPinMarkerRef = useRef<maplibregl.Marker | null>(null);
  const clickedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const focusMarkerRef = useRef<maplibregl.Marker | null>(null);
  const lastRegionalMetaRef = useRef<{ lat: number; lon: number; span: number } | null>(null);
  const zoomDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eventsByIdRef = useRef<Map<string, GlobalWeatherEvent>>(new Map());
  const autoSpinRafRef = useRef<number | null>(null);
  const lastHudMoveTsRef = useRef<number>(0);
  const scrubDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSwapsRef = useRef<Set<string>>(new Set());

  const slotBuffersRef = useRef<Record<string, BufferSlotState>>({
    temperature: { activeBuf: 0, swapToken: 0, lastUrl: '' },
    clouds: { activeBuf: 0, swapToken: 0, lastUrl: '' },
    wind: { activeBuf: 0, swapToken: 0, lastUrl: '' },
    uv: { activeBuf: 0, swapToken: 0, lastUrl: '' },
    precipitation: { activeBuf: 0, swapToken: 0, lastUrl: '' },
    extra: { activeBuf: 0, swapToken: 0, lastUrl: '' },
  });

  const [isGlobe, setIsGlobe] = useState<boolean>(true);
  const [terrain3D, setTerrain3D] = useState<boolean>(true);
  const [tilted3D, setTilted3D] = useState<boolean>(false);
  const [autoSpin, setAutoSpin] = useState<boolean>(() => !focusTarget && !location);
  const [liveSpaceAnim, setLiveSpaceAnim] = useState<boolean>(true);
  const [guidedTourStepIdx, setGuidedTourStepIdx] = useState<number | null>(null);
  const [guidedTourAutoPlay, setGuidedTourAutoPlay] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [baseStyle, setBaseStyle] = useState<BaseMapStyle>('earth');

  // Permanently locked to Fixed global scale worldwide (colors NEVER shift when panning or zooming!)
  const colorScaleMode: ColorScaleMode = 'fixed';
  // Sync Temporelle Automatique: locks EVERY superposed layer onto the exact master slider timestamp
  const [autoTimeSync, setAutoTimeSync] = useState<boolean>(true);

  // Start clean with NO active overlay filters on the map; user toggles only what they want!
  const [activeCoreOverlays, setActiveCoreOverlays] = useState<Record<CoreOverlayKey, boolean>>({
    temperature: false,
    clouds: false,
    precipitation: false,
    wind: false,
    uv: false,
  });
  const [overlayOpacities, setOverlayOpacities] = useState<Record<CoreOverlayKey, number>>({
    temperature: 0.48,
    clouds: 0.9,
    precipitation: 0.84,
    wind: 0.56,
    uv: 0.64,
  });
  const [extraOverlay, setExtraOverlay] = useState<ExtraOverlayKey | null>(null);
  const [extraOpacity, setExtraOpacity] = useState<number>(0.65);
  const [layerPanelOpen, setLayerPanelOpen] = useState<boolean>(false);
  const [zoneAnalysisOpen, setZoneAnalysisOpen] = useState<boolean>(false);

  const [showStations, setShowStations] = useState<boolean>(false);
  const [showPrecipVectors, setShowPrecipVectors] = useState<boolean>(true);
  const [precipVectorCount, setPrecipVectorCount] = useState<number>(0);
  const [showOceanLayer, setShowOceanLayer] = useState<boolean>(false);
  const [showOceanCurrents, setShowOceanCurrents] = useState<boolean>(true);
  const [showTideStations, setShowTideStations] = useState<boolean>(true);
  const [showRogueWaves, setShowRogueWaves] = useState<boolean>(true);
  const [oceanLive, setOceanLive] = useState<OceanLiveResponse | null>(null);
  const [oceanCurrents3dShaderReady, setOceanCurrents3dShaderReady] = useState<boolean>(false);
  const [showEvents, setShowEvents] = useState<boolean>(false);
  const [eventCategories, setEventCategories] = useState<EventCategoryFilters>(() =>
    createEventCategoryFilters(true)
  );
  const [showDayNight, setShowDayNight] = useState<boolean>(true);
  const [showSpaceOnGlobe, setShowSpaceOnGlobe] = useState<boolean>(false);
  const [spaceCategories, setSpaceCategories] = useState<SpaceCategoryFilters>(() => ({
    ...DEFAULT_SPACE_CATEGORY_FILTERS,
  }));
  const [disabledSpaceEventIds, setDisabledSpaceEventIds] = useState<Set<string>>(() => new Set());
  const [showAtmosphericDepth, setShowAtmosphericDepth] = useState<boolean>(false);
  const [atmosphericDepthOpacity, setAtmosphericDepthOpacity] = useState<number>(0.68);
  const [volumetricCloudShaderReady, setVolumetricCloudShaderReady] = useState<boolean>(false);
  const [volumetricDepthShaderReady, setVolumetricDepthShaderReady] = useState<boolean>(false);
  const [earthLightingShaderReady, setEarthLightingShaderReady] = useState<boolean>(false);
  const [wind3dShaderReady, setWind3dShaderReady] = useState<boolean>(false);
  const [space3dShaderReady, setSpace3dShaderReady] = useState<boolean>(false);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());
  const earthLightingStateRef = useRef<EarthLightingSharedState>({
    enabled: true,
    sunVec: computeSubsolarUnitSphereVec(Date.now()),
    zoom: 1.88,
    isSoftwareGl: false,
  });
  const [satelliteTimes, setSatelliteTimes] = useState<SatelliteTimesResponse | null>(null);
  const [satelliteAtlas, setSatelliteAtlas] = useState<PackedSatelliteCloudAtlas | null>(null);
  const satSourceUrlRef = useRef<{ precip: string | null; extra: string | null }>({
    precip: null,
    extra: null,
  });
  const volumetricStateRef = useRef<VolumetricSharedState>({
    sunVec: computeSubsolarUnitSphereVec(Date.now()),
    zoom: 1.88,
    timeSec: 0,
    forecastHourOffset: 0,
    cloudOpacity: 0.92,
    cloudEnabled: false,
    hasRealCloudTiles: false,
    depthOpacity: 0.68,
    depthEnabled: false,
    liveAnimations: true,
    isSoftwareGl: false,
    textureData: null,
    textureVersion: 0,
    satAtlas: null,
    satAtlasVersion: 0,
  });
  const wind3dStateRef = useRef<Wind3dSharedState>({
    enabled: false,
    timeSec: 0,
    zoom: 1.88,
    opacity: 0.9,
    geometry: null,
    geometryVersion: 0,
  });
  const oceanCurrents3dStateRef = useRef<OceanCurrents3dSharedState>({
    enabled: false,
    timeSec: 0,
    zoom: 1.88,
    opacity: 0.88,
    geometry: null,
    geometryVersion: 0,
  });
  const oceanLiveSignatureRef = useRef<string | null>(null);
  const oceanVectorLerpRef = useRef<{
    from: ReturnType<typeof buildOceanCurrentVectorsGeoJson>['arrows'] | null;
    to: ReturnType<typeof buildOceanCurrentVectorsGeoJson>['arrows'] | null;
    startedAtMs: number;
    durationMs: number;
    active: boolean;
  }>({
    from: null,
    to: null,
    startedAtMs: 0,
    durationMs: 360,
    active: false,
  });
  const [space3dAnchors, setSpace3dAnchors] = useState<Space3dAnchor[]>([]);
  const [hoveredBolideId, setHoveredBolideId] = useState<string | null>(null);
  const spaceAnchorElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const projectedSpaceAnchorsRef = useRef<ProjectedSpaceAnchor[]>([]);
  const viewportSizeRef = useRef<{ w: number; h: number }>({ w: 1280, h: 760 });

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      viewportSizeRef.current = {
        w: el.clientWidth || 1280,
        h: el.clientHeight || 760,
      };
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleProjectSpace3dAnchors = useCallback((projected: ProjectedSpaceAnchor[]) => {
    projectedSpaceAnchorsRef.current = projected;
    const els = spaceAnchorElsRef.current;
    if (els.size === 0) return;

    const sorted = [...projected].sort((a, b) => b.anchor.priority - a.anchor.priority);
    const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    const visibleIds = new Set<string>();

    const { w, h } = viewportSizeRef.current;
    const maxVisiblePins = w < 640 ? 3 : 8;

    for (const item of sorted) {
      if (placed.length >= maxVisiblePins) break;
      const el = els.get(item.anchor.id);
      if (!el) continue;
      // Stay cleanly inside interactive viewport margins away from edges & bottom toolbar
      const leftMargin = 16;
      const bottomMargin = w < 640 ? 118 : 108;
      if (item.x < leftMargin || item.x > w - 42 || item.y < 42 || item.y > h - bottomMargin) continue;

      const boxW = item.anchor.kind === 'asteroid' ? 196 : 162;
      const boxH = 42;
      const flipLeft = item.x + boxW + 24 > w;
      const x0 = flipLeft ? item.x - boxW - 12 : item.x + 10;
      const y0 = item.y - boxH * 0.5;
      const x1 = x0 + boxW;
      const y1 = y0 + boxH;
      if (x0 < 12) continue;

      let collides = false;
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i];
        if (x0 < p.x1 && x1 > p.x0 && y0 < p.y1 && y1 > p.y0) {
          collides = true;
          break;
        }
      }
      if (collides) continue;

      placed.push({ x0, y0, x1, y1 });
      visibleIds.add(item.anchor.id);
      el.style.transform = flipLeft
        ? `translate3d(${Math.round(item.x - 10)}px, ${Math.round(item.y)}px, 0) translateX(-100%)`
        : `translate3d(${Math.round(item.x + 10)}px, ${Math.round(item.y)}px, 0)`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    }

    els.forEach((el, id) => {
      if (!visibleIds.has(id)) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
    });
  }, []);

  // Project 3D anchor tags immediately once React commits their DOM nodes (zero first-frame delay!)
  useEffect(() => {
    if (space3dAnchors.length > 0) {
      mapRef.current?.triggerRepaint();
    }
  }, [space3dAnchors]);

  const space3dStateRef = useRef<Space3dSharedState>({
    enabled: true,
    zoom: 1.88,
    timeSec: 0,
    opacity: 0.94,
    geometry: {
      vertices: new Float32Array(0),
      vertexCount: 0,
      segmentCount: 0,
      solarStreams: [],
      objectMarkers: new Float32Array(0),
      objectMarkerCount: 0,
      anchors: [],
    },
    geometryVersion: 0,
    hoveredBolide: null,
    hoveredBolideVersion: 0,
    onProjectAnchors: handleProjectSpace3dAnchors,
  });
  space3dStateRef.current.onProjectAnchors = handleProjectSpace3dAnchors;
  const isUserInteractingRef = useRef<boolean>(false);
  const hudCoordTextRef = useRef<HTMLSpanElement | null>(null);
  const [activeOrbitalTopic, setActiveOrbitalTopic] = useState<OrbitalSpaceTopic | null>(null);
  const [selectedSpacePoint, setSelectedSpacePoint] = useState<SpaceGlobePointProperties | null>(null);
  const [mapReady, setMapReady] = useState<boolean>(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapRetryKey, setMapRetryKey] = useState<number>(0);
  const [frameLoading, setFrameLoading] = useState<boolean>(false);
  const [bufferedAheadSteps, setBufferedAheadSteps] = useState<number>(0);

  const [cameraState, setCameraState] = useState<{
    zoom: number;
    lat: number;
    lon: number;
    pitch: number;
    bearing: number;
  }>({
    zoom: focusTarget?.zoom ?? (typeof window !== 'undefined' && window.innerWidth < 640 ? 1.5 : 1.88),
    lat: focusTarget?.lat ?? 24,
    lon: focusTarget?.lon ?? 6,
    pitch: 0,
    bearing: 0,
  });
  const [viewportBounds, setViewportBounds] = useState<ViewportBounds | null>({
    south: -55,
    north: 75,
    west: -90,
    east: 105,
  });

  // Floating Google Earth live place search
  const [earthSearch, setEarthSearch] = useState<string>('');
  const [earthSearchResults, setEarthSearchResults] = useState<GeoLocation[]>([]);
  const [earthSearching, setEarthSearching] = useState<boolean>(false);

  const fallbackTimeline = useMemo(() => buildContinuousForecastTimeline(Date.now(), 73), []);
  const [geometTimesMap, setGeometTimesMap] = useState<
    Record<string, { times: string[]; stepHours: number }>
  >({});

  const [globalGrid, setGlobalGrid] = useState<RegionalForecastGridResponse | null>(null);
  const [globalGridLoading, setGlobalGridLoading] = useState<boolean>(true);
  const [regionalGrid, setRegionalGrid] = useState<RegionalForecastGridResponse | null>(null);
  const [regionalLoading, setRegionalLoading] = useState<boolean>(false);
  const regionalAbortRef = useRef<AbortController | null>(null);

  const [forecastStep, setForecastStep] = useState<number>(0);
  const [committedForecastStep, setCommittedForecastStep] = useState<number>(0);
  const [subStepFrac, setSubStepFrac] = useState<number>(0);
  const subStepFracRef = useRef<number>(0);
  subStepFracRef.current = subStepFrac;
  const [playing, setPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [shockwaveManualTrigger, setShockwaveManualTrigger] = useState<{
    event: GlobalWeatherEvent;
    nonce: number;
  } | null>(null);
  const [secondaryHazardWaveTrigger, setSecondaryHazardWaveTrigger] = useState<{
    event: GlobalWeatherEvent;
    startedAtMs: number;
    durationMs: number;
    nonce: number;
  } | null>(null);
  const [rogueWaveTrigger, setRogueWaveTrigger] = useState<{
    id: string;
    lat: number;
    lon: number;
    startedAtMs: number;
    durationMs: number;
    nonce: number;
  } | null>(null);

  const wxTileBudget = useMemo(
    () =>
      computeAdaptiveWxTileBudget(
        typeof window !== 'undefined' ? window.innerWidth : 1024,
        false
      ),
    []
  );

  const [nasaDayOffset, setNasaDayOffset] = useState<number>(2);
  const [radarData, setRadarData] = useState<RadarTimelineData | null>(null);
  const [radarFrameIndex, setRadarFrameIndex] = useState<number>(0);

  const [clickedLoc, setClickedLoc] = useState<GeoLocation | null>(null);
  const [clickedReading, setClickedReading] = useState<PointWeatherReading | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<GlobalWeatherEvent | null>(null);
  const [globeContextCard, setGlobeContextCard] = useState<GlobeContextCardData | null>(null);
  const [resolvingClick, setResolvingClick] = useState<boolean>(false);

  const spaceWeatherRef = useRef<SpaceWeatherData | null>(spaceWeather);
  spaceWeatherRef.current = spaceWeather;
  const sampledCloudRef = useRef<number | null>(bundleCloudCoverPct);
  const showEventsRef = useRef<boolean>(showEvents);
  showEventsRef.current = showEvents;
  const showOceanLayerRef = useRef<boolean>(showOceanLayer);
  showOceanLayerRef.current = showOceanLayer;
  const showSpaceOnGlobeRef = useRef<boolean>(showSpaceOnGlobe);
  showSpaceOnGlobeRef.current = showSpaceOnGlobe;

  const activeCoreKeys = useMemo(
    () => CORE_OVERLAY_ORDER.filter((k) => activeCoreOverlays[k]),
    [activeCoreOverlays]
  );

  const totalActiveLayersCount = useMemo(
    () =>
      countTotalActiveFilters({
        activeCoreCount: activeCoreKeys.length,
        hasExtraOverlay: extraOverlay !== null,
        showAtmosphericDepth,
        showStations,
        showOceanLayer,
        oceanItems: {
          currents: showOceanCurrents,
          tides: showTideStations,
          rogueWaves: showRogueWaves,
        },
        showEvents,
        eventCategories,
        showSpaceOnGlobe,
        spaceCategories,
      }),
    [
      activeCoreKeys.length,
      extraOverlay,
      showAtmosphericDepth,
      showStations,
      showOceanLayer,
      showOceanCurrents,
      showTideStations,
      showRogueWaves,
      showEvents,
      eventCategories,
      showSpaceOnGlobe,
      spaceCategories,
    ]
  );
  const isEarthPure = totalActiveLayersCount === 0;
  const isWindSuperposed = activeCoreOverlays.wind && activeCoreOverlays.temperature;

  const filteredGlobalEvents = useMemo(
    () => (globalAnalysis?.events ?? []).filter((ev) => eventCategories[ev.category]),
    [globalAnalysis, eventCategories]
  );

  const transportMode: MapTransportMode = useMemo(
    () =>
      resolveMapTransportMode(
        extraOverlay,
        isNasaLayer(extraOverlay) &&
          !(extraOverlay === 'nasa_imerg' && Boolean(satelliteTimes?.latestPrecipTime))
      ),
    [extraOverlay, satelliteTimes?.latestPrecipTime]
  );

  const primaryBadgeLayer: HeatmapLayerKey | null = useMemo(() => {
    if (activeCoreOverlays.temperature) return 'temperature';
    if (activeCoreOverlays.clouds) return 'clouds';
    if (activeCoreOverlays.precipitation) return 'precipitation';
    if (activeCoreOverlays.wind) return 'wind';
    if (activeCoreOverlays.uv) return 'uv';
    if (extraOverlay === 'pressure' || extraOverlay === 'cape' || extraOverlay === 'aqi') {
      return extraOverlay;
    }
    return null;
  }, [activeCoreOverlays, extraOverlay]);

  const gibsDate = useMemo(() => {
    const dt = new Date(Date.now() - nasaDayOffset * 86_400_000);
    return dt.toISOString().slice(0, 10);
  }, [nasaDayOffset]);

  // Keep filtered events lookup synced
  useEffect(() => {
    const next = new Map<string, GlobalWeatherEvent>();
    for (const ev of filteredGlobalEvents) {
      next.set(ev.id, ev);
    }
    eventsByIdRef.current = next;
  }, [filteredGlobalEvents]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setTimeout(() => mapRef.current?.resize(), 80);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Floating Google Earth live search debounce
  useEffect(() => {
    const q = earthSearch.trim();
    if (q.length < 2) {
      setEarthSearchResults([]);
      setEarthSearching(false);
      return;
    }
    const t = setTimeout(async () => {
      setEarthSearching(true);
      try {
        const data = await fetchJsonSafe<{ results?: GeoLocation[] }>(
          `/api/weather/search?q=${encodeURIComponent(q)}`,
          { fallbackError: 'Recherche lieu carte indisponible.' }
        );
        setEarthSearchResults((data.results ?? []).slice(0, 6));
      } catch {
        setEarthSearchResults([]);
      } finally {
        setEarthSearching(false);
      }
    }, 240);
    return () => clearTimeout(t);
  }, [earthSearch]);

  // Fetch high-precision 20x40 (800 pts) global numeric grid + visibility-aware silent auto-refresh (25 min)
  useEffect(() => {
    let active = true;
    let lastFetchedAt = 0;
    let inFlight = false;

    const loadGlobalGrid = (silent: boolean) => {
      if (inFlight) return;
      inFlight = true;
      if (!silent) setGlobalGridLoading(true);
      fetchJsonSafe<RegionalForecastGridResponse>('/api/weather/global-grid', {
        fallbackError: 'Grille météo mondiale indisponible.',
      })
        .then((data) => {
          if (!active || !data || !Array.isArray(data.points) || data.points.length === 0) return;
          lastFetchedAt = Date.now();
          setGlobalGrid(data);
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
          if (active && !silent) setGlobalGridLoading(false);
        });
    };

    loadGlobalGrid(false);

    const checkAndRefresh = () => {
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (shouldTriggerStaleRefresh(lastFetchedAt, Date.now(), GLOBAL_GRID_REFRESH_MS, visible, inFlight)) {
        loadGlobalGrid(true);
      }
    };

    const intervalId = window.setInterval(checkAndRefresh, 60_000);
    document.addEventListener('visibilitychange', checkAndRefresh);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', checkAndRefresh);
    };
  }, []);

  // Fetch RainViewer live radar timeline + visibility-aware silent auto-refresh (5 min)
  useEffect(() => {
    let active = true;
    let lastFetchedAt = 0;
    let inFlight = false;

    const loadRadar = (preserveFrameSelection: boolean) => {
      if (inFlight) return;
      inFlight = true;
      fetchJsonSafe<RadarTimelineData>('/api/weather/radar', {
        fallbackError: 'Chronologie radar indisponible.',
      })
        .then((data) => {
          if (!active || !data) return;
          lastFetchedAt = Date.now();
          setRadarData(data);
          if (data.radarFrames.length > 0 && !preserveFrameSelection) {
            const pastCount = data.radarFrames.filter((f) => f.kind === 'past').length;
            setRadarFrameIndex(Math.max(0, pastCount - 1));
          } else if (data.radarFrames.length > 0) {
            setRadarFrameIndex((prev) => Math.min(prev, data.radarFrames.length - 1));
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    };

    loadRadar(false);

    const checkAndRefresh = () => {
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (shouldTriggerStaleRefresh(lastFetchedAt, Date.now(), RADAR_TIMELINE_REFRESH_MS, visible, inFlight)) {
        loadRadar(true);
      }
    };

    const intervalId = window.setInterval(checkAndRefresh, 60_000);
    document.addEventListener('visibilitychange', checkAndRefresh);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', checkAndRefresh);
    };
  }, []);

  // Fetch 13x13 (169 pts) Adaptive Regional / Micro-Local HD grid continuously from z>=2.8 down to street zoom (0.04°)
  const fetchRegionalHd = useCallback((lat: number, lon: number, span: number, force = false) => {
    const prev = lastRegionalMetaRef.current;
    if (!force && prev) {
      const dist = Math.hypot(lat - prev.lat, lon - prev.lon);
      const spanRatio = Math.max(span / prev.span, prev.span / span);
      if (dist < prev.span * 0.28 && spanRatio < 1.35) {
        return;
      }
    }
    regionalAbortRef.current?.abort();
    const controller = new AbortController();
    regionalAbortRef.current = controller;

    lastRegionalMetaRef.current = { lat, lon, span };
    setRegionalLoading(true);
    fetchJsonSafe<RegionalForecastGridResponse>(
      `/api/weather/grid?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&span=${span.toFixed(3)}`,
      { signal: controller.signal, fallbackError: 'Grille régionale HD indisponible.' }
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data && Array.isArray(data.points) && data.points.length > 0) {
          setRegionalGrid(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setRegionalLoading(false);
      });
  }, []);

  const readMapViewportBounds = useCallback((map: maplibregl.Map): ViewportBounds => {
    const b = map.getBounds();
    return {
      south: Math.max(-85, b.getSouth()),
      north: Math.min(85, b.getNorth()),
      west: b.getWest(),
      east: b.getEast(),
    };
  }, []);

  // Initialize MapLibre GL JS 3D Globe once (with WebGL init & context-loss protection)
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    ensureWxGridProtocol();
    setMapError(null);

    const startCenter: [number, number] = focusTarget
      ? [focusTarget.lon, focusTarget.lat]
      : location
        ? [location.longitude, location.latitude]
        : [6, 24];
    const startZoom =
      focusTarget?.zoom ?? (typeof window !== 'undefined' && window.innerWidth < 640 ? 1.5 : 1.88);

    const softGl = isSoftwareWebGl();
    const safeDpr = softGl
      ? 1
      : Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1.5);

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: buildInitialStyle(softGl),
        center: startCenter,
        zoom: startZoom,
        minZoom: 0.2,
        maxZoom: 17,
        maxPitch: 78,
        pitch: 0,
        bearing: 0,
        pixelRatio: safeDpr,
        fadeDuration: 0,
        maxTileCacheSize: softGl ? 72 : 240,
        attributionControl: { compact: true },
      });
    } catch (err) {
      console.error('[MétéoScope] Échec d’initialisation WebGL :', err);
      setMapError(
        "Le moteur graphique WebGL 3D n’a pas pu démarrer sur cet appareil ou ce navigateur."
      );
      return;
    }

    const canvas = map.getCanvas();
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      clearWxBitmapBuffer(false);
      setPlaying(false);
    };
    const onContextRestored = () => {
      try {
        map.triggerRepaint();
      } catch {
        // ignore
      }
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    // Absorb non-fatal tile/abort network events so MapLibre does not dump raw AJAXError objects to console.error
    map.on('error', (ev: { error?: unknown; sourceId?: string }) => {
      const msg = ev?.error instanceof Error ? ev.error.message : String(ev?.error ?? '');
      if (
        !msg ||
        ev?.sourceId ||
        /AJAXError|Failed to fetch|AbortError|cancelled|aborted|404|ImageBitmap/i.test(msg)
      ) {
        return;
      }
      if (/WebGL|context/i.test(msg)) {
        setMapError(
          "Le rendu graphique 3D a rencontré une limite matérielle. Cliquez sur Relancer la carte."
        );
      }
    });

    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }),
      'top-right'
    );
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

    map.on('load', () => {
      registerWeatherSprites(map);
      volumetricStateRef.current.isSoftwareGl = softGl;
      earthLightingStateRef.current.isSoftwareGl = softGl;
      try {
        if (!map.getLayer('earth-realistic-day-night')) {
          const earthLightingLayer = createEarthDayNightAtmosphereLayer(
            () => earthLightingStateRef.current,
            (ok) => setEarthLightingShaderReady(ok)
          );
          // Place directly above the satellite basemap & hillshade, BELOW clouds, oceans, wind & space overlays
          const beforeFirstOverlay = map.getLayer('overlay-temperature-layer-0')
            ? 'overlay-temperature-layer-0'
            : map.getLayer('overlay-clouds-layer-0')
              ? 'overlay-clouds-layer-0'
              : undefined;
          map.addLayer(earthLightingLayer, beforeFirstOverlay);
        }
        if (!map.getLayer('volumetric-atmospheric-depth')) {
          const depthLayer = createAtmosphericDepthLayer(
            () => volumetricStateRef.current,
            (ok) => setVolumetricDepthShaderReady(ok)
          );
          map.addLayer(
            depthLayer,
            map.getLayer('earth-twilight-layer') ? 'earth-twilight-layer' : undefined
          );
        }
        if (!map.getLayer('volumetric-clouds-3d')) {
          const cloudLayer = createVolumetricCloudsLayer(
            () => volumetricStateRef.current,
            (ok) => setVolumetricCloudShaderReady(ok)
          );
          const beforeCloudTop = map.getLayer('overlay-precipitation-layer-0')
            ? 'overlay-precipitation-layer-0'
            : map.getLayer('wind-arrows-casing')
            ? 'wind-arrows-casing'
            : undefined;
          map.addLayer(cloudLayer, beforeCloudTop);
        }
        if (!map.getLayer('ocean-currents-3d')) {
          const ocean3dLayer = createOceanCurrents3dLayer(
            () => oceanCurrents3dStateRef.current,
            (ok) => setOceanCurrents3dShaderReady(ok)
          );
          map.addLayer(
            ocean3dLayer,
            map.getLayer('ocean-currents-glow-layer') ? 'ocean-currents-glow-layer' : undefined
          );
        }
        if (!map.getLayer('volumetric-wind-3d')) {
          const windLayer = createVolumetricWindLayer(
            () => wind3dStateRef.current,
            (ok) => setWind3dShaderReady(ok)
          );
          map.addLayer(
            windLayer,
            map.getLayer('wind-arrows-casing') ? 'wind-arrows-casing' : undefined
          );
        }
        if (!map.getLayer('volumetric-space-3d')) {
          const space3dLayer = createSpace3dTrajectoriesLayer(
            () => space3dStateRef.current,
            (ok) => setSpace3dShaderReady(ok)
          );
          map.addLayer(space3dLayer);
        }
      } catch (shaderErr) {
        console.warn('[MétéoScope] Fallback 2D pour couches volumétriques:', shaderErr);
      }
      setMapReady(true);
      const c = map.getCenter();
      const z = map.getZoom();
      earthLightingStateRef.current.zoom = z;
      volumetricStateRef.current.zoom = z;
      wind3dStateRef.current.zoom = z;
      oceanCurrents3dStateRef.current.zoom = z;
      space3dStateRef.current.zoom = z;
      setCameraState({
        zoom: z,
        lat: c.lat,
        lon: c.lng,
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      });
      setViewportBounds(readMapViewportBounds(map));
    });

    const stopSpin = () => setAutoSpin(false);
    map.on('mousedown', stopSpin);
    map.on('touchstart', stopSpin);
    map.on('wheel', stopSpin);

    const writeLiveHudText = (lat: number, lon: number, z: number, pitchDeg: number) => {
      const el = hudCoordTextRef.current;
      if (!el) return;
      const altKm = estimateCameraAltitudeKm(z, lat);
      const altStr =
        altKm >= 1000
          ? `${Math.round(altKm).toLocaleString('fr-FR')} km`
          : altKm >= 10
            ? `${Math.round(altKm)} km`
            : `${altKm.toFixed(1)} km`;
      const pitchStr = pitchDeg >= 5 ? ` · ${Math.round(pitchDeg)}°` : '';
      el.textContent = `${formatLatLonHud(lat, lon)} · ${altStr}${pitchStr}`;
    };

    map.on('movestart', () => {
      isUserInteractingRef.current = true;
    });
    map.on('zoomstart', () => {
      isUserInteractingRef.current = true;
    });

    map.on('mousemove', (e) => {
      const now = performance.now();
      if (now - lastHudMoveTsRef.current < 90) return;
      lastHudMoveTsRef.current = now;
      const lon = (((e.lngLat.lng + 180) % 360) + 360) % 360 - 180;
      writeLiveHudText(e.lngLat.lat, lon, map.getZoom(), map.getPitch());
    });
    map.on('mouseout', () => {
      const c = map.getCenter();
      const lon = (((c.lng + 180) % 360) + 360) % 360 - 180;
      writeLiveHudText(c.lat, lon, map.getZoom(), map.getPitch());
    });

    // Zero React re-renders during drag/wheel zoom: update shader uniforms & HUD DOM ref directly!
    map.on('move', () => {
      const z = map.getZoom();
      earthLightingStateRef.current.zoom = z;
      volumetricStateRef.current.zoom = z;
      wind3dStateRef.current.zoom = z;
      oceanCurrents3dStateRef.current.zoom = z;
      space3dStateRef.current.zoom = z;
      const now = performance.now();
      if (now - lastHudMoveTsRef.current < 90) return;
      lastHudMoveTsRef.current = now;
      const c = map.getCenter();
      const lon = (((c.lng + 180) % 360) + 360) % 360 - 180;
      writeLiveHudText(c.lat, lon, z, map.getPitch());
    });

    map.on('zoomend', () => {
      isUserInteractingRef.current = false;
    });

    map.on('moveend', () => {
      isUserInteractingRef.current = false;
      const c = map.getCenter();
      const z = map.getZoom();
      const normLon = (((c.lng + 180) % 360) + 360) % 360 - 180;
      const pitch = map.getPitch();
      const bearing = map.getBearing();
      earthLightingStateRef.current.zoom = z;
      volumetricStateRef.current.zoom = z;
      wind3dStateRef.current.zoom = z;
      oceanCurrents3dStateRef.current.zoom = z;
      space3dStateRef.current.zoom = z;
      writeLiveHudText(c.lat, normLon, z, pitch);

      const nextBounds = readMapViewportBounds(map);
      // Defer non-urgent React state updates via startTransition so MapLibre wheel/pinch zoom stays 60fps zero-lag!
      startTransition(() => {
        setCameraState((prev) => {
          if (
            Math.abs(prev.zoom - z) < 0.04 &&
            Math.abs(prev.lat - c.lat) < 0.08 &&
            Math.abs(prev.lon - normLon) < 0.08 &&
            Math.abs(prev.pitch - pitch) < 1 &&
            Math.abs(prev.bearing - bearing) < 1
          ) {
            return prev;
          }
          return { zoom: z, lat: c.lat, lon: normLon, pitch, bearing };
        });
        setViewportBounds(nextBounds);
        setTilted3D(pitch >= 22);
      });

      if (zoomDebounceRef.current) clearTimeout(zoomDebounceRef.current);
      zoomDebounceRef.current = setTimeout(() => {
        const curZoom = map.getZoom();
        const latSpan = Math.max(0.1, nextBounds.north - nextBounds.south);
        const autoSpan = computeZoomDetailSpan(curZoom, latSpan);
        if (autoSpan !== null) {
          const center = map.getCenter();
          const cLon = (((center.lng + 180) % 360) + 360) % 360 - 180;
          fetchRegionalHd(center.lat, cLon, autoSpan, false);
        }
      }, 220);
    });

    map.on('mouseenter', 'events-points-layer', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      const evId = feat?.properties?.id as string | undefined;
      if (!evId) return;
      const ev = eventsByIdRef.current.get(evId);
      if (!ev) return;
      const meta = getEventCategoryMeta(ev.category);
      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
        maxWidth: '260px',
      })
        .setLngLat([ev.longitude, ev.latitude])
        .setHTML(
          `<div style="font-size:11.5px;line-height:1.45;">
            <div style="font-weight:700;color:${meta.color};margin-bottom:2px;">${escapeHtml(meta.label)}</div>
            <div style="font-weight:600;color:#0f172a;">${escapeHtml(ev.title)}</div>
            <div style="font-size:10px;color:#0284c7;margin-top:3px;font-weight:600;">Cliquez pour afficher les détails →</div>
          </div>`
        )
        .addTo(map);
    });
    map.on('mouseleave', 'events-points-layer', () => {
      map.getCanvas().style.cursor = 'grab';
      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = null;
    });

    map.on('mouseenter', 'orbital-space-points-layer', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      const props = feat?.properties as Record<string, unknown> | undefined;
      if (!props || !feat || feat.geometry.type !== 'Point') return;
      if (props.kind === 'fireball') {
        const fbId = String(props.eventId ?? props.id ?? '').replace(/^bolide-/, '');
        if (fbId) setHoveredBolideId(fbId);
      }
      const coords = feat.geometry.coordinates as [number, number];
      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 14,
        maxWidth: '280px',
      })
        .setLngLat(coords)
        .setHTML(
          `<div style="font-size:11.5px;line-height:1.45;">
            <div style="font-weight:700;color:#0f172a;margin-bottom:2px;">${escapeHtml(String(props.title ?? ''))}</div>
            <div style="font-family:JetBrains Mono,monospace;font-size:10.5px;color:#334155;">${escapeHtml(String(props.subtitle ?? ''))}</div>
            <div style="font-size:10px;color:${props.kind === 'fireball' ? '#ea580c' : '#0284c7'};margin-top:3px;font-weight:600;">${
              props.kind === 'fireball'
                ? 'Trajectoire 3D NASA CNEOS affichée · Cliquer pour détails →'
                : 'Cliquez pour voir la fiche spatiale →'
            }</div>
          </div>`
        )
        .addTo(map);
    });
    map.on('mouseleave', 'orbital-space-points-layer', () => {
      map.getCanvas().style.cursor = 'grab';
      setHoveredBolideId(null);
      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = null;
    });

    // Hover pointer affordance on clickable Space Weather Zones (auroral ovals & radiation/radio belts)
    const spaceZoneLayers = [
      'aurora-oval-core-layer',
      'aurora-oval-curtain-layer',
      'aurora-oval-outer-layer',
      'orbital-space-zones-layer',
    ];
    for (const zLayer of spaceZoneLayers) {
      map.on('mouseenter', zLayer, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', zLayer, () => {
        map.getCanvas().style.cursor = 'grab';
      });
    }

    // Hover telemetry popup for 30-minute precipitation movement vectors
    const showPrecipVectorPopup = (e: maplibregl.MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      const props = feat?.properties as Record<string, unknown> | undefined;
      if (!props) return;
      const speedKmh = Number(props.speedKmh ?? 0);
      const dispKm = Number(props.displacementKm30m ?? 0);
      const mmH = Number(props.intensityMmH ?? 0);
      const compassTo = String(props.compassTo ?? 'E');
      const severityLabel = String(props.severityLabel ?? 'Précipitations');
      const color = sanitizeCssHexColor(props.color, '#22d3ee');
      const refined = props.opticalFlowRefined === true || props.opticalFlowRefined === 'true';

      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
        maxWidth: '270px',
      })
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-size:11.5px;line-height:1.45;">
            <div style="font-weight:700;color:${color};margin-bottom:2px;">Trajectoire précipitations (+30 min)</div>
            <div style="font-weight:600;color:#0f172a;">${escapeHtml(severityLabel)} · ${mmH.toFixed(1)} mm/h</div>
            <div style="font-family:JetBrains Mono,monospace;font-size:10.5px;color:#334155;margin-top:2px;">
              Cap → ${escapeHtml(compassTo)} · ${speedKmh} km/h · +${dispKm} km en 30 min
            </div>
            <div style="font-size:10px;color:#0284c7;margin-top:2px;">${
              refined ? 'Flux directeur + suivi optique de cellule (t → t+1h)' : 'Advection par flux directeur atmosphérique'
            }</div>
          </div>`
        )
        .addTo(map);
    };
    const clearPrecipVectorPopup = () => {
      map.getCanvas().style.cursor = 'grab';
      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = null;
    };
    for (const pvLayer of ['precip-vectors-head-layer', 'precip-vectors-line-layer']) {
      map.on('mouseenter', pvLayer, showPrecipVectorPopup);
      map.on('mouseleave', pvLayer, clearPrecipVectorPopup);
    }

    // Hover tooltips for Ocean Currents, Coastal Tide Stations & Rogue Wave Hotspots
    const showOceanHoverPopup = (
      kind: 'current' | 'tide' | 'rogue',
      ev: maplibregl.MapLayerMouseEvent
    ) => {
      const feat = ev.features?.[0];
      if (!feat?.properties) return;
      map.getCanvas().style.cursor = 'pointer';
      const p = feat.properties as Record<string, unknown>;
      let html = '';
      if (kind === 'current') {
        const isWarm = p.thermalClass === 'warm';
        const dirText =
          p.directionDeg != null && p.compass
            ? ` · Cap ${String(p.compass)} (${Math.round(Number(p.directionDeg))}°)`
            : '';
        const sstText = p.sstC != null && p.sstC !== 'null' ? ` · ${Number(p.sstC).toFixed(1)} °C` : '';
        html = `<div style="background:#081226;color:#f8fafc;border:1px solid ${isWarm ? 'rgba(251,113,133,0.55)' : 'rgba(56,189,248,0.55)'};border-radius:8px;padding:6px 9px;font-family:Plus Jakarta Sans,sans-serif;font-size:11px;line-height:1.35;box-shadow:0 8px 20px rgba(2,6,23,0.65);">
          <div style="font-weight:700;color:${isWarm ? '#fda4af' : '#7dd3fc'};">${escapeHtml(String(p.name ?? 'Courant marin'))}</div>
          <div style="color:#cbd5e1;font-family:JetBrains Mono,monospace;font-size:10px;">${Number(p.speedMs ?? 0).toFixed(2)} m/s (${Number(p.speedKt ?? 0).toFixed(1)} kt)${dirText}${sstText}</div>
        </div>`;
      } else if (kind === 'tide') {
        html = `<div style="background:#081226;color:#f8fafc;border:1px solid rgba(45,212,191,0.55);border-radius:8px;padding:6px 9px;font-family:Plus Jakarta Sans,sans-serif;font-size:11px;line-height:1.35;box-shadow:0 8px 20px rgba(2,6,23,0.65);">
          <div style="font-weight:700;color:#5eead4;">Marée · ${escapeHtml(String(p.name ?? ''))}</div>
          <div style="color:#cbd5e1;font-family:JetBrains Mono,monospace;font-size:10px;">${escapeHtml(String(p.badge ?? ''))} · ${escapeHtml(String(p.trendLabel ?? ''))} · Coef ${escapeHtml(String(p.coefficient ?? ''))}</div>
        </div>`;
      } else {
        const windTxt = p.liveWindKmh != null && p.liveWindKmh !== 'null' ? ` · Vent ${Number(p.liveWindKmh)} km/h` : '';
        html = `<div style="background:#081226;color:#f8fafc;border:1px solid rgba(244,63,94,0.55);border-radius:8px;padding:6px 9px;font-family:Plus Jakarta Sans,sans-serif;font-size:11px;line-height:1.35;box-shadow:0 8px 20px rgba(2,6,23,0.65);">
          <div style="font-weight:700;color:#fda4af;">Vague scélérate · ${escapeHtml(String(p.name ?? ''))}</div>
          <div style="color:#cbd5e1;font-family:JetBrains Mono,monospace;font-size:10px;">Hs ${Number(p.hsM ?? 0).toFixed(1)}m → Hmax ${Number(p.hmaxM ?? 0).toFixed(1)}m${windTxt} · ${escapeHtml(String(p.level ?? ''))}</div>
        </div>`;
      }
      spaceHoverPopupRef.current?.remove();
      spaceHoverPopupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
        className: 'meteoscope-space-hover-popup',
      })
        .setLngLat(ev.lngLat)
        .setHTML(html)
        .addTo(map);
    };
    map.on('mouseenter', 'ocean-currents-line-layer', (ev) => showOceanHoverPopup('current', ev));
    map.on('mouseleave', 'ocean-currents-line-layer', clearPrecipVectorPopup);
    map.on('mouseenter', 'ocean-currents-vectors-layer', (ev) => showOceanHoverPopup('current', ev));
    map.on('mouseleave', 'ocean-currents-vectors-layer', clearPrecipVectorPopup);
    map.on('mouseenter', 'tide-stations-core-layer', (ev) => showOceanHoverPopup('tide', ev));
    map.on('mouseleave', 'tide-stations-core-layer', clearPrecipVectorPopup);
    map.on('mouseenter', 'rogue-waves-core-layer', (ev) => showOceanHoverPopup('rogue', ev));
    map.on('mouseleave', 'rogue-waves-core-layer', clearPrecipVectorPopup);

    // Ignite full 3D bolide atmospheric entry trajectory when hovering directly over a 3D bolide orb on the canvas
    let lastHoverCheckTs = 0;
    map.on('mousemove', (ev) => {
      if (!showSpaceOnGlobeRef.current || isUserInteractingRef.current) return;
      const now = performance.now();
      if (now - lastHoverCheckTs < 45) return;
      lastHoverCheckTs = now;
      let nearestBolideId: string | null = null;
      let nearestDist = 18;
      for (const item of projectedSpaceAnchorsRef.current) {
        if (item.anchor.kind !== 'bolide') continue;
        const d = Math.hypot(item.x - ev.point.x, item.y - ev.point.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearestBolideId = item.anchor.eventId;
        }
      }
      if (nearestBolideId) {
        map.getCanvas().style.cursor = 'pointer';
        setHoveredBolideId((curr) => (curr === nearestBolideId ? curr : nearestBolideId));
      }
    });

    // Unified distance-sorted click handler (zero wrong-item misfires!):
    // Competes ALL visible 3D WebGL space orbs, 2D orbital markers, extreme weather/seismic events,
    // rogue wave hotspots, tide stations & Open-Meteo ocean current vectors by exact pixel distance!
    map.on('click', (e) => {
      const clickBox: [[number, number], [number, number]] = [
        [e.point.x - 16, e.point.y - 16],
        [e.point.x + 16, e.point.y + 16],
      ];
      const latClick = e.lngLat.lat;
      const lonClick = (((e.lngLat.lng + 180) % 360) + 360) % 360 - 180;

      const clearTransientPopups = () => {
        spaceHoverPopupRef.current?.remove();
        spaceHoverPopupRef.current = null;
        activePopupRef.current?.remove();
        activePopupRef.current = null;
        setGuidedTourStepIdx(null);
        setClickedLoc(null);
        setClickedReading(null);
      };

      const measureFeatureDistPx = (feat: maplibregl.MapGeoJSONFeature, fallbackLat: number, fallbackLon: number): number => {
        try {
          if (feat.geometry.type === 'Point') {
            const coords = feat.geometry.coordinates as [number, number];
            const p = map.project(coords);
            return Math.hypot(p.x - e.point.x, p.y - e.point.y);
          }
          const p = map.project([fallbackLon, fallbackLat]);
          return Math.hypot(p.x - e.point.x, p.y - e.point.y);
        } catch {
          return 12;
        }
      };

      try {
        type ClickAction = () => void;
        const candidates: Array<GlobeClickCandidate<ClickAction>> = [];

        // A. Elevated 3D Space Anchors (Bolides, Asteroids, ISS — exact WebGL screen coordinates!)
        if (showSpaceOnGlobeRef.current && projectedSpaceAnchorsRef.current.length > 0) {
          for (const item of projectedSpaceAnchorsRef.current) {
            const distPx = Math.hypot(item.x - e.point.x, item.y - e.point.y);
            if (distPx <= 22) {
              const anchor = item.anchor;
              candidates.push({
                kind: 'space-3d-anchor',
                id: anchor.id,
                distPx,
                maxRadiusPx: 22,
                payload: () => {
                  clearTransientPopups();
                  const pt: SpaceGlobePointProperties = {
                    id: anchor.kind === 'bolide' ? anchor.eventId : anchor.id,
                    kind: anchor.kind === 'bolide' ? 'fireball' : anchor.kind,
                    topic: anchor.kind === 'asteroid' ? 'asteroids' : 'iss_bolides',
                    title:
                      anchor.kind === 'asteroid'
                        ? `Astéroïde ${anchor.label}`
                        : anchor.kind === 'iss'
                          ? 'Station Spatiale Internationale (ISS)'
                          : anchor.label,
                    subtitle: anchor.metricLine,
                    detail: anchor.statusLine,
                    color: anchor.accentHex,
                    scale: 1,
                    lat: anchor.lat,
                    lon: anchor.lon,
                  };
                  setSelectedEvent(null);
                  setSelectedSpacePoint(pt);
                  setGlobeContextCard(buildSpacePointGlobeContextCard(pt, spaceWeatherRef.current));
                },
              });
            }
          }
        }

        // B. 2D Orbital Space Points (Bolides, Meteors, ISS, Asteroids, Solar Zenith)
        if (showSpaceOnGlobeRef.current && map.getLayer('orbital-space-points-layer')) {
          const orbitalHits = map.queryRenderedFeatures(clickBox, {
            layers: ['orbital-space-points-layer'],
          });
          for (const feat of orbitalHits) {
            const props = feat.properties as Record<string, unknown> | undefined;
            const topic = props?.topic as OrbitalSpaceTopic | undefined;
            if (!topic || !props) continue;
            const fLat = Number(props.lat ?? latClick);
            const fLon = Number(props.lon ?? lonClick);
            const distPx = measureFeatureDistPx(feat, fLat, fLon);
            candidates.push({
              kind: 'orbital-point',
              id: String(props.id ?? `orb-${fLat}-${fLon}`),
              distPx,
              maxRadiusPx: 19,
              payload: () => {
                clearTransientPopups();
                const pt: SpaceGlobePointProperties = {
                  id: String(props.id ?? ''),
                  kind: (props.kind as SpaceGlobePointProperties['kind']) ?? 'asteroid',
                  topic,
                  title: String(props.title ?? ''),
                  subtitle: String(props.subtitle ?? ''),
                  detail: String(props.detail ?? ''),
                  color: String(props.color ?? '#38bdf8'),
                  scale: Number(props.scale ?? 1),
                  lat: fLat,
                  lon: fLon,
                };
                setSelectedEvent(null);
                setSelectedSpacePoint(pt);
                setGlobeContextCard(buildSpacePointGlobeContextCard(pt, spaceWeatherRef.current));
              },
            });
          }
        }

        // C. Extreme Weather & Seismic Events (sorted by exact screen distance)
        if (showEventsRef.current) {
          const seenEvIds = new Set<string>();
          if (map.getLayer('events-points-layer')) {
            const eventHits = map.queryRenderedFeatures(clickBox, {
              layers: ['events-points-layer'],
            });
            for (const feat of eventHits) {
              const evId = feat.properties?.id as string | undefined;
              if (!evId || seenEvIds.has(evId)) continue;
              const ev = eventsByIdRef.current.get(evId);
              if (!ev) continue;
              seenEvIds.add(evId);
              const distPx = measureFeatureDistPx(feat, ev.latitude, ev.longitude);
              candidates.push({
                kind: 'event-point',
                id: ev.id,
                distPx,
                maxRadiusPx: 18,
                payload: () => {
                  clearTransientPopups();
                  setSelectedSpacePoint(null);
                  setSelectedEvent(ev);
                  setGlobeContextCard(buildEventGlobeContextCard(ev));
                },
              });
            }
          }

          // Front-hemisphere projection check so events on 3D globe remain reliably clickable
          if (eventsByIdRef.current.size > 0) {
            const center = map.getCenter();
            const cLatRad = (center.lat * Math.PI) / 180;
            const cLonRad = (center.lng * Math.PI) / 180;
            for (const ev of eventsByIdRef.current.values()) {
              if (seenEvIds.has(ev.id)) continue;
              const eLatRad = (ev.latitude * Math.PI) / 180;
              const eLonRad = (ev.longitude * Math.PI) / 180;
              const cosAngle =
                Math.sin(cLatRad) * Math.sin(eLatRad) +
                Math.cos(cLatRad) * Math.cos(eLatRad) * Math.cos(eLonRad - cLonRad);
              if (cosAngle < 0.08) continue;
              const projected = map.project([ev.longitude, ev.latitude]);
              const distPx = Math.hypot(projected.x - e.point.x, projected.y - e.point.y);
              if (distPx <= 17) {
                seenEvIds.add(ev.id);
                candidates.push({
                  kind: 'event-point',
                  id: ev.id,
                  distPx,
                  maxRadiusPx: 17,
                  payload: () => {
                    clearTransientPopups();
                    setSelectedSpacePoint(null);
                    setSelectedEvent(ev);
                    setGlobeContextCard(buildEventGlobeContextCard(ev));
                  },
                });
              }
            }
          }
        }

        // D. Ocean Features (Rogue Waves, Coastal Tide Stations, Dynamic Ocean Current Vectors & Corridors)
        if (showOceanLayerRef.current) {
          if (map.getLayer('rogue-waves-core-layer')) {
            const rwHits = map.queryRenderedFeatures(clickBox, { layers: ['rogue-waves-core-layer'] });
            for (const feat of rwHits) {
              const props = feat.properties as Record<string, unknown> | undefined;
              if (!props) continue;
              const fLat = Number(props.lat ?? latClick);
              const fLon = Number(props.lon ?? lonClick);
              candidates.push({
                kind: 'rogue-wave',
                id: String(props.id ?? 'rw'),
                distPx: measureFeatureDistPx(feat, fLat, fLon),
                maxRadiusPx: 18,
                payload: () => {
                  clearTransientPopups();
                  setSelectedEvent(null);
                  setSelectedSpacePoint(null);
                  setGlobeContextCard(
                    buildRogueWaveGlobeContextCard({
                      id: String(props.id ?? 'rw'),
                      name: String(props.name ?? 'Zone vagues scélérates'),
                      region: String(props.region ?? 'Océan'),
                      hsM: Number(props.hsM ?? 3.5),
                      hmaxM: Number(props.hmaxM ?? 7.5),
                      rogueProbPct: Number(props.rogueProbPct ?? 40),
                      riskScore: Number(props.riskScore ?? 60),
                      level: String(props.level ?? 'Élevé'),
                      color: String(props.color ?? '#f97316'),
                      currentSpeedMs: Number(props.currentSpeedMs ?? 1.2),
                      liveWindKmh:
                        props.liveWindKmh != null && props.liveWindKmh !== 'null'
                          ? Number(props.liveWindKmh)
                          : null,
                      livePressureHpa:
                        props.livePressureHpa != null && props.livePressureHpa !== 'null'
                          ? Number(props.livePressureHpa)
                          : null,
                      wavePeriodS:
                        props.wavePeriodS != null && props.wavePeriodS !== 'null'
                          ? Number(props.wavePeriodS)
                          : null,
                      sstC: props.sstC != null && props.sstC !== 'null' ? Number(props.sstC) : null,
                      isDynamicStorm: props.isDynamicStorm === true || props.isDynamicStorm === 'true',
                      source: props.source ? String(props.source) : undefined,
                      mechanism: String(props.mechanism ?? ''),
                      lat: fLat,
                      lon: fLon,
                    })
                  );
                },
              });
            }
          }
          if (map.getLayer('tide-stations-core-layer')) {
            const tideHits = map.queryRenderedFeatures(clickBox, { layers: ['tide-stations-core-layer'] });
            for (const feat of tideHits) {
              const props = feat.properties as Record<string, unknown> | undefined;
              if (!props) continue;
              const fLat = Number(props.lat ?? latClick);
              const fLon = Number(props.lon ?? lonClick);
              candidates.push({
                kind: 'tide-station',
                id: String(props.id ?? 'tide'),
                distPx: measureFeatureDistPx(feat, fLat, fLon),
                maxRadiusPx: 18,
                payload: () => {
                  clearTransientPopups();
                  setSelectedEvent(null);
                  setSelectedSpacePoint(null);
                  setGlobeContextCard(
                    buildTideStationGlobeContextCard({
                      id: String(props.id ?? 'tide'),
                      name: String(props.name ?? 'Port'),
                      country: String(props.country ?? ''),
                      heightM: Number(props.heightM ?? 0),
                      meanRangeM: Number(props.meanRangeM ?? 2.5),
                      trendLabel: String(props.trendLabel ?? 'Marée'),
                      coefficient: Number(props.coefficient ?? 70),
                      coeffLabel: String(props.coeffLabel ?? 'Marée moyenne'),
                      lat: fLat,
                      lon: fLon,
                    })
                  );
                },
              });
            }
          }
          if (map.getLayer('ocean-currents-vectors-layer')) {
            const vecHits = map.queryRenderedFeatures(clickBox, {
              layers: ['ocean-currents-vectors-layer'],
            });
            const feat = vecHits[0];
            const props = feat?.properties as Record<string, unknown> | undefined;
            if (props) {
              const fLat = Number(props.midLat ?? latClick);
              const fLon = Number(props.midLon ?? lonClick);
              candidates.push({
                kind: 'ocean-vector',
                id: String(props.id ?? 'vec'),
                distPx: Math.min(12, measureFeatureDistPx(feat, fLat, fLon)),
                maxRadiusPx: 16,
                payload: () => {
                  clearTransientPopups();
                  setSelectedEvent(null);
                  setSelectedSpacePoint(null);
                  setGlobeContextCard(
                    buildOceanCurrentGlobeContextCard({
                      id: String(props.id ?? 'vec'),
                      name: String(props.name ?? 'Courant marin'),
                      basin: String(props.basin ?? 'Océan'),
                      thermalClass: props.thermalClass === 'cold' ? 'cold' : 'warm',
                      speedMs: Number(props.speedMs ?? 0.6),
                      speedKt: Number(props.speedKt ?? 1.2),
                      tempAnomalyC: 0,
                      sstC: props.sstC != null && props.sstC !== 'null' ? Number(props.sstC) : null,
                      ekmanBoostMs:
                        props.ekmanBoostMs != null && props.ekmanBoostMs !== 'null'
                          ? Number(props.ekmanBoostMs)
                          : null,
                      liveWindKmh:
                        props.liveWindKmh != null && props.liveWindKmh !== 'null'
                          ? Number(props.liveWindKmh)
                          : null,
                      liveSource: props.liveSource ? String(props.liveSource) : undefined,
                      summary: String(props.summary ?? ''),
                      lat: fLat,
                      lon: fLon,
                    })
                  );
                },
              });
            }
          }
          if (map.getLayer('ocean-currents-line-layer')) {
            const curHits = map.queryRenderedFeatures(clickBox, { layers: ['ocean-currents-line-layer'] });
            const props = curHits[0]?.properties as Record<string, unknown> | undefined;
            if (props) {
              candidates.push({
                kind: 'ocean-current-line',
                id: String(props.id ?? 'cur'),
                distPx: 8,
                maxRadiusPx: 14,
                payload: () => {
                  clearTransientPopups();
                  setSelectedEvent(null);
                  setSelectedSpacePoint(null);
                  setGlobeContextCard(
                    buildOceanCurrentGlobeContextCard({
                      id: String(props.id ?? 'cur'),
                      name: String(props.name ?? 'Courant marin'),
                      basin: String(props.basin ?? 'Océan'),
                      thermalClass: props.thermalClass === 'cold' ? 'cold' : 'warm',
                      speedMs: Number(props.speedMs ?? 1.0),
                      speedKt: Number(props.speedKt ?? 1.9),
                      tempAnomalyC: Number(props.tempAnomalyC ?? 0),
                      sstC: props.sstC != null && props.sstC !== 'null' ? Number(props.sstC) : null,
                      ekmanBoostMs:
                        props.ekmanBoostMs != null && props.ekmanBoostMs !== 'null'
                          ? Number(props.ekmanBoostMs)
                          : null,
                      liveWindKmh:
                        props.liveWindKmh != null && props.liveWindKmh !== 'null'
                          ? Number(props.liveWindKmh)
                          : null,
                      liveSource: props.liveSource ? String(props.liveSource) : undefined,
                      summary: String(props.summary ?? ''),
                      lat: Number(props.midLat ?? latClick),
                      lon: Number(props.midLon ?? lonClick),
                    })
                  );
                },
              });
            }
          }
        }

        const bestHit = resolveClosestMapClickCandidate(candidates);
        if (bestHit) {
          bestHit.payload();
          return;
        }

        // 3. Space Weather Zones (Auroral Ovals North/South, SAA Radiation Belt, Daylight HF Radio)
        if (showSpaceOnGlobeRef.current) {
          const zoneBox: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const activeAuroraLayers = [
            'aurora-oval-core-layer',
            'aurora-oval-curtain-layer',
            'aurora-oval-outer-layer',
          ].filter((id) => Boolean(map.getLayer(id)));

          let auroraZoneHit: 'aurora-north' | 'aurora-south' | null = null;
          if (activeAuroraLayers.length > 0) {
            const auroraHits = map.queryRenderedFeatures(zoneBox, { layers: activeAuroraLayers });
            if (auroraHits.length > 0) {
              const hemi = String(auroraHits[0]?.properties?.hemisphere ?? (latClick >= 0 ? 'north' : 'south'));
              auroraZoneHit = hemi === 'south' ? 'aurora-south' : 'aurora-north';
            }
          }

          // Geomagnetic latitude band fallback for 3D globe polar fill layers
          if (!auroraZoneHit) {
            const kpNow = spaceWeatherRef.current?.kpIndex ?? 2.0;
            const ovalEdgeLat = Math.max(50, Math.min(72, 67 - kpNow * 2.8));
            if (latClick >= ovalEdgeLat - 4 && latClick <= 84) {
              auroraZoneHit = 'aurora-north';
            } else if (latClick <= -(ovalEdgeLat - 4) && latClick >= -84) {
              auroraZoneHit = 'aurora-south';
            }
          }

          if (auroraZoneHit) {
            clearTransientPopups();
            setSelectedEvent(null);
            setGlobeContextCard(
              buildSpaceZoneGlobeContextCard(
                auroraZoneHit,
                latClick,
                lonClick,
                spaceWeatherRef.current,
                sampledCloudRef.current
              )
            );
            return;
          }

          // SAA Radiation Belt & Sunlit Radio HF Zone
          let spaceZoneKind: 'saa-radiation' | 'daylight-radio' | null = null;
          if (map.getLayer('orbital-space-zones-layer')) {
            const zoneHits = map.queryRenderedFeatures(zoneBox, {
              layers: ['orbital-space-zones-layer'],
            });
            const zKind = String(zoneHits[0]?.properties?.kind ?? '');
            if (zKind === 'saa-radiation') {
              spaceZoneKind = 'saa-radiation';
            } else if (zKind === 'daylight-radio' && map.getZoom() <= 4.4) {
              spaceZoneKind = 'daylight-radio';
            }
          }
          if (!spaceZoneKind && latClick >= -44 && latClick <= -6 && lonClick >= -76 && lonClick <= -8) {
            spaceZoneKind = 'saa-radiation';
          }
          if (spaceZoneKind) {
            clearTransientPopups();
            setSelectedEvent(null);
            setGlobeContextCard(
              buildSpaceZoneGlobeContextCard(
                spaceZoneKind,
                latClick,
                lonClick,
                spaceWeatherRef.current,
                sampledCloudRef.current
              )
            );
            return;
          }
        }
      } catch {
        // ignore transient style query error
      }

      const lat = latClick;
      const lon = lonClick;
      setGlobeContextCard(null);
      setSelectedEvent(null);
      setClickedReading(null);
      setResolvingClick(true);
      setClickedLoc({
        name: `Point ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
        country: 'Coordonnées GPS',
        latitude: lat,
        longitude: lon,
      });

      Promise.allSettled([
        fetchJsonSafe<{ location?: GeoLocation }>(
          `/api/weather/reverse?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
          { fallbackError: 'Géocodage inverse indisponible.' }
        ),
        fetchJsonSafe<PointWeatherReading>(
          `/api/weather/point?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
          { fallbackError: 'Point météo indisponible.' }
        ),
      ])
        .then(([revRes, ptRes]) => {
          if (revRes.status === 'fulfilled' && revRes.value?.location) {
            setClickedLoc(revRes.value.location);
          }
          if (ptRes.status === 'fulfilled' && ptRes.value) {
            setClickedReading(ptRes.value);
          }
        })
        .catch(() => {})
        .finally(() => setResolvingClick(false));
    });

    canvas.style.cursor = 'grab';
    mapRef.current = map;

    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      if (zoomDebounceRef.current) clearTimeout(zoomDebounceRef.current);
      if (scrubDebounceRef.current) clearTimeout(scrubDebounceRef.current);
      if (autoSpinRafRef.current) cancelAnimationFrame(autoSpinRafRef.current);
      stationMarkersRef.current.forEach((m) => m.remove());
      stationMarkersRef.current = [];
      activePopupRef.current?.remove();
      spaceHoverPopupRef.current?.remove();
      userPinMarkerRef.current?.remove();
      clickedMarkerRef.current?.remove();
      focusMarkerRef.current?.remove();
      try {
        map.remove();
      } catch {
        // ignore dispose errors
      }
      mapRef.current = null;
      setMapReady(false);
      clearWxBitmapBuffer(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRetryKey]);

  // Gentle orbital auto-rotation when enabled (throttled cleanly on software WebGL so UI clicks stay instant)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !autoSpin || !isGlobe || guidedTourStepIdx !== null) {
      if (autoSpinRafRef.current) cancelAnimationFrame(autoSpinRafRef.current);
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const softGl = isSoftwareWebGl();
    const minSpinStepMs = softGl ? 950 : 16;
    let lastTs = performance.now();
    const spin = (ts: number) => {
      autoSpinRafRef.current = requestAnimationFrame(spin);
      if (ts - lastTs < minSpinStepMs) return;
      // Never cancel an active user zoom (+/-), wheel zoom, pan, compass reset, or flyTo easing!
      if (map.isMoving() || map.isZooming() || map.isRotating()) {
        lastTs = ts;
        return;
      }
      const dt = Math.min(0.06, (ts - lastTs) / 1000);
      lastTs = ts;
      const c = map.getCenter();
      const speed = map.getZoom() < 4 ? 2.6 : 0.95;
      map.setCenter([c.lng + speed * dt, c.lat]);
    };
    autoSpinRafRef.current = requestAnimationFrame(spin);

    return () => {
      if (autoSpinRafRef.current) cancelAnimationFrame(autoSpinRafRef.current);
    };
  }, [autoSpin, isGlobe, mapReady, guidedTourStepIdx]);

  // Switch between 3D Globe and 2D Mercator projection live
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      map.setProjection({ type: isGlobe ? 'globe' : 'mercator' });
    } catch {
      // ignore transient style projection error
    }
  }, [isGlobe, mapReady]);

  // Isolated Hillshade & 3D Terrain DEM Policy:
  // Hillshade uses HILLSHADE_DEM_SOURCE_ID; 3D terrain uses lazily-added TERRAIN_3D_DEM_SOURCE_ID ONLY in Mercator mode.
  const terrainPolicy = useMemo(
    () =>
      resolveTerrainRenderPolicy({
        isGlobe,
        terrain3D,
        isSoftwareGl: isSoftwareWebGl(),
        zoom: cameraState.zoom,
        tilted3D,
      }),
    [isGlobe, terrain3D, cameraState.zoom, tilted3D]
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      if (terrainPolicy.enableTerrain3d) {
        if (!map.getSource(TERRAIN_3D_DEM_SOURCE_ID)) {
          const { terrain3dSource } = buildIsolatedDemSources(buildSameOriginTileUrl);
          map.addSource(TERRAIN_3D_DEM_SOURCE_ID, terrain3dSource);
        }
        map.setTerrain({
          source: terrainPolicy.terrainSourceId,
          exaggeration: terrainPolicy.terrainExaggeration,
        });
      } else {
        map.setTerrain(null);
      }
      if (map.getLayer('earth-hillshade-layer')) {
        map.setPaintProperty(
          'earth-hillshade-layer',
          'hillshade-exaggeration',
          terrainPolicy.hillshadeExaggeration
        );
      }
    } catch {
      // ignore transient style reload errors
    }
  }, [terrainPolicy, mapReady]);

  // Switch Earth Base Imagery Style + Hybrid Roads & Labels
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    try {
      const cfg = BASE_STYLES[baseStyle];
      const src = map.getSource('base-source') as maplibregl.RasterTileSource | undefined;
      if (src && typeof src.setTiles === 'function') {
        src.setTiles([buildSameOriginTileUrl(cfg.provider)]);
      }

      if (map.getLayer('base-layer')) {
        if (baseStyle === 'dark') {
          map.setPaintProperty('base-layer', 'raster-brightness-max', 0.48);
          map.setPaintProperty('base-layer', 'raster-brightness-min', 0.02);
          map.setPaintProperty('base-layer', 'raster-saturation', -0.65);
          map.setPaintProperty('base-layer', 'raster-contrast', 0.24);
        } else if (baseStyle === 'earth') {
          map.setPaintProperty('base-layer', 'raster-brightness-max', 1);
          map.setPaintProperty('base-layer', 'raster-brightness-min', 0.04);
          map.setPaintProperty('base-layer', 'raster-saturation', 0.16);
          map.setPaintProperty('base-layer', 'raster-contrast', 0.14);
        } else {
          map.setPaintProperty('base-layer', 'raster-brightness-max', 1);
          map.setPaintProperty('base-layer', 'raster-brightness-min', 0);
          map.setPaintProperty('base-layer', 'raster-saturation', 0.05);
          map.setPaintProperty('base-layer', 'raster-contrast', 0.04);
        }
      }

      const showHybrid = baseStyle === 'earth';
      if (map.getLayer('ref-roads-layer')) {
        map.setLayoutProperty('ref-roads-layer', 'visibility', showHybrid ? 'visible' : 'none');
      }
      if (map.getLayer('ref-labels-layer')) {
        map.setLayoutProperty('ref-labels-layer', 'visibility', showHybrid ? 'visible' : 'none');
      }
      if (map.getLayer('earth-hillshade-layer')) {
        map.setLayoutProperty(
          'earth-hillshade-layer',
          'visibility',
          baseStyle === 'earth' || baseStyle === 'topo' ? 'visible' : 'none'
        );
      }
    } catch {
      // ignore transient style reload errors
    }
  }, [baseStyle, mapReady]);

  // Fly smoothly to explicit focusTarget
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    focusMarkerRef.current?.remove();
    focusMarkerRef.current = null;

    if (focusTarget) {
      setAutoSpin(false);
      const targetZoom = Math.max(focusTarget.zoom ?? 6.5, 5.5);
      map.flyTo({
        center: [focusTarget.lon, focusTarget.lat],
        zoom: targetZoom,
        pitch: 42,
        duration: 1400,
      });

      const el = document.createElement('div');
      el.style.width = '20px';
      el.style.height = '20px';
      el.style.borderRadius = '9999px';
      el.style.border = '3px solid #ffffff';
      el.style.background = 'rgba(2, 132, 199, 0.42)';
      el.style.boxShadow = '0 0 0 3px rgba(2, 132, 199, 0.45)';

      focusMarkerRef.current = new maplibregl.Marker({ element: el, opacityWhenCovered: '0' })
        .setLngLat([focusTarget.lon, focusTarget.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 14 }).setHTML(
            `<div style="font-size:12px;"><strong>${escapeHtml(focusTarget.label || 'Point ciblé')}</strong><br/><span style="font-family:JetBrains Mono,monospace;">${focusTarget.lat.toFixed(2)}°, ${focusTarget.lon.toFixed(2)}°</span></div>`
          )
        )
        .addTo(map);
      focusMarkerRef.current.togglePopup();
    }
  }, [focusTarget, mapReady]);

  // Pin active saved user location
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    userPinMarkerRef.current?.remove();
    userPinMarkerRef.current = null;
    if (!location) return;

    const el = document.createElement('div');
    el.style.width = '14px';
    el.style.height = '14px';
    el.style.borderRadius = '9999px';
    el.style.background = '#0284c7';
    el.style.border = '2.5px solid #ffffff';
    el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.45)';

    userPinMarkerRef.current = new maplibregl.Marker({ element: el, opacityWhenCovered: '0' })
      .setLngLat([location.longitude, location.latitude])
      .setPopup(
        new maplibregl.Popup({ offset: 12 }).setHTML(
          `<div style="font-size:12px;"><strong>${escapeHtml(location.name)}</strong><br/><span style="font-family:JetBrains Mono,monospace;">${location.latitude.toFixed(3)}°, ${location.longitude.toFixed(3)}°</span></div>`
        )
      )
      .addTo(map);
  }, [location, mapReady]);

  // Pin clicked GPS point
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    clickedMarkerRef.current?.remove();
    clickedMarkerRef.current = null;
    if (!clickedLoc) return;

    const el = document.createElement('div');
    el.style.width = '14px';
    el.style.height = '14px';
    el.style.borderRadius = '9999px';
    el.style.background = '#ea580c';
    el.style.border = '2px solid #ffffff';
    el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.45)';

    clickedMarkerRef.current = new maplibregl.Marker({ element: el, opacityWhenCovered: '0' })
      .setLngLat([clickedLoc.longitude, clickedLoc.latitude])
      .addTo(map);
  }, [clickedLoc, mapReady]);

  // Fetch exact published GeoMet forecast timestamps for every currently active WMS layer
  const activeGeometWmsLayers = useMemo(() => {
    const list: string[] = [];
    for (const k of activeCoreKeys) {
      const wms = GEOMET_WMS_LAYERS[k]?.wmsLayer;
      if (wms) list.push(wms);
    }
    if (isGeometExtraLayer(extraOverlay)) {
      const wms = GEOMET_WMS_LAYERS[extraOverlay]?.wmsLayer;
      if (wms) list.push(wms);
    }
    return list;
  }, [activeCoreKeys, extraOverlay]);

  useEffect(() => {
    let active = true;
    for (const wmsLayer of activeGeometWmsLayers) {
      if (geometTimesMap[wmsLayer]) continue;
      fetchJsonSafe<{ times?: string[]; stepHours?: number }>(
        `/api/weather/geomet-times?layer=${encodeURIComponent(wmsLayer)}`,
        { fallbackError: 'Horaires GeoMet indisponibles.' }
      )
        .then((data) => {
          if (!active || !data || !Array.isArray(data.times) || data.times.length === 0) return;
          setGeometTimesMap((prev) => ({
            ...prev,
            [wmsLayer]: { times: data.times!, stepHours: data.stepHours ?? 3 },
          }));
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [activeGeometWmsLayers, geometTimesMap]);

  // Active frames for RainViewer live radar/IR
  const activeRadarFrames =
    extraOverlay === 'satellite'
      ? radarData?.satelliteFrames ?? []
      : radarData?.radarFrames ?? [];
  const safeRadarIdx =
    activeRadarFrames.length > 0 ? Math.min(radarFrameIndex, activeRadarFrames.length - 1) : 0;
  const currentRadarFrame = activeRadarFrames[safeRadarIdx];

  // Unified lockstep 1-hour timeline across every meteorological and orbital layer.
  const unifiedTimelineMeta = useMemo(() => {
    if (globalGrid && globalGrid.times.length > 1) {
      const normalized = globalGrid.times.map((t) => (t.endsWith('Z') ? t : `${t}:00Z`));
      // Guarantee strict 1h increments even if an upstream cache returns coarser spacing
      const t0 = new Date(normalized[0]).getTime();
      const t1 = new Date(normalized[1]).getTime();
      const diffHours =
        Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0
          ? Math.max(1, Math.round((t1 - t0) / 3600_000))
          : 1;
      if (diffHours === 1) {
        return { times: normalized, stepHours: 1 };
      }
      const expanded: string[] = [];
      const tEnd = new Date(normalized[normalized.length - 1]).getTime();
      for (let t = t0; t <= tEnd + 1000 && expanded.length < 120; t += 3600_000) {
        expanded.push(new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z'));
      }
      return { times: expanded.length > 1 ? expanded : normalized, stepHours: 1 };
    }
    return buildUnifiedForecastTimeline(
      geometTimesMap,
      activeGeometWmsLayers,
      fallbackTimeline,
      autoTimeSync
    );
  }, [
    globalGrid,
    geometTimesMap,
    activeGeometWmsLayers,
    fallbackTimeline,
    autoTimeSync,
  ]);

  const continuousTimeline = unifiedTimelineMeta.times;
  const activeStepHours = unifiedTimelineMeta.stepHours;

  const forecastStepsCount = continuousTimeline.length;
  const safeForecastStep =
    forecastStepsCount > 0 ? Math.min(forecastStep, forecastStepsCount - 1) : 0;
  const safeCommittedStep =
    forecastStepsCount > 0 ? Math.min(committedForecastStep, forecastStepsCount - 1) : 0;
  const previewForecastIsoUtc = continuousTimeline[safeForecastStep];
  const committedForecastIsoUtc = continuousTimeline[safeCommittedStep];
  const baseForecastIsoUtc = continuousTimeline[0];

  // Refresh real-world live clock every 30s so step 0 ("Direct") matches real sunrise/sunset to the exact minute
  useEffect(() => {
    const id = setInterval(() => setLiveNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Invariant to `playing` so pausing at ANY sub-hour freezes sun, clouds, and data with ZERO jump!
  const referenceTimeMs = useMemo(() => {
    if (safeCommittedStep === 0 && subStepFrac < 0.001) {
      return liveNowMs;
    }
    const parsed = committedForecastIsoUtc ? Date.parse(committedForecastIsoUtc) : NaN;
    const base = Number.isFinite(parsed) ? parsed : liveNowMs;
    return base + subStepFrac * 3_600_000;
  }, [committedForecastIsoUtc, subStepFrac, safeCommittedStep, liveNowMs]);

  const committedHourRefMs = useMemo(() => {
    if (safeCommittedStep === 0) return liveNowMs;
    const parsed = committedForecastIsoUtc ? Date.parse(committedForecastIsoUtc) : NaN;
    return Number.isFinite(parsed) ? parsed : liveNowMs;
  }, [committedForecastIsoUtc, safeCommittedStep, liveNowMs]);

  const forecastHourOffset = useMemo(() => {
    if (safeCommittedStep === 0 && subStepFrac < 0.001) return 0;
    const baseMs = baseForecastIsoUtc ? Date.parse(baseForecastIsoUtc) : NaN;
    if (Number.isFinite(baseMs) && Number.isFinite(referenceTimeMs)) {
      return Math.max(0, (referenceTimeMs - baseMs) / 3_600_000);
    }
    return safeCommittedStep + subStepFrac;
  }, [baseForecastIsoUtc, referenceTimeMs, safeCommittedStep, subStepFrac]);

  const committedForecastHourOffset = useMemo(() => {
    if (safeCommittedStep === 0) return 0;
    const baseMs = baseForecastIsoUtc ? Date.parse(baseForecastIsoUtc) : NaN;
    if (Number.isFinite(baseMs) && Number.isFinite(committedHourRefMs)) {
      return Math.max(0, (committedHourRefMs - baseMs) / 3_600_000);
    }
    return safeCommittedStep;
  }, [baseForecastIsoUtc, committedHourRefMs, safeCommittedStep]);

  // Matching grid step index for globalGrid / regionalGrid (keeps numeric layers & wind arrows in 100% lockstep!)
  const committedGridStepIdx = useMemo(() => {
    if (!globalGrid) return safeCommittedStep;
    return resolveClosestStepIndex(committedForecastIsoUtc, globalGrid.times);
  }, [globalGrid, committedForecastIsoUtc, safeCommittedStep]);

  // Continuous fractional grid step index for silky sub-hour interpolation during forecast playback (0 drift when paused!)
  const smoothGridStepIdx = useMemo(() => {
    const maxStep = globalGrid ? Math.max(0, globalGrid.times.length - 1) : Math.max(0, forecastStepsCount - 1);
    return Math.min(maxStep, committedGridStepIdx + subStepFrac);
  }, [globalGrid, forecastStepsCount, committedGridStepIdx, subStepFrac]);

  // Compute fixed global color scales (invariant to zoom/pan -> ZERO tile churn on zoom!)
  const dynamicScales = useMemo<Record<CoreOverlayKey, DynamicColorScale>>(() => {
    const out = {} as Record<CoreOverlayKey, DynamicColorScale>;
    for (const key of CORE_OVERLAY_ORDER) {
      const superposed = key === 'wind' && isWindSuperposed;
      out[key] = computeViewportColorScale(
        key,
        colorScaleMode,
        null,
        null,
        null,
        null,
        null,
        unit,
        superposed,
        2
      );
    }
    return out;
  }, [colorScaleMode, unit, isWindSuperposed]);

  // Live synoptic analysis: compute ONLY when Zone Analysis drawer is open (eliminates zoom-end stall!)
  const zoneAnalysis = useMemo(() => {
    if (!zoneAnalysisOpen) return null;
    return analyzeViewportAtmosphere(
      globalGrid,
      regionalGrid,
      committedGridStepIdx,
      viewportBounds,
      cameraState.zoom,
      unit
    );
  }, [zoneAnalysisOpen, globalGrid, regionalGrid, committedGridStepIdx, viewportBounds, cameraState.zoom, unit]);

  // Commit slider step smoothly (debounced while dragging, instant on buttons / mouseup / playback)
  const jumpForecastStep = useCallback(
    (nextIdx: number, immediate = true) => {
      const clamped = Math.max(0, Math.min(Math.max(0, forecastStepsCount - 1), nextIdx));
      setSubStepFrac(0);
      setForecastStep(clamped);
      if (scrubDebounceRef.current) {
        clearTimeout(scrubDebounceRef.current);
        scrubDebounceRef.current = null;
      }
      if (immediate) {
        setCommittedForecastStep(clamped);
      } else {
        scrubDebounceRef.current = setTimeout(() => {
          setCommittedForecastStep(clamped);
          scrubDebounceRef.current = null;
        }, 140);
      }
    },
    [forecastStepsCount]
  );

  // Legacy 2D Wind Dash Fallback (only runs when GPU volumetric-wind-3d shader is unavailable)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !activeCoreOverlays.wind || !liveSpaceAnim || wind3dShaderReady) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const softGl = isSoftwareWebGl();
    const stepMs = softGl ? 900 : 75;
    const dashFrames = buildSmoothWindDashFrames(32);
    let frame = 0;
    let rafId = 0;
    let lastTick = 0;

    const tick = (ts: number) => {
      rafId = requestAnimationFrame(tick);
      if (isUserInteractingRef.current || document.hidden) return;
      if (ts - lastTick >= stepMs) {
        lastTick = ts;
        frame = (frame + 1) % dashFrames.length;
        try {
          if (map.getLayer('wind-arrows-flow')) {
            map.setPaintProperty('wind-arrows-flow', 'line-dasharray', dashFrames[frame]);
          }
        } catch {
          // ignore if map disposed
        }
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [mapReady, activeCoreOverlays.wind, liveSpaceAnim, wind3dShaderReady]);

  // Continuous Sub-Hour + Frame-Synchronized Smooth Playback:
  // Glides subStepFrac smoothly (0 -> 1) between forecast hours so clouds, wind, terminator, ISS,
  // asteroids, tides, ocean currents, and weather fields ALL move fluidly in lockstep,
  // while waiting cleanly for real GeoMet cloud tiles to commit so clouds NEVER freeze!
  useEffect(() => {
    // CRITICAL: Never reset subStepFrac on Pause — keep the exact sub-hour instant frozen!
    if (!playing) {
      return;
    }

    if (transportMode === 'forecast') {
      if (forecastStepsCount <= 1) return;
      const softGl = isSoftwareWebGl();
      const stepDurationMs = Math.max(
        softGl ? 680 : 420,
        Math.round((activeCoreOverlays.clouds ? 980 : 720) / playbackSpeed)
      );
      // Resume seamlessly from the exact paused sub-hour fraction!
      let startMs = performance.now() - subStepFracRef.current * stepDurationMs;
      let lastFracEmit = 0;
      let liveFrac = subStepFracRef.current;
      let advancedToNext = false;
      let rafId = 0;
      let waitingSince = 0;

      const tickForecast = (ts: number) => {
        rafId = requestAnimationFrame(tickForecast);
        if (document.hidden) {
          startMs = ts - subStepFracRef.current * stepDurationMs;
          return;
        }
        const elapsed = ts - startMs;
        const frac = Math.min(0.99, Math.max(0, elapsed / stepDurationMs));
        liveFrac = frac;

        // Drive continuous 60fps cloud dual-phase flow & solar lighting directly on the GPU
        // so cloud advection glides smoothly like real satellite imagery instead of stepping.
        const liveRefMs = committedHourRefMs + frac * 3_600_000;
        const liveSunVec = computeSubsolarUnitSphereVec(liveRefMs);
        volumetricStateRef.current.forecastHourOffset = committedForecastHourOffset + frac;
        volumetricStateRef.current.sunVec = liveSunVec;
        earthLightingStateRef.current.sunVec = liveSunVec;
        mapRef.current?.triggerRepaint();

        // Emit sub-hour fractional ticks (~10 Hz on GPU, ~4 Hz on softGl) so packed Open-Meteo
        // atmospheric fields continuously blend between consecutive forecast hours.
        const emitInterval = softGl ? 240 : 95;
        if (ts - lastFracEmit >= emitInterval) {
          lastFracEmit = ts;
          const steps = softGl ? 4 : 10;
          const quantized = Math.round(frac * steps) / steps;
          setSubStepFrac((prev) => (prev === quantized ? prev : quantized));
        }

        if (elapsed >= stepDurationMs) {
          // Wait briefly if a remote GeoMet swap is actively downloading (up to 1.8s failsafe)
          if (pendingSwapsRef.current.size > 0 && bufferedAheadSteps === 0) {
            if (!waitingSince) waitingSince = ts;
            if (ts - waitingSince < 1800) return;
          }
          waitingSince = 0;
          advancedToNext = true;
          const nextIdx = (safeCommittedStep + 1) % forecastStepsCount;
          setSubStepFrac(0);
          setForecastStep(nextIdx);
          setCommittedForecastStep(nextIdx);
          cancelAnimationFrame(rafId);
        }
      };

      rafId = requestAnimationFrame(tickForecast);
      return () => {
        cancelAnimationFrame(rafId);
        // Freeze the exact sub-hour instant when the user clicks Pause (100% Pause-invariant!)
        if (!advancedToNext && liveFrac > 0.001) {
          const exactFrozen = Number(liveFrac.toFixed(3));
          subStepFracRef.current = exactFrozen;
          setSubStepFrac(exactFrozen);
        }
      };
    }

    if (transportMode === 'nasa') {
      const timer = setTimeout(() => {
        setNasaDayOffset((prev) => (prev <= 1 ? 7 : prev - 1));
      }, Math.max(550, Math.round(1350 / playbackSpeed)));
      return () => clearTimeout(timer);
    }

    if (activeRadarFrames.length <= 1) return;
    const dwellMs = Math.max(180, Math.round(520 / playbackSpeed));
    const timer = setTimeout(() => {
      setRadarFrameIndex((prev) => (prev + 1) % activeRadarFrames.length);
    }, dwellMs);
    return () => clearTimeout(timer);
  }, [
    playing,
    bufferedAheadSteps,
    playbackSpeed,
    transportMode,
    forecastStepsCount,
    safeCommittedStep,
    committedHourRefMs,
    committedForecastHourOffset,
    activeRadarFrames.length,
    activeCoreOverlays.clouds,
  ]);

  // Helper: zero-flicker atomic double-buffered raster slot updater
  // Keeps the active buffer 100% opaque until the preloading buffer genuinely finishes decoding tiles,
  // then swaps both buffers synchronously on the same frame with zero opacity dip or blank flash.
  const syncDoubleBufferedSlot = useCallback(
    (
      map: maplibregl.Map,
      slotKey: string,
      prefix: string,
      nextTileUrl: string | null,
      targetOpacity: number
    ): (() => void) => {
      const slot = slotBuffersRef.current[slotKey];
      const layer0 = `${prefix}-layer-0`;
      const layer1 = `${prefix}-layer-1`;

      if (!nextTileUrl) {
        slot.swapToken += 1;
        slot.lastUrl = '';
        pendingSwapsRef.current.delete(slotKey);
        setFrameLoading(pendingSwapsRef.current.size > 0);
        try {
          if (map.getLayer(layer0)) {
            map.setPaintProperty(layer0, 'raster-opacity', 0);
            map.setLayoutProperty(layer0, 'visibility', 'none');
          }
          if (map.getLayer(layer1)) {
            map.setPaintProperty(layer1, 'raster-opacity', 0);
            map.setLayoutProperty(layer1, 'visibility', 'none');
          }
        } catch {
          // ignore if map disposed
        }
        return () => {};
      }

      if (nextTileUrl === slot.lastUrl) {
        // Keep current visible buffer opacity synced without interrupting any in-flight swap!
        const curLayer = `${prefix}-layer-${slot.activeBuf}`;
        const otherLayer = `${prefix}-layer-${slot.activeBuf === 0 ? 1 : 0}`;
        try {
          if (map.getLayer(curLayer)) {
            map.setLayoutProperty(curLayer, 'visibility', 'visible');
            map.setPaintProperty(curLayer, 'raster-opacity', targetOpacity);
          }
          if (map.getLayer(otherLayer) && !pendingSwapsRef.current.has(slotKey)) {
            map.setPaintProperty(otherLayer, 'raster-opacity', 0);
          }
        } catch {
          // ignore if map disposed
        }
        return () => {};
      }

      slot.lastUrl = nextTileUrl;
      const curBuf = slot.activeBuf;
      const nextBuf: 0 | 1 = curBuf === 0 ? 1 : 0;
      const curLayerId = `${prefix}-layer-${curBuf}`;
      const nextLayerId = `${prefix}-layer-${nextBuf}`;
      const nextSourceId = `${prefix}-source-${nextBuf}`;

      let nextSrc: maplibregl.RasterTileSource | undefined;
      try {
        nextSrc = map.getSource(nextSourceId) as maplibregl.RasterTileSource | undefined;
      } catch {
        return () => {};
      }
      if (!nextSrc || typeof nextSrc.setTiles !== 'function') return () => {};

      const token = ++slot.swapToken;
      const swapStartedAt = performance.now();
      const isRemoteWms = nextTileUrl.startsWith('/api/weather/wms-tile');
      const timing = getDoubleBufferSwapTiming(isRemoteWms);
      pendingSwapsRef.current.add(slotKey);
      setFrameLoading(true);

      try {
        if (map.getLayer(curLayerId)) map.setLayoutProperty(curLayerId, 'visibility', 'visible');
        if (map.getLayer(nextLayerId)) {
          map.setLayoutProperty(nextLayerId, 'visibility', 'visible');
          // Preload at < 1/255 opacity: completely invisible in 8-bit framebuffer yet triggers MapLibre tile fetch
          map.setPaintProperty(nextLayerId, 'raster-opacity', timing.preloadOpacity);
        }
      } catch {
        // ignore
      }

      let finished = false;
      let sawTileEvent = false;
      let softTimer: ReturnType<typeof setTimeout> | null = null;
      let hardTimer: ReturnType<typeof setTimeout> | null = null;

      const clearTimers = () => {
        if (softTimer !== null) {
          clearTimeout(softTimer);
          softTimer = null;
        }
        if (hardTimer !== null) {
          clearTimeout(hardTimer);
          hardTimer = null;
        }
      };

      const commitSwap = () => {
        if (finished || token !== slot.swapToken) return;
        finished = true;
        map.off('sourcedata', onSourceData);
        clearTimers();
        try {
          if (map.getLayer(nextLayerId)) {
            map.setPaintProperty(nextLayerId, 'raster-opacity', targetOpacity);
          }
          if (map.getLayer(curLayerId)) {
            map.setPaintProperty(curLayerId, 'raster-opacity', 0);
          }
          slot.activeBuf = nextBuf;
        } catch {
          // ignore if map unmounted
        }
        pendingSwapsRef.current.delete(slotKey);
        setFrameLoading(pendingSwapsRef.current.size > 0);
      };

      const onSourceData = (ev: maplibregl.MapSourceDataEvent) => {
        if (ev.sourceId !== nextSourceId) return;
        if (ev.tile) sawTileEvent = true;
        const elapsedMs = performance.now() - swapStartedAt;
        if (
          shouldCommitDoubleBufferSwap({
            isSourceLoaded: Boolean(ev.isSourceLoaded),
            sawTileEvent,
            elapsedMs,
            isRemoteWms,
          })
        ) {
          commitSwap();
        }
      };

      map.on('sourcedata', onSourceData);
      try {
        nextSrc.setTiles([nextTileUrl]);
      } catch {
        commitSwap();
      }
      // Two-stage safety timeout: soft check only commits if tiles actually arrived/loaded;
      // hard cap guarantees remote WMS stalls never freeze playback.
      softTimer = setTimeout(() => {
        if (finished || token !== slot.swapToken) return;
        let loadedNow = false;
        try {
          loadedNow = Boolean(map.isSourceLoaded(nextSourceId));
        } catch {
          loadedNow = true;
        }
        if (shouldCommitOnSoftTimeout(loadedNow, sawTileEvent)) {
          commitSwap();
        }
      }, timing.softCommitTimeoutMs);
      hardTimer = setTimeout(commitSwap, timing.hardCommitTimeoutMs);

      // CRITICAL: Do NOT cancel an in-flight swap when unrelated React deps re-trigger this effect!
      // Only a newer swap (token !== slot.swapToken) supersedes this listener.
      return () => {
        if (token !== slot.swapToken) {
          map.off('sourcedata', onSourceData);
          clearTimers();
        }
      };
    },
    []
  );

  // Always use our reliable, zero-outage, real-data Open-Meteo GPU wxgrid:// engine for ALL core layers
  // (temperature, precipitation, wind, AND photorealistic solar-lit clouds) whenever globalGrid is ready!
  const shouldUseDynamicWxGrid = useCallback(
    (_key: CoreOverlayKey): boolean => {
      return Boolean(globalGrid);
    },
    [globalGrid]
  );

  // Quantize cloud raster lighting to 30-min buckets tied to committedHourRefMs so raster tiles
  // update cleanly per hour (zero mid-hour flicker, zero change on Pause) while GPU shaders glide sub-hourly!
  const cloudSunBucket = Math.round(committedHourRefMs / 1_800_000);

  // Fetch real-time global geostationary satellite timestamps (SSEC/NOAA GOES-19 + GOES-18 + Meteosat + Himawari + CMORPH2)
  // and build the 1024x1024 GeoColor GPU cloud atlas so Nuages, Satellite IR, Pluie & Pluie Satellite match in real time!
  useEffect(() => {
    let cancelled = false;

    const loadLiveSatellite = async () => {
      try {
        const times = await fetchJsonSafe<SatelliteTimesResponse>('/api/weather/satellite-times');
        if (cancelled) return;
        setSatelliteTimes(times);

        const atlas = await fetchGlobalSatelliteCloudAtlas(times, 2);
        if (cancelled || !atlas) return;
        setSatelliteAtlas(atlas);
        volumetricStateRef.current.satAtlas = atlas;
        volumetricStateRef.current.satAtlasVersion =
          (volumetricStateRef.current.satAtlasVersion ?? 0) + 1;
        mapRef.current?.triggerRepaint();
      } catch {
        // Keep seamless Open-Meteo forecast cloud fallback if satellite upstream is momentarily unavailable
      }
    };

    void loadLiveSatellite();
    const timer = window.setInterval(() => {
      void loadLiveSatellite();
    }, 15 * 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Sync ALL 4 core superposable overlays in atomic lockstep
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const cleanups: Array<() => void> = [];
    let showLiveSatPrecip = false;

    for (const key of CORE_OVERLAY_ORDER) {
      const enabled = activeCoreOverlays[key];
      let tileUrl: string | null = null;

      if (enabled) {
        if (key === 'wind' && (isWindSuperposed || activeCoreOverlays.clouds)) {
          // When Wind is superposed over Clouds or Temperature, render PURE curved WebGL streamlines with ZERO background smear
          tileUrl = null;
        } else if (
          key === 'clouds' &&
          volumetricCloudShaderReady &&
          (Boolean(globalGrid) || Boolean(satelliteAtlas))
        ) {
          // Unified full-sphere 60fps WebGL2 GeoColor satellite + forecast volumetric cloud shader (+90°N to -90°S)
          tileUrl = null;
        } else if (
          key === 'precipitation' &&
          committedGridStepIdx === 0 &&
          Boolean(satelliteTimes?.latestPrecipTime) &&
          cameraState.zoom < 7.5
        ) {
          // At Direct (t = 0h), drive Précipitations from the EXACT SAME live NOAA CMORPH2 satellite feed
          // as Pluie Satellite so rain bands match both Pluie Satellite AND real satellite storm clouds!
          showLiveSatPrecip = true;
          tileUrl = null;
        } else if (shouldUseDynamicWxGrid(key)) {
          const scale = dynamicScales[key];
          const pattern = getVisualPatternForLayer(key, activeCoreKeys.length > 1);
          wxChannelStore.set(key, {
            layer: key,
            globalGrid,
            regionalGrid,
            stops: scale.stops,
            rangeKey: scale.rangeKey,
            stepIdx: committedGridStepIdx,
            pattern,
            referenceTimeMs: committedHourRefMs,
            forecastHourOffset: committedForecastHourOffset,
          });
          const cloudTimeSig = key === 'clouds' ? `&sun=${cloudSunBucket}` : '';
          tileUrl = `wxgrid://tile/${key}/{z}/{x}/{y}?s=${committedGridStepIdx}&px=${wxTileBudget.tileSize}&p=${pattern}&k=${encodeURIComponent(
            scale.rangeKey
          )}${cloudTimeSig}&r=${
            regionalGrid
              ? `${regionalGrid.centerLat.toFixed(2)}_${regionalGrid.centerLon.toFixed(2)}_${regionalGrid.spanDeg.toFixed(2)}`
              : 'g'
          }`;
        } else {
          // Real 15 km ECCC GeoMet meteorological tiles fallback while globalGrid boots
          const geo = GEOMET_WMS_LAYERS[key]!;
          const layerTimes = geometTimesMap[geo.wmsLayer]?.times;
          const resolvedIso = resolveLayerTimestamp(
            committedForecastIsoUtc,
            layerTimes ?? [],
            autoTimeSync
          );
          const geoTileSize = isSoftwareWebGl() ? 256 : 512;
          tileUrl = buildCachedGeometProxyTileUrl(geo.wmsLayer, resolvedIso, geoTileSize, geo.style);
        }
      }

      cleanups.push(
        syncDoubleBufferedSlot(map, key, `overlay-${key}`, tileUrl, overlayOpacities[key])
      );
    }

    // Update dedicated live NOAA CMORPH2 satellite precipitation layer (maxzoom 7, overzooms smoothly)
    const satPrecipSrc = map.getSource('sat-precip-source') as
      | (maplibregl.RasterTileSource & { setTiles?: (tiles: string[]) => void })
      | undefined;
    if (satPrecipSrc && map.getLayer('sat-precip-layer')) {
      if (showLiveSatPrecip && satelliteTimes?.latestPrecipTime) {
        const satUrl = buildSatelliteTileUrl(
          'c2accum1hr',
          '{z}',
          '{x}',
          '{y}',
          satelliteTimes.latestPrecipTime
        );
        if (satSourceUrlRef.current.precip !== satUrl) {
          satPrecipSrc.setTiles?.([satUrl]);
          satSourceUrlRef.current.precip = satUrl;
        }
        map.setLayoutProperty('sat-precip-layer', 'visibility', 'visible');
        map.setPaintProperty('sat-precip-layer', 'raster-opacity', overlayOpacities.precipitation);
      } else {
        map.setLayoutProperty('sat-precip-layer', 'visibility', 'none');
        map.setPaintProperty('sat-precip-layer', 'raster-opacity', 0);
      }
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [
    mapReady,
    activeCoreOverlays,
    activeCoreKeys.length,
    isWindSuperposed,
    overlayOpacities,
    committedForecastIsoUtc,
    committedGridStepIdx,
    cloudSunBucket,
    committedHourRefMs,
    committedForecastHourOffset,
    autoTimeSync,
    geometTimesMap,
    globalGrid,
    regionalGrid,
    dynamicScales,
    shouldUseDynamicWxGrid,
    syncDoubleBufferedSlot,
    wxTileBudget.tileSize,
    volumetricCloudShaderReady,
    satelliteTimes?.latestPrecipTime,
    satelliteAtlas,
    cameraState.zoom,
  ]);

  // Pack live global + regional meteorological data with real semi-Lagrangian wind advection
  // into dual high-resolution GPU RGBA textures (clouds/pressure/density/energy + windU/windV/precip/thickness)
  useEffect(() => {
    const softGl = isSoftwareWebGl();
    const packed = packAtmosphericDataTexture(
      globalGrid,
      regionalGrid,
      smoothGridStepIdx,
      softGl ? 180 : 360,
      softGl ? 90 : 180
    );
    volumetricStateRef.current.textureData = packed;
    volumetricStateRef.current.textureVersion += 1;
    mapRef.current?.triggerRepaint();
  }, [globalGrid, regionalGrid, smoothGridStepIdx]);

  // Build & upload GPU 60fps RK2 aerodynamic wind streamlines (planetary + regional HD blend)
  // NOTE: Synced to committedGridStepIdx so playback stays snappy and Pause freezes identically!
  useEffect(() => {
    const ws = wind3dStateRef.current;
    const enabled = activeCoreOverlays.wind && Boolean(globalGrid);
    ws.enabled = enabled;
    const oceanOverlap = showOceanLayer && showOceanCurrents;
    ws.opacity = Math.max(
      0.26,
      Math.min(1, overlayOpacities.wind * (oceanOverlap ? 1.12 : 1.35))
    );
    if (enabled && globalGrid) {
      ws.geometry = buildWind3dStreamlineGeometry(
        globalGrid,
        regionalGrid,
        committedGridStepIdx,
        isSoftwareWebGl()
      );
      ws.geometryVersion += 1;
    } else {
      ws.geometry = null;
      ws.geometryVersion += 1;
    }
    mapRef.current?.triggerRepaint();
  }, [
    activeCoreOverlays.wind,
    overlayOpacities.wind,
    showOceanLayer,
    showOceanCurrents,
    globalGrid,
    regionalGrid,
    committedGridStepIdx,
  ]);

  const anySpaceCategoryActive = useMemo(
    () => hasAnySpaceCategoryActive(spaceCategories),
    [spaceCategories]
  );

  // Full per-event spatial filter catalog (every asteroid, ISS, bolide, meteor shower, aurora, solar wind, magnetosphere, SAA, zenith)
  const spaceEventCatalog = useMemo<SpaceEventFilterItem[]>(() => {
    const subsolar = computeSubsolarPoint(referenceTimeMs);
    return buildSpaceEventFilterCatalog(spaceWeather, subsolar, referenceTimeMs);
  }, [spaceWeather, referenceTimeMs]);

  const enabledSpaceEventCount = useMemo(
    () =>
      spaceEventCatalog.filter(
        (item) => spaceCategories[item.category] && !disabledSpaceEventIds.has(item.id)
      ).length,
    [spaceEventCatalog, spaceCategories, disabledSpaceEventIds]
  );

  // Sync live solar vector across Earth Day/Night + City Lights shader AND Volumetric Clouds + Atmosphere!
  // NOTE: `zoom` updates directly inside `map.on('move')` without React latency!
  useEffect(() => {
    const sunVec = computeSubsolarUnitSphereVec(referenceTimeMs);
    const el = earthLightingStateRef.current;
    el.sunVec = sunVec;
    el.enabled = showDayNight;

    const st = volumetricStateRef.current;
    st.sunVec = sunVec;
    st.forecastHourOffset = forecastHourOffset;
    st.cloudEnabled = activeCoreOverlays.clouds;
    st.cloudOpacity = overlayOpacities.clouds;
    // Full-sphere 3D volumetric cloud shader handles all zooms seamlessly whenever WebGL2 + (globalGrid or satelliteAtlas) are active
    st.hasRealCloudTiles = !(volumetricCloudShaderReady && (Boolean(globalGrid) || Boolean(satelliteAtlas)));
    st.depthEnabled = showAtmosphericDepth;
    st.depthOpacity = atmosphericDepthOpacity;
    st.liveAnimations = liveSpaceAnim;
    mapRef.current?.triggerRepaint();
  }, [
    referenceTimeMs,
    forecastHourOffset,
    showDayNight,
    activeCoreOverlays.clouds,
    overlayOpacities.clouds,
    globalGrid,
    satelliteAtlas,
    volumetricCloudShaderReady,
    showAtmosphericDepth,
    atmosphericDepthOpacity,
    liveSpaceAnim,
  ]);

  // Build & upload elevated 3D WebGL2 geometry for planet-anchored solar wind particles,
  // magnetosphere dipole arcs, true inertial Keplerian asteroid flyby trajectories + live 3D markers & anchors,
  // 51.64° ISS orbit, dramatic 3D bolide atmospheric entry trajectories, bow shock, and polar auroral curtains
  // NOTE: Never rebuild on zoom! `sp.zoom` updates live in `map.on('move')` with ZERO main-thread stall!
  useEffect(() => {
    const sp = space3dStateRef.current;
    const enabled = isGlobe && showSpaceOnGlobe && anySpaceCategoryActive;
    sp.enabled = enabled;
    if (enabled) {
      const subsolar = computeSubsolarPoint(referenceTimeMs);
      const geom = buildSpace3dGeometry(
        spaceWeather,
        subsolar,
        spaceCategories,
        isSoftwareWebGl(),
        disabledSpaceEventIds,
        referenceTimeMs
      );
      sp.geometry = geom;
      sp.geometryVersion += 1;
      setSpace3dAnchors(geom.anchors);
    } else {
      sp.geometry = {
        vertices: new Float32Array(0),
        vertexCount: 0,
        segmentCount: 0,
        solarStreams: [],
        objectMarkers: new Float32Array(0),
        objectMarkerCount: 0,
        anchors: [],
      };
      sp.geometryVersion += 1;
      setSpace3dAnchors([]);
    }
    mapRef.current?.triggerRepaint();
  }, [
    isGlobe,
    showSpaceOnGlobe,
    anySpaceCategoryActive,
    spaceCategories,
    disabledSpaceEventIds,
    spaceWeather,
    referenceTimeMs,
  ]);

  // Dynamically build & upload real curved NASA CNEOS 3D atmospheric entry trajectory ONLY when hovering/selecting a bolide
  const activeBolideId = useMemo(() => {
    if (hoveredBolideId) return hoveredBolideId;
    if (selectedSpacePoint?.kind === 'fireball') {
      return selectedSpacePoint.id.replace(/^bolide-/, '');
    }
    return null;
  }, [hoveredBolideId, selectedSpacePoint]);

  useEffect(() => {
    const sp = space3dStateRef.current;
    const canShow = isGlobe && showSpaceOnGlobe && spaceCategories.bolides && Boolean(activeBolideId);
    if (canShow && activeBolideId) {
      const fb = (spaceWeather?.fireballs ?? []).find((item) => item.id === activeBolideId);
      sp.hoveredBolide = fb ? buildHoveredBolide3dGeometry(fb) : null;
    } else {
      sp.hoveredBolide = null;
    }
    sp.hoveredBolideVersion = (sp.hoveredBolideVersion ?? 0) + 1;
    mapRef.current?.triggerRepaint();
  }, [activeBolideId, spaceWeather, isGlobe, showSpaceOnGlobe, spaceCategories.bolides]);

  // High-FPS Real-Time GPU Wind Streamlines + 3D Space Solar Wind + Ocean Currents + On-Demand Hazard/Rogue Waves Driver
  // NOTE: Volumetric clouds are strictly locked to `forecastHourOffset` and NEVER driven by this wall-clock loop!
  useEffect(() => {
    const map = mapRef.current;
    const needsPrecipVectorFlow =
      activeCoreOverlays.precipitation && showPrecipVectors && precipVectorCount > 0;
    const needsRogueWaveAnim = showOceanLayer && showRogueWaves && Boolean(rogueWaveTrigger);
    const needsOceanAnim = (showOceanLayer && showOceanCurrents) || needsRogueWaveAnim;
    const needsOcean3d =
      showOceanLayer && showOceanCurrents && oceanCurrents3dShaderReady && liveSpaceAnim;
    // Secondary hazard waves (cyclone, volcano, storm, flood, wildfire, etc.) ONLY animate on explicit "Jouer l'onde" click!
    const needsHazardShockwaves = showEvents && Boolean(secondaryHazardWaveTrigger);
    if (
      !map ||
      !mapReady ||
      (!liveSpaceAnim && !activeBolideId && !needsPrecipVectorFlow && !needsOceanAnim && !needsHazardShockwaves)
    ) {
      try {
        (map?.getSource('hazard-shockwaves-source') as maplibregl.GeoJSONSource | undefined)?.setData({
          type: 'FeatureCollection',
          features: [],
        });
        if (!needsRogueWaveAnim) {
          (map?.getSource('rogue-waves-fronts-source') as maplibregl.GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: [],
          });
          (map?.getSource('rogue-waves-crests-source') as maplibregl.GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: [],
          });
          if (map?.getLayer('rogue-waves-pulse-layer')) {
            map.setPaintProperty('rogue-waves-pulse-layer', 'circle-opacity', 0);
            map.setPaintProperty('rogue-waves-pulse-layer', 'circle-stroke-opacity', 0);
          }
        }
      } catch {
        // ignore disposed map
      }
      return;
    }
    const needsWind3d = liveSpaceAnim && activeCoreOverlays.wind && Boolean(globalGrid) && wind3dShaderReady;
    const needsSpace3d =
      isGlobe &&
      showSpaceOnGlobe &&
      space3dShaderReady &&
      ((liveSpaceAnim && anySpaceCategoryActive) || Boolean(activeBolideId));
    if (!needsWind3d && !needsOcean3d && !needsSpace3d && !needsPrecipVectorFlow && !needsOceanAnim && !needsHazardShockwaves) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const softGl = isSoftwareWebGl();
    const cadence = getWorkerSafeGeoJsonCadence(softGl, false);
    const minFrameMs = softGl ? 1400 : 0;
    const geoJsonTickMs = cadence.oceanHazardTickMs;
    const dashTickMs = cadence.dashPaintTickMs;
    const precipDashFrames = buildSmoothWindDashFrames(24);
    let precipDashIdx = 0;
    let lastPrecipDashTs = 0;
    let oceanDashIdx = 0;
    let rogueWavePhase = 0.05;
    let lastOceanDashTs = 0;
    let lastOceanLerpTs = 0;
    let lastRogueFrontsTs = 0;
    let shockPhase = 0;
    let lastShockTs = 0;
    let rafId = 0;
    let lastTs = performance.now();

    if (!needsHazardShockwaves) {
      try {
        (map.getSource('hazard-shockwaves-source') as maplibregl.GeoJSONSource | undefined)?.setData({
          type: 'FeatureCollection',
          features: [],
        });
      } catch {
        // ignore transient style state
      }
    }
    if (!needsRogueWaveAnim) {
      try {
        (map.getSource('rogue-waves-fronts-source') as maplibregl.GeoJSONSource | undefined)?.setData({
          type: 'FeatureCollection',
          features: [],
        });
        (map.getSource('rogue-waves-crests-source') as maplibregl.GeoJSONSource | undefined)?.setData({
          type: 'FeatureCollection',
          features: [],
        });
        if (map.getLayer('rogue-waves-pulse-layer')) {
          map.setPaintProperty('rogue-waves-pulse-layer', 'circle-opacity', 0);
          map.setPaintProperty('rogue-waves-pulse-layer', 'circle-stroke-opacity', 0);
        }
      } catch {
        // ignore transient style state
      }
    }

    const oceanLerpTickMs = softGl ? 140 : 48;

    const stepVolumetric = (ts: number) => {
      rafId = requestAnimationFrame(stepVolumetric);
      if (document.hidden) return;
      const elapsed = ts - lastTs;
      if (minFrameMs > 0 && elapsed < minFrameMs) return;
      // Pause decorative ticks while the user actively drags/zooms on lower-power devices for silky pan/zoom FPS
      if (softGl && isUserInteractingRef.current) return;
      const dt = Math.min(0.1, Math.max(0.001, elapsed / 1000));
      lastTs = ts;
      if (needsWind3d) wind3dStateRef.current.timeSec += dt;
      if (needsOcean3d) oceanCurrents3dStateRef.current.timeSec += dt;
      if (needsSpace3d) space3dStateRef.current.timeSec += dt;
      if (
        needsPrecipVectorFlow &&
        !isUserInteractingRef.current &&
        ts - lastPrecipDashTs >= dashTickMs &&
        map.getLayer('precip-vectors-flow-layer')
      ) {
        lastPrecipDashTs = ts;
        precipDashIdx = (precipDashIdx + 1) % precipDashFrames.length;
        try {
          map.setPaintProperty(
            'precip-vectors-flow-layer',
            'line-dasharray',
            precipDashFrames[precipDashIdx]
          );
        } catch {
          // ignore transient style state
        }
      }
      if (needsOceanAnim && !isUserInteractingRef.current && ts - lastOceanDashTs >= dashTickMs) {
        lastOceanDashTs = ts;
        oceanDashIdx = (oceanDashIdx + 1) % precipDashFrames.length;
        try {
          // Only animate 2D dash flow when 60fps WebGL2 ocean-currents-3d shader is unavailable
          if (showOceanCurrents && !oceanCurrents3dShaderReady && map.getLayer('ocean-currents-flow-layer')) {
            map.setPaintProperty(
              'ocean-currents-flow-layer',
              'line-dasharray',
              precipDashFrames[oceanDashIdx]
            );
          }
          if (needsRogueWaveAnim && rogueWaveTrigger && map.getLayer('rogue-waves-pulse-layer')) {
            const pulse = 0.5 + 0.5 * Math.sin(ts * 0.0055);
            map.setPaintProperty('rogue-waves-pulse-layer', 'circle-radius', 8 + pulse * 9);
            map.setPaintProperty('rogue-waves-pulse-layer', 'circle-opacity', 0.24 - pulse * 0.14);
            map.setPaintProperty('rogue-waves-pulse-layer', 'circle-stroke-opacity', 0.65);
          }
        } catch {
          // ignore transient style state
        }
      }
      // Smoothly LERP ocean current vector coordinates between time intervals instead of snapping
      const oceanLerp = oceanVectorLerpRef.current;
      if (
        oceanLerp.active &&
        oceanLerp.to &&
        showOceanLayer &&
        showOceanCurrents &&
        !isUserInteractingRef.current &&
        ts - lastOceanLerpTs >= oceanLerpTickMs
      ) {
        lastOceanLerpTs = ts;
        const t = clamp01((ts - oceanLerp.startedAtMs) / Math.max(1, oceanLerp.durationMs));
        try {
          const vecSrc = map.getSource('ocean-currents-vectors-source') as
            | maplibregl.GeoJSONSource
            | undefined;
          if (vecSrc) {
            vecSrc.setData(lerpOceanCurrentVectors(oceanLerp.from, oceanLerp.to, t));
          }
        } catch {
          // ignore transient style state
        }
        if (t >= 0.999) {
          oceanLerp.active = false;
          // Release previous snapshot reference for JS garbage collection
          oceanLerp.from = null;
        }
      }
      // On-demand rogue wave fronts & crests animation (ONLY after clicking "Jouer l'onde")
      if (
        needsRogueWaveAnim &&
        rogueWaveTrigger &&
        !isUserInteractingRef.current &&
        ts - lastRogueFrontsTs >= geoJsonTickMs
      ) {
        lastRogueFrontsTs = ts;
        const waveElapsed = ts - rogueWaveTrigger.startedAtMs;
        if (waveElapsed >= rogueWaveTrigger.durationMs) {
          try {
            (map.getSource('rogue-waves-fronts-source') as maplibregl.GeoJSONSource | undefined)?.setData({
              type: 'FeatureCollection',
              features: [],
            });
            (map.getSource('rogue-waves-crests-source') as maplibregl.GeoJSONSource | undefined)?.setData({
              type: 'FeatureCollection',
              features: [],
            });
            if (map.getLayer('rogue-waves-pulse-layer')) {
              map.setPaintProperty('rogue-waves-pulse-layer', 'circle-opacity', 0);
              map.setPaintProperty('rogue-waves-pulse-layer', 'circle-stroke-opacity', 0);
            }
          } catch {
            // ignore transient style state
          }
          setRogueWaveTrigger(null);
        } else {
          rogueWavePhase = (rogueWavePhase + 0.08) % 1;
          try {
            const frontsSrc = map.getSource('rogue-waves-fronts-source') as
              | maplibregl.GeoJSONSource
              | undefined;
            const crestsSrc = map.getSource('rogue-waves-crests-source') as
              | maplibregl.GeoJSONSource
              | undefined;
            if (frontsSrc || crestsSrc) {
              const sim = buildDynamicRogueWaveSimulation(
                oceanLive,
                globalGrid,
                committedGridStepIdx,
                rogueWavePhase
              );
              // Focus wave fronts & crests on the clicked rogue-wave zone
              const nearFronts = sim.waveFronts.features.filter((f) => {
                const pt = f.geometry.coordinates[0];
                return (
                  pt &&
                  Math.abs(pt[1] - rogueWaveTrigger.lat) <= 14 &&
                  Math.abs(pt[0] - rogueWaveTrigger.lon) <= 18
                );
              });
              const nearCrests = sim.crestPeaks.features.filter((f) => {
                const pt = f.geometry.coordinates;
                return (
                  Math.abs(pt[1] - rogueWaveTrigger.lat) <= 14 &&
                  Math.abs(pt[0] - rogueWaveTrigger.lon) <= 18
                );
              });
              frontsSrc?.setData({
                type: 'FeatureCollection',
                features: nearFronts.length > 0 ? nearFronts : sim.waveFronts.features,
              });
              crestsSrc?.setData({
                type: 'FeatureCollection',
                features: nearCrests.length > 0 ? nearCrests : sim.crestPeaks.features,
              });
            }
          } catch {
            // ignore transient style state
          }
        }
      }
      // On-demand secondary hazard shockwave animation (ONLY after clicking "Jouer l'onde")
      if (
        needsHazardShockwaves &&
        secondaryHazardWaveTrigger &&
        !isUserInteractingRef.current &&
        ts - lastShockTs >= geoJsonTickMs
      ) {
        lastShockTs = ts;
        const waveElapsed = ts - secondaryHazardWaveTrigger.startedAtMs;
        const shockSrc = map.getSource('hazard-shockwaves-source') as maplibregl.GeoJSONSource | undefined;
        if (waveElapsed >= secondaryHazardWaveTrigger.durationMs) {
          shockSrc?.setData({ type: 'FeatureCollection', features: [] });
          setSecondaryHazardWaveTrigger(null);
        } else {
          shockPhase = (shockPhase + 0.085) % 1;
          if (shockSrc) {
            shockSrc.setData(
              buildOnDemandHazardWaveGeoJson(secondaryHazardWaveTrigger.event, shockPhase)
            );
          }
        }
      }
      map.triggerRepaint();
    };

    rafId = requestAnimationFrame(stepVolumetric);
    return () => cancelAnimationFrame(rafId);
  }, [
    mapReady,
    liveSpaceAnim,
    activeBolideId,
    isGlobe,
    showSpaceOnGlobe,
    anySpaceCategoryActive,
    activeCoreOverlays.wind,
    activeCoreOverlays.precipitation,
    showPrecipVectors,
    precipVectorCount,
    showOceanLayer,
    showOceanCurrents,
    showRogueWaves,
    rogueWaveTrigger,
    oceanLive,
    committedGridStepIdx,
    oceanCurrents3dShaderReady,
    showEvents,
    secondaryHazardWaveTrigger,
    globalGrid,
    wind3dShaderReady,
    space3dShaderReady,
  ]);

  // Sync 30-Minute Precipitation Movement Vectors (Steering Wind + Optical Flow t -> t+1h)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const lineSrc = map.getSource('precip-vectors-lines-source') as maplibregl.GeoJSONSource | undefined;
    const headSrc = map.getSource('precip-vectors-heads-source') as maplibregl.GeoJSONSource | undefined;
    if (!lineSrc || !headSrc) return;

    if (!activeCoreOverlays.precipitation || !showPrecipVectors || (!regionalGrid && !globalGrid)) {
      lineSrc.setData({ type: 'FeatureCollection', features: [] });
      headSrc.setData({ type: 'FeatureCollection', features: [] });
      setPrecipVectorCount(0);
      return;
    }

    const activeGrid = cameraState.zoom >= 5.0 && regionalGrid ? regionalGrid : globalGrid;
    const bundle = buildPrecipitationMotionVectorsGeoJson(
      activeGrid,
      committedGridStepIdx,
      cameraState.zoom,
      viewportBounds
    );
    lineSrc.setData(bundle.lines);
    headSrc.setData(bundle.heads);
    setPrecipVectorCount(bundle.vectors.length);
  }, [
    mapReady,
    activeCoreOverlays.precipitation,
    showPrecipVectors,
    globalGrid,
    regionalGrid,
    committedGridStepIdx,
    cameraState.zoom,
    viewportBounds,
  ]);

  // Sync fallback GeoJSON Wind Streamlines ONLY when GPU volumetric-wind-3d shader is unavailable
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('wind-arrows-source') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;

    if (!activeCoreOverlays.wind || !globalGrid || wind3dShaderReady) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const fc = buildWindArrowsGeoJson(
      globalGrid,
      regionalGrid,
      committedGridStepIdx,
      cameraState.zoom,
      viewportBounds
    );
    src.setData(fc);
  }, [
    mapReady,
    activeCoreOverlays.wind,
    wind3dShaderReady,
    globalGrid,
    regionalGrid,
    committedGridStepIdx,
    cameraState.zoom,
    viewportBounds,
  ]);

  // Sync Live Solar Day/Night Terminator, Auroral Ovals, Asteroid Flybys, ISS Orbit, Bolides & SAA on the 3D Globe
  const orbitalState = useMemo(
    () => computeOrbitalVisibility(cameraState.zoom, isGlobe, showSpaceOnGlobe),
    [cameraState.zoom, isGlobe, showSpaceOnGlobe]
  );

  // Sample real local cloud cover % and UV index at the user's location (or clicked point / globe center)
  const effectiveEarthReference = clickedLoc ?? location;
  const sampledLocalAtmosphere = useMemo(() => {
    const refLat = effectiveEarthReference?.latitude ?? cameraState.lat;
    const refLon = effectiveEarthReference?.longitude ?? cameraState.lon;
    let cloudsPct: number | null =
      !clickedLoc && location && bundleCloudCoverPct !== null ? bundleCloudCoverPct : null;
    let uvVal: number | null =
      !clickedLoc && location && bundleUvIndex !== null ? bundleUvIndex : null;

    if (globalGrid) {
      if (cloudsPct === null) {
        const gClouds = getCachedGridLayerValues(globalGrid, 'clouds', committedGridStepIdx);
        const rClouds = regionalGrid ? getCachedGridLayerValues(regionalGrid, 'clouds', committedGridStepIdx) : null;
        cloudsPct = sampleWeatherFieldAtLatLon(
          refLat,
          refLon,
          globalGrid,
          gClouds,
          regionalGrid,
          rClouds,
          'continuous'
        );
      }
      if (uvVal === null) {
        const gUv = getCachedGridLayerValues(globalGrid, 'uv', committedGridStepIdx);
        const rUv = regionalGrid ? getCachedGridLayerValues(regionalGrid, 'uv', committedGridStepIdx) : null;
        uvVal = sampleWeatherFieldAtLatLon(
          refLat,
          refLon,
          globalGrid,
          gUv,
          regionalGrid,
          rUv,
          'continuous'
        );
      }
    }
    return { cloudsPct, uvVal };
  }, [
    effectiveEarthReference,
    clickedLoc,
    location,
    bundleCloudCoverPct,
    bundleUvIndex,
    cameraState.lat,
    cameraState.lon,
    globalGrid,
    regionalGrid,
    committedGridStepIdx,
  ]);
  const localDepthMetrics = useMemo(() => {
    const refLat = effectiveEarthReference?.latitude ?? cameraState.lat;
    const refLon = effectiveEarthReference?.longitude ?? cameraState.lon;
    let pressureVal: number | null = null;
    let tempVal: number | null = null;
    if (globalGrid) {
      const gP = getCachedGridLayerValues(globalGrid, 'pressure', committedGridStepIdx);
      const rP = regionalGrid ? getCachedGridLayerValues(regionalGrid, 'pressure', committedGridStepIdx) : null;
      pressureVal = sampleWeatherFieldAtLatLon(refLat, refLon, globalGrid, gP, regionalGrid, rP, 'continuous');
      const gT = getCachedGridLayerValues(globalGrid, 'temperature', committedGridStepIdx);
      const rT = regionalGrid ? getCachedGridLayerValues(regionalGrid, 'temperature', committedGridStepIdx) : null;
      tempVal = sampleWeatherFieldAtLatLon(refLat, refLon, globalGrid, gT, regionalGrid, rT, 'continuous');
    }
    return computeAtmosphericDepthMetrics(pressureVal, tempVal);
  }, [
    effectiveEarthReference,
    cameraState.lat,
    cameraState.lon,
    globalGrid,
    regionalGrid,
    committedGridStepIdx,
  ]);

  sampledCloudRef.current = sampledLocalAtmosphere.cloudsPct;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const termSrc = map.getSource('solar-terminator-source') as maplibregl.GeoJSONSource | undefined;
    const auroraSrc = map.getSource('aurora-ovals-source') as maplibregl.GeoJSONSource | undefined;
    const spaceZonesSrc = map.getSource('orbital-space-zones-source') as maplibregl.GeoJSONSource | undefined;
    const spaceTracksSrc = map.getSource('orbital-space-tracks-source') as maplibregl.GeoJSONSource | undefined;
    const orbPtsSrc = map.getSource('orbital-space-points-source') as maplibregl.GeoJSONSource | undefined;

    // Lock static GeoJSON space layers to committedHourRefMs so sub-hour playback never re-tessellates or flickers them
    const subsolar = computeSubsolarPoint(committedHourRefMs);

    if (termSrc) {
      // Only populate the legacy 2-step GeoJSON fallback polygons if our physically smooth WebGL2 Earth Day/Night shader is unavailable
      termSrc.setData(
        showDayNight && isGlobe && !earthLightingShaderReady
          ? buildSolarTerminatorGeoJson(subsolar)
          : { type: 'FeatureCollection', features: [] }
      );
    }

    const showSpaceNow = isGlobe && showSpaceOnGlobe && anySpaceCategoryActive;
    const showAurorasNow = showSpaceNow && (spaceCategories.auroraNorth || spaceCategories.auroraSouth);
    if (auroraSrc) {
      // When liveSpaceAnim is ON, animateSpace owns aurora-ovals-source exclusively so two effects never race/reset phase!
      if (!showAurorasNow) {
        auroraSrc.setData({ type: 'FeatureCollection', features: [] });
      } else if (!liveSpaceAnim) {
        auroraSrc.setData(
          filterFeatureCollectionBySpaceCategories(
            buildAnimatedAuroralCurtainsGeoJson(
              spaceWeather?.kpIndex ?? null,
              spaceWeather?.bzGsmNt ?? null,
              subsolar.lon,
              0
            ),
            spaceCategories,
            disabledSpaceEventIds
          )
        );
      }
    }

    if (showSpaceNow) {
      const fullSpaceGeo = buildComprehensiveSpaceGlobeGeoJson(
        subsolar,
        spaceWeather,
        committedHourRefMs
      );
      spaceZonesSrc?.setData(
        filterFeatureCollectionBySpaceCategories(
          fullSpaceGeo.zones,
          spaceCategories,
          disabledSpaceEventIds
        )
      );
      spaceTracksSrc?.setData(
        filterFeatureCollectionBySpaceCategories(
          fullSpaceGeo.tracks,
          spaceCategories,
          disabledSpaceEventIds
        )
      );
      orbPtsSrc?.setData(
        filterFeatureCollectionBySpaceCategories(
          fullSpaceGeo.points,
          spaceCategories,
          disabledSpaceEventIds
        )
      );
    } else {
      spaceZonesSrc?.setData({ type: 'FeatureCollection', features: [] });
      spaceTracksSrc?.setData({ type: 'FeatureCollection', features: [] });
      orbPtsSrc?.setData({ type: 'FeatureCollection', features: [] });
      const kinTrails = map.getSource('orbital-kinetic-trails-source') as maplibregl.GeoJSONSource | undefined;
      const kinTracers = map.getSource('orbital-kinetic-tracers-source') as maplibregl.GeoJSONSource | undefined;
      kinTrails?.setData({ type: 'FeatureCollection', features: [] });
      kinTracers?.setData({ type: 'FeatureCollection', features: [] });
    }
  }, [
    mapReady,
    showDayNight,
    earthLightingShaderReady,
    isGlobe,
    showSpaceOnGlobe,
    anySpaceCategoryActive,
    spaceCategories,
    disabledSpaceEventIds,
    liveSpaceAnim,
    committedHourRefMs,
    spaceWeather,
  ]);

  // Real-Time Kinetic Space Animation Loop on the 3D Globe:
  // Undulating auroral curtains, ISS radar ripple, bolide shockwaves & meteor streaks (paused during drag/zoom for 60fps!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !isGlobe || !showSpaceOnGlobe || !anySpaceCategoryActive || !liveSpaceAnim) {
      const kinTrails = map?.getSource('orbital-kinetic-trails-source') as maplibregl.GeoJSONSource | undefined;
      const kinTracers = map?.getSource('orbital-kinetic-tracers-source') as maplibregl.GeoJSONSource | undefined;
      kinTrails?.setData({ type: 'FeatureCollection', features: [] });
      kinTracers?.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const softGl = isSoftwareWebGl();
    // Worker-safe cadence for GeoJSON sources (pure 3D WebGL shaders already animate at 60fps!)
    const intervalMs = getWorkerSafeGeoJsonCadence(softGl, false).spaceGeoJsonTickMs;
    let rafId = 0;
    let lastUpdate = -intervalMs;
    const startMs = performance.now();

    const animateSpace = (ts: number) => {
      rafId = requestAnimationFrame(animateSpace);
      if (isUserInteractingRef.current || document.hidden) return;
      if (ts - lastUpdate < intervalMs) return;
      lastUpdate = ts;

      const animSec = (ts - startMs) / 1000;
      const subsolar = computeSubsolarPoint(committedHourRefMs);

      try {
        if (spaceCategories.auroraNorth || spaceCategories.auroraSouth) {
          const auroraSrc = map.getSource('aurora-ovals-source') as maplibregl.GeoJSONSource | undefined;
          auroraSrc?.setData(
            filterFeatureCollectionBySpaceCategories(
              buildAnimatedAuroralCurtainsGeoJson(
                spaceWeather?.kpIndex ?? null,
                spaceWeather?.bzGsmNt ?? null,
                subsolar.lon,
                animSec * 1.15
              ),
              spaceCategories,
              disabledSpaceEventIds
            )
          );
        }

        const kinetic = buildKineticSpaceOverlayGeoJson(spaceWeather, animSec);
        const kinTrails = map.getSource('orbital-kinetic-trails-source') as maplibregl.GeoJSONSource | undefined;
        const kinTracers = map.getSource('orbital-kinetic-tracers-source') as maplibregl.GeoJSONSource | undefined;
        kinTrails?.setData(
          filterFeatureCollectionBySpaceCategories(
            kinetic.trails,
            spaceCategories,
            disabledSpaceEventIds
          )
        );
        kinTracers?.setData(
          filterFeatureCollectionBySpaceCategories(
            kinetic.tracers,
            spaceCategories,
            disabledSpaceEventIds
          )
        );
      } catch {
        // ignore transient style disposal
      }
    };

    rafId = requestAnimationFrame(animateSpace);
    return () => cancelAnimationFrame(rafId);
  }, [
    mapReady,
    isGlobe,
    showSpaceOnGlobe,
    anySpaceCategoryActive,
    spaceCategories,
    disabledSpaceEventIds,
    liveSpaceAnim,
    spaceWeather,
    committedHourRefMs,
  ]);

  // Interactive 5-Stop Cinematic 3D Space & Earth Guided Tour
  const guidedTourStops = useMemo(
    () => buildGuidedSpaceTourStops(spaceWeather, effectiveEarthReference),
    [spaceWeather, effectiveEarthReference]
  );

  const flyToGuidedStop = useCallback(
    (idx: number) => {
      const map = mapRef.current;
      if (!map || guidedTourStops.length === 0) return;
      const safeIdx = ((idx % guidedTourStops.length) + guidedTourStops.length) % guidedTourStops.length;
      const stop = guidedTourStops[safeIdx];
      setGuidedTourStepIdx(safeIdx);
      setAutoSpin(false);
      setIsGlobe(true);
      setShowSpaceOnGlobe(true);
      setShowDayNight(true);
      setLiveSpaceAnim(true);
      setTilted3D(stop.pitch >= 22);
      activePopupRef.current?.remove();
      map.flyTo({
        center: [stop.lon, stop.lat],
        zoom: stop.zoom,
        pitch: stop.pitch,
        bearing: stop.bearing,
        duration: 1850,
      });
    },
    [guidedTourStops]
  );

  useEffect(() => {
    if (guidedTourStepIdx === null || !guidedTourAutoPlay || guidedTourStops.length <= 1) return;
    const timer = setTimeout(() => {
      flyToGuidedStop(guidedTourStepIdx + 1);
    }, 5800);
    return () => clearTimeout(timer);
  }, [guidedTourStepIdx, guidedTourAutoPlay, guidedTourStops.length, flyToGuidedStop]);

  // Sync native WebGL Solar UV Sun-Badges over significant daytime UV zones
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('uv-sun-source') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;

    if (!activeCoreOverlays.uv || !globalGrid) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const fc = buildUvSunMarkersGeoJson(
      globalGrid,
      regionalGrid,
      committedGridStepIdx,
      cameraState.zoom,
      viewportBounds
    );
    src.setData(fc);
  }, [
    mapReady,
    activeCoreOverlays.uv,
    globalGrid,
    regionalGrid,
    committedGridStepIdx,
    cameraState.zoom,
    viewportBounds,
  ]);

  // Sync native WebGL Synoptic Symbols for Extra Layers (H/L Pressure centers & CAPE lightning bolts)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('extra-symbols-source') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;

    if (extraOverlay === 'pressure' && globalGrid) {
      src.setData(
        buildPressureCentersGeoJson(globalGrid, regionalGrid, committedGridStepIdx, cameraState.zoom)
      );
      return;
    }
    if (extraOverlay === 'cape' && globalGrid) {
      src.setData(
        buildStormLightningGeoJson(globalGrid, regionalGrid, committedGridStepIdx, cameraState.zoom)
      );
      return;
    }
    src.setData({ type: 'FeatureCollection', features: [] });
  }, [mapReady, extraOverlay, globalGrid, regionalGrid, committedGridStepIdx, cameraState.zoom]);

  // BACKGROUND LOOKAHEAD TILE PRELOADER (Adaptive, non-blocking & mobile-safe!)
  useEffect(() => {
    if (
      !mapReady ||
      transportMode !== 'forecast' ||
      !viewportBounds ||
      forecastStepsCount <= 1 ||
      wxTileBudget.lookaheadSteps <= 0
    ) {
      setBufferedAheadSteps(0);
      return;
    }

    const preloadHorizon = Math.max(
      wxTileBudget.lookaheadSteps,
      activeCoreOverlays.clouds ? (isSoftwareWebGl() ? 5 : 8) : 4
    );
    const lookaheadSteps = buildLookaheadStepIndices(
      safeCommittedStep,
      forecastStepsCount,
      preloadHorizon
    );
    if (lookaheadSteps.length === 0) return;

    const visibleTiles = computeVisibleTileCoords(
      viewportBounds,
      cameraState.zoom,
      wxTileBudget.maxVisibleTiles
    );
    if (visibleTiles.length === 0) return;

    let cancelled = false;
    const preloadTilePx = wxTileBudget.tileSize;
    const geoPreloadSize = isSoftwareWebGl() ? 256 : 512;

    const runPreload = async () => {
      let completedSteps = 0;
      for (const futureIdx of lookaheadSteps) {
        if (cancelled) return;
        const futureIso = continuousTimeline[futureIdx];
        const futureGridIdx = globalGrid
          ? resolveClosestStepIndex(futureIso, globalGrid.times)
          : futureIdx;

        const wmsPromises: Array<Promise<unknown>> = [];
        for (const key of activeCoreKeys) {
          if (cancelled) return;
          // Skip raster preloading for WebGL-native 3D wind streamlines (Clouds preloads real 15 km GeoMet PNGs!)
          if (key === 'wind' && (wind3dShaderReady || isWindSuperposed || activeCoreOverlays.clouds)) continue;
          if (shouldUseDynamicWxGrid(key)) {
            for (const tile of visibleTiles) {
              if (cancelled) return;
              try {
                const bmp = await getOrRenderWxTileBitmap(
                  key,
                  tile.z,
                  tile.x,
                  tile.y,
                  futureGridIdx,
                  preloadTilePx
                );
                bmp.close();
              } catch {
                // ignore transient tile error
              }
              await new Promise((resolve) => setTimeout(resolve, 24));
            }
          } else {
            const geo = GEOMET_WMS_LAYERS[key]!;
            const layerTimes = geometTimesMap[geo.wmsLayer]?.times;
            const resolvedIso = resolveLayerTimestamp(futureIso, layerTimes ?? [], autoTimeSync);
            const template = buildCachedGeometProxyTileUrl(
              geo.wmsLayer,
              resolvedIso,
              geoPreloadSize,
              geo.style
            );
            for (const tile of visibleTiles.slice(0, 6)) {
              const bbox = tileCoordToEpsg3857Bbox(tile.z, tile.x, tile.y);
              const exactUrl = template.replace('{bbox-epsg-3857}', bbox);
              if (preloadedWmsUrls.has(exactUrl)) continue;
              if (preloadedWmsUrls.size >= MAX_PRELOADED_WMS_URLS) {
                const oldest = preloadedWmsUrls.values().next().value;
                if (oldest) preloadedWmsUrls.delete(oldest);
              }
              preloadedWmsUrls.add(exactUrl);
              wmsPromises.push(
                fetch(exactUrl)
                  .then((r) => r.arrayBuffer())
                  .catch(() => {})
              );
            }
          }
        }

        if (wmsPromises.length > 0) {
          await Promise.allSettled(wmsPromises);
        }

        if (!cancelled) {
          completedSteps += 1;
          setBufferedAheadSteps(completedSteps);
        }
      }
    };

    const startTimer = setTimeout(() => {
      void runPreload();
    }, playing ? 60 : 700);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
    };
  }, [
    mapReady,
    transportMode,
    viewportBounds,
    cameraState.zoom,
    safeCommittedStep,
    forecastStepsCount,
    continuousTimeline,
    activeCoreKeys,
    globalGrid,
    geometTimesMap,
    autoTimeSync,
    shouldUseDynamicWxGrid,
    playing,
    wxTileBudget.lookaheadSteps,
    wxTileBudget.maxVisibleTiles,
    wxTileBudget.tileSize,
  ]);

  // Sync optional extra overlay (Pressure, CAPE, AQI, NASA, Live NOAA CMORPH2 Pluie Satellite, Live SSEC Global IR Satellite, Radar)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    let nextTileUrl: string | null = null;
    let liveSatExtraUrl: string | null = null;
    const targetOp =
      extraOverlay === 'nasa_truecolor' ? Math.max(extraOpacity, 0.85) : extraOpacity;

    if (isGeometExtraLayer(extraOverlay)) {
      if (globalGrid) {
        const gVals = extractGridLayerValues(globalGrid, extraOverlay, committedGridStepIdx);
        const rVals = regionalGrid
          ? extractGridLayerValues(regionalGrid, extraOverlay, committedGridStepIdx)
          : null;
        const scale = computeViewportColorScale(
          extraOverlay,
          colorScaleMode,
          globalGrid,
          gVals,
          regionalGrid,
          rVals,
          viewportBounds,
          unit,
          false,
          cameraState.zoom
        );
        const pattern = getVisualPatternForLayer(extraOverlay, false);
        wxChannelStore.set('extra', {
          layer: extraOverlay,
          globalGrid,
          regionalGrid,
          stops: scale.stops,
          rangeKey: scale.rangeKey,
          stepIdx: committedGridStepIdx,
          pattern,
        });
        nextTileUrl = `wxgrid://tile/extra/{z}/{x}/{y}?s=${committedGridStepIdx}&px=${wxTileBudget.tileSize}&p=${pattern}&k=${encodeURIComponent(
          scale.rangeKey
        )}&r=${
          regionalGrid
            ? `${regionalGrid.centerLat.toFixed(2)}_${regionalGrid.centerLon.toFixed(2)}_${regionalGrid.spanDeg.toFixed(2)}`
            : 'g'
        }`;
      } else {
        const geo = GEOMET_WMS_LAYERS[extraOverlay]!;
        const layerTimes = geometTimesMap[geo.wmsLayer]?.times;
        const resolvedIso = resolveLayerTimestamp(
          committedForecastIsoUtc,
          layerTimes ?? [],
          autoTimeSync
        );
        nextTileUrl = buildCachedGeometProxyTileUrl(geo.wmsLayer, resolvedIso, 512, geo.style);
      }
    } else if (extraOverlay === 'aqi') {
      wxChannelStore.set('extra', {
        layer: 'aqi',
        globalGrid,
        regionalGrid,
        stops: HEATMAP_LEGENDS.aqi.stops,
        rangeKey: 'fixed:aqi',
        stepIdx: committedGridStepIdx,
        pattern: 'smooth',
      });
      nextTileUrl = `wxgrid://tile/extra/{z}/{x}/{y}?s=${committedGridStepIdx}&px=${wxTileBudget.tileSize}&k=fixed:aqi&r=${
        regionalGrid
          ? `${regionalGrid.centerLat.toFixed(2)}_${regionalGrid.centerLon.toFixed(2)}_${regionalGrid.spanDeg.toFixed(2)}`
          : 'g'
      }`;
    } else if (extraOverlay === 'nasa_imerg' && satelliteTimes?.latestPrecipTime) {
      if (committedGridStepIdx === 0) {
        // Exact same live NOAA CMORPH2 satellite precipitation as Précipitations at Direct (100% match!)
        liveSatExtraUrl = buildSatelliteTileUrl(
          'c2accum1hr',
          '{z}',
          '{x}',
          '{y}',
          satelliteTimes.latestPrecipTime
        );
      } else if (globalGrid) {
        // When advancing into future forecast hours (+1h..+72h), evolve smoothly with matching Open-Meteo precipitation
        const scale = dynamicScales.precipitation;
        wxChannelStore.set('extra', {
          layer: 'precipitation',
          globalGrid,
          regionalGrid,
          stops: scale.stops,
          rangeKey: scale.rangeKey,
          stepIdx: committedGridStepIdx,
          pattern: 'rain-clouds',
          referenceTimeMs: committedHourRefMs,
          forecastHourOffset: committedForecastHourOffset,
        });
        nextTileUrl = `wxgrid://tile/extra/{z}/{x}/{y}?s=${committedGridStepIdx}&px=${wxTileBudget.tileSize}&p=rain-clouds&k=${encodeURIComponent(
          scale.rangeKey
        )}&r=${
          regionalGrid
            ? `${regionalGrid.centerLat.toFixed(2)}_${regionalGrid.centerLon.toFixed(2)}_${regionalGrid.spanDeg.toFixed(2)}`
            : 'g'
        }`;
      }
    } else if (extraOverlay === 'satellite' && satelliteTimes?.latestIrTime) {
      // Real live SSEC/NOAA Global Geostationary IR mosaic (GOES-19 + GOES-18 + Meteosat + Himawari)
      // Matches the exact same IR frame powering the 3D GeoColor clouds!
      const irList = satelliteTimes.irTimes;
      let chosenIrTime = satelliteTimes.latestIrTime;
      if (irList.length > 1 && activeRadarFrames.length > 1) {
        const frac = Math.max(0, Math.min(1, safeRadarIdx / Math.max(1, activeRadarFrames.length - 1)));
        const irIdx = Math.round(frac * (irList.length - 1));
        chosenIrTime = irList[irIdx] ?? satelliteTimes.latestIrTime;
      }
      liveSatExtraUrl = buildSatelliteTileUrl('globalir', '{z}', '{x}', '{y}', chosenIrTime);
    } else if (isNasaLayer(extraOverlay)) {
      const cfg = NASA_LAYER_CONFIG[extraOverlay];
      nextTileUrl = buildSameOriginTileUrl(
        'nasa',
        `?layerId=${encodeURIComponent(cfg.layerId)}&matrixSet=${encodeURIComponent(
          cfg.matrixSet
        )}&ext=${encodeURIComponent(cfg.ext)}&date=${encodeURIComponent(gibsDate)}`
      );
    } else if (
      (extraOverlay === 'radar' || extraOverlay === 'satellite') &&
      radarData &&
      currentRadarFrame
    ) {
      const colorScheme = extraOverlay === 'satellite' ? '0' : '2';
      const smooth = extraOverlay === 'satellite' ? '0_0' : '1_1';
      nextTileUrl = buildSameOriginTileUrl(
        'rainviewer',
        `?rvPath=${encodeURIComponent(currentRadarFrame.path)}&scheme=${colorScheme}&smooth=${smooth}`
      );
    }

    // Update dedicated maxzoom-7 live satellite extra raster layer (CMORPH2 Pluie Satellite / Global IR Satellite)
    const satExtraSrc = map.getSource('sat-extra-source') as
      | (maplibregl.RasterTileSource & { setTiles?: (tiles: string[]) => void })
      | undefined;
    if (satExtraSrc && map.getLayer('sat-extra-layer')) {
      if (liveSatExtraUrl) {
        if (satSourceUrlRef.current.extra !== liveSatExtraUrl) {
          satExtraSrc.setTiles?.([liveSatExtraUrl]);
          satSourceUrlRef.current.extra = liveSatExtraUrl;
        }
        const satExtraOp =
          extraOverlay === 'satellite' ? Math.max(targetOp, 0.72) : Math.max(targetOp, 0.78);
        map.setLayoutProperty('sat-extra-layer', 'visibility', 'visible');
        map.setPaintProperty('sat-extra-layer', 'raster-opacity', satExtraOp);
      } else {
        map.setLayoutProperty('sat-extra-layer', 'visibility', 'none');
        map.setPaintProperty('sat-extra-layer', 'raster-opacity', 0);
      }
    }

    return syncDoubleBufferedSlot(map, 'extra', 'extra', nextTileUrl, targetOp);
  }, [
    mapReady,
    extraOverlay,
    extraOpacity,
    autoTimeSync,
    colorScaleMode,
    viewportBounds,
    cameraState.zoom,
    unit,
    committedForecastIsoUtc,
    committedGridStepIdx,
    committedHourRefMs,
    committedForecastHourOffset,
    dynamicScales.precipitation,
    geometTimesMap,
    globalGrid,
    regionalGrid,
    gibsDate,
    radarData,
    activeRadarFrames.length,
    safeRadarIdx,
    currentRadarFrame,
    satelliteTimes,
    syncDoubleBufferedSlot,
    wxTileBudget.tileSize,
  ]);

  // Update Native WebGL Global Events & Cyclone Tracks GeoJSON layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const pointsSrc = map.getSource('events-points-source') as maplibregl.GeoJSONSource | undefined;
    const tracksSrc = map.getSource('events-tracks-source') as maplibregl.GeoJSONSource | undefined;
    if (!pointsSrc || !tracksSrc) return;

    if (!showEvents || filteredGlobalEvents.length === 0) {
      pointsSrc.setData({ type: 'FeatureCollection', features: [] });
      tracksSrc.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const pointFeatures: Array<{
      type: 'Feature';
      geometry: { type: 'Point'; coordinates: [number, number] };
      properties: { id: string; color: string; radius: number };
    }> = [];
    const trackFeatures: Array<{
      type: 'Feature';
      geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
      properties: { id: string; color: string };
    }> = [];

    for (const ev of filteredGlobalEvents) {
      const meta = getEventCategoryMeta(ev.category);
      const radius = ev.severity === 'red' ? 7.5 : ev.severity === 'orange' ? 6 : 4.5;
      pointFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [ev.longitude, ev.latitude] },
        properties: { id: ev.id, color: meta.color, radius },
      });

      if (ev.track && ev.track.length >= 2) {
        trackFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: ev.track.map((pt) => [pt.lon, pt.lat]),
          },
          properties: { id: ev.id, color: meta.color },
        });
      }
    }

    pointsSrc.setData({ type: 'FeatureCollection', features: pointFeatures });
    tracksSrc.setData({ type: 'FeatureCollection', features: trackFeatures });
    // Keep hazard shockwaves empty by default; waves only play on explicit "Jouer l'onde" click!
    const shockSrc = map.getSource('hazard-shockwaves-source') as maplibregl.GeoJSONSource | undefined;
    if (shockSrc) {
      shockSrc.setData({ type: 'FeatureCollection', features: [] });
    }
  }, [mapReady, showEvents, filteredGlobalEvents]);

  // Clear hazard shockwaves cleanly when global events are toggled off
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || showEvents) return;
    setSecondaryHazardWaveTrigger(null);
    const shockSrc = map.getSource('hazard-shockwaves-source') as maplibregl.GeoJSONSource | undefined;
    shockSrc?.setData({ type: 'FeatureCollection', features: [] });
  }, [mapReady, showEvents]);

  // Fetch real-time global ocean currents, SST & wave observations (Open-Meteo Marine) with 15-min auto-refresh
  useEffect(() => {
    let active = true;
    const loadOceanLive = async () => {
      try {
        const data = await fetchJsonSafe<OceanLiveResponse>('/api/weather/ocean-live', {
          fallbackError: 'Données océaniques indisponibles.',
        });
        if (active && Array.isArray(data.stations)) {
          setOceanLive(data);
        }
      } catch {
        // resilient fallback already built into oceanographyMath
      }
    };
    void loadOceanLive();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadOceanLive();
    }, 15 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Build & upload GPU 60fps WebGL2 real-time ocean current streamlines (SST-colored + Ekman drift)
  useEffect(() => {
    const oc = oceanCurrents3dStateRef.current;
    const enabled = showOceanLayer && showOceanCurrents;
    oc.enabled = enabled;
    oc.opacity = 0.92;
    if (enabled) {
      oc.geometry = buildOceanCurrentStreamlineGeometry(
        oceanLive,
        globalGrid,
        committedGridStepIdx,
        isSoftwareWebGl()
      );
      oc.geometryVersion += 1;
    } else {
      oc.geometry = null;
      oc.geometryVersion += 1;
    }
    mapRef.current?.triggerRepaint();
  }, [showOceanLayer, showOceanCurrents, oceanLive, globalGrid, committedGridStepIdx]);

  // Sync Global Ocean Currents (with Coordinate LERP & MapLibre GC on auto-refresh),
  // Coastal Tide Stations & Dynamic Atmospheric Rogue Wave Simulation GeoJSON layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const tideSrc = map.getSource('tide-stations-source') as maplibregl.GeoJSONSource | undefined;
    const rogueSrc = map.getSource('rogue-waves-source') as maplibregl.GeoJSONSource | undefined;
    const frontsSrc = map.getSource('rogue-waves-fronts-source') as maplibregl.GeoJSONSource | undefined;
    const crestsSrc = map.getSource('rogue-waves-crests-source') as maplibregl.GeoJSONSource | undefined;
    const empty = { type: 'FeatureCollection' as const, features: [] };

    const liveSig = oceanLive
      ? `${oceanLive.fetchedAt ?? 'live'}:${oceanLive.stations.length}`
      : null;
    const isAutoOceanRefresh =
      liveSig !== null &&
      oceanLiveSignatureRef.current !== null &&
      oceanLiveSignatureRef.current !== liveSig;
    if (liveSig !== null) {
      oceanLiveSignatureRef.current = liveSig;
    }

    if (!showOceanLayer) {
      oceanVectorLerpRef.current = {
        from: null,
        to: null,
        startedAtMs: 0,
        durationMs: 360,
        active: false,
      };
      (map.getSource('ocean-currents-source') as maplibregl.GeoJSONSource | undefined)?.setData(empty);
      (map.getSource('ocean-currents-vectors-source') as maplibregl.GeoJSONSource | undefined)?.setData(empty);
      (map.getSource('ocean-currents-vector-points-source') as maplibregl.GeoJSONSource | undefined)?.setData(empty);
      tideSrc?.setData(empty);
      rogueSrc?.setData(empty);
      frontsSrc?.setData(empty);
      crestsSrc?.setData(empty);
      return;
    }

    if (showOceanCurrents) {
      const nextCurrentsFc = buildGlobalOceanCurrentsGeoJson(
        oceanLive,
        globalGrid,
        committedGridStepIdx,
        committedHourRefMs
      );
      const nextVecField = buildOceanCurrentVectorsGeoJson(
        oceanLive,
        globalGrid,
        committedGridStepIdx,
        0.25,
        committedHourRefMs
      );
      const prevArrows = oceanVectorLerpRef.current.to;

      if (isAutoOceanRefresh) {
        // Explicit MapLibre Garbage Collection on automatic ocean feed refresh:
        // remove old ocean current sources & bound layers before mounting the new dataset.
        oceanVectorLerpRef.current = {
          from: null,
          to: nextVecField.arrows,
          startedAtMs: performance.now(),
          durationMs: 360,
          active: false,
        };
        recycleGeoJsonSourcesWithGc(
          map,
          OCEAN_VECTOR_GC_SPECS,
          new Map<string, GeoJsonSourceData>([
            ['ocean-currents-source', nextCurrentsFc as unknown as GeoJsonSourceData],
            [
              'ocean-currents-vectors-source',
              nextVecField.arrows as unknown as GeoJsonSourceData,
            ],
            [
              'ocean-currents-vector-points-source',
              nextVecField.stations as unknown as GeoJsonSourceData,
            ],
          ])
        );
      } else {
        const curSrc = map.getSource('ocean-currents-source') as maplibregl.GeoJSONSource | undefined;
        const vecSrc = map.getSource('ocean-currents-vectors-source') as
          | maplibregl.GeoJSONSource
          | undefined;
        const vecPtsSrc = map.getSource('ocean-currents-vector-points-source') as
          | maplibregl.GeoJSONSource
          | undefined;
        curSrc?.setData(nextCurrentsFc);
        vecPtsSrc?.setData(nextVecField.stations);

        const canLerp =
          Boolean(prevArrows && prevArrows.features.length > 0) &&
          nextVecField.arrows.features.length > 0 &&
          !(
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
          );

        if (canLerp) {
          oceanVectorLerpRef.current = {
            from: prevArrows,
            to: nextVecField.arrows,
            startedAtMs: performance.now(),
            durationMs: isSoftwareWebGl() ? 220 : 380,
            active: true,
          };
        } else {
          oceanVectorLerpRef.current = {
            from: null,
            to: nextVecField.arrows,
            startedAtMs: 0,
            durationMs: 380,
            active: false,
          };
          vecSrc?.setData(nextVecField.arrows);
        }
      }
    } else {
      oceanVectorLerpRef.current = {
        from: null,
        to: null,
        startedAtMs: 0,
        durationMs: 360,
        active: false,
      };
      (map.getSource('ocean-currents-source') as maplibregl.GeoJSONSource | undefined)?.setData(empty);
      (map.getSource('ocean-currents-vectors-source') as maplibregl.GeoJSONSource | undefined)?.setData(empty);
      (map.getSource('ocean-currents-vector-points-source') as maplibregl.GeoJSONSource | undefined)?.setData(empty);
    }
    tideSrc?.setData(
      showTideStations
        ? buildGlobalTideStationsGeoJson(new Date(committedHourRefMs).toISOString())
        : empty
    );
    if (showRogueWaves) {
      // Display static clickable rogue-wave hotspots; propagating wave fronts/crests ONLY play on "Jouer l'onde"!
      const sim = buildDynamicRogueWaveSimulation(oceanLive, globalGrid, committedGridStepIdx, 0.25);
      rogueSrc?.setData(sim.zones);
      frontsSrc?.setData(empty);
      crestsSrc?.setData(empty);
    } else {
      setRogueWaveTrigger(null);
      rogueSrc?.setData(empty);
      frontsSrc?.setData(empty);
      crestsSrc?.setData(empty);
    }
  }, [
    mapReady,
    showOceanLayer,
    showOceanCurrents,
    showTideStations,
    showRogueWaves,
    oceanLive,
    globalGrid,
    committedGridStepIdx,
    committedHourRefMs,
  ]);

  // Crisp floating numeric station values (stable across micro-zooms; only swaps grid at zoom 4.2 HD threshold)
  const useHdStationGrid = resolveUseHdStationGrid(cameraState.zoom, regionalGrid !== null);
  useEffect(() => {
    const map = mapRef.current;
    stationMarkersRef.current.forEach((m) => m.remove());
    stationMarkersRef.current = [];

    if (!map || !mapReady || !showStations || !primaryBadgeLayer) {
      return;
    }

    const useHdGrid = useHdStationGrid;
    const activeGrid = useHdGrid ? regionalGrid : globalGrid;
    if (!activeGrid) return;

    const rows = activeGrid.rows ?? activeGrid.gridSize;
    const cols = activeGrid.cols ?? activeGrid.gridSize;
    const t = Math.min(committedGridStepIdx, Math.max(0, activeGrid.times.length - 1));
    const rowStep = useHdGrid ? 2 : 2;
    const colStep = useHdGrid ? 2 : 3;

    const nextMarkers: maplibregl.Marker[] = [];

    for (let r = 0; r < rows; r += rowStep) {
      for (let c = 0; c < cols; c += colStep) {
        const pt = activeGrid.points[r * cols + c];
        if (!pt) continue;

        let badgeHtml = '—';
        let badgeBg = 'rgba(4, 9, 20, 0.84)';
        let badgeColor = '#f8fafc';
        let badgeBorder = 'rgba(255, 255, 255, 0.22)';

        if (primaryBadgeLayer === 'temperature') {
          const tempC = pt.temperatures[t];
          if (tempC === null || tempC === undefined || !Number.isFinite(tempC)) continue;
          badgeHtml = formatTempShort(tempC, unit);
          if (tempC < 0) {
            badgeColor = '#7dd3fc';
            badgeBorder = 'rgba(56, 189, 248, 0.48)';
          } else if (tempC < 11) {
            badgeColor = '#38bdf8';
            badgeBorder = 'rgba(56, 189, 248, 0.42)';
          } else if (tempC < 21) {
            badgeColor = '#a7f3d0';
            badgeBorder = 'rgba(52, 211, 153, 0.44)';
          } else if (tempC < 29) {
            badgeColor = '#fcd34d';
            badgeBorder = 'rgba(251, 191, 36, 0.5)';
          } else {
            badgeColor = '#fb7185';
            badgeBorder = 'rgba(251, 113, 133, 0.55)';
          }
        } else if (primaryBadgeLayer === 'wind') {
          const rot = Math.round(pt.windDirections[t] ?? 0);
          const spd = Math.round(
            unit === 'imperial' ? (pt.windSpeeds[t] ?? 0) * 0.621 : pt.windSpeeds[t] ?? 0
          );
          badgeHtml = `<span style="display:inline-block;transform:rotate(${rot}deg);margin-right:3px;">↑</span>${spd}`;
        } else if (primaryBadgeLayer === 'precipitation') {
          const pVal = pt.precipitations[t] ?? 0;
          if (pVal < 0.1) continue;
          badgeHtml = formatPrecip(pVal, unit);
          badgeBg = 'rgba(2, 132, 199, 0.88)';
          badgeBorder = 'rgba(125, 211, 252, 0.55)';
        } else if (primaryBadgeLayer === 'pressure') {
          badgeHtml = `${Math.round(pt.pressures[t] ?? 1013)}`;
        } else if (primaryBadgeLayer === 'clouds') {
          badgeHtml = `${Math.round(pt.cloudCovers[t] ?? 0)}%`;
        } else if (primaryBadgeLayer === 'uv') {
          const uv = pt.uvIndices[t] ?? 0;
          if (uv < 0.5) continue;
          badgeHtml = `UV ${uv.toFixed(0)}`;
        } else if (primaryBadgeLayer === 'cape') {
          const cp = pt.capes[t] ?? 0;
          if (cp < 50) continue;
          badgeHtml = `${Math.round(cp)}`;
        } else if (primaryBadgeLayer === 'aqi') {
          const aqiVal = pt.eaqis[t];
          if (aqiVal === null || aqiVal === undefined) continue;
          badgeHtml = `${Math.round(aqiVal)}`;
        }

        const el = document.createElement('button');
        el.type = 'button';
        el.dataset.testid = 'map-value-badge';
        el.style.background = badgeBg;
        el.style.color = badgeColor;
        el.style.fontFamily = 'JetBrains Mono, monospace';
        el.style.fontSize = primaryBadgeLayer === 'temperature' ? '11px' : '10px';
        el.style.fontWeight = '700';
        el.style.lineHeight = '1';
        el.style.padding = primaryBadgeLayer === 'temperature' ? '3px 6px' : '2px 5px';
        el.style.borderRadius = '6px';
        el.style.whiteSpace = 'nowrap';
        el.style.border = `1px solid ${badgeBorder}`;
        el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.48)';
        el.style.cursor = 'pointer';
        el.innerHTML = badgeHtml;

        el.addEventListener('click', (evt) => {
          evt.stopPropagation();
          activePopupRef.current?.remove();
          activePopupRef.current = new maplibregl.Popup({ offset: 10 })
            .setLngLat([pt.longitude, pt.latitude])
            .setHTML(
              `<div style="font-size:12px;line-height:1.55;">
                <div style="font-family:JetBrains Mono,monospace;font-weight:600;margin-bottom:2px;">${pt.latitude.toFixed(2)}°, ${pt.longitude.toFixed(2)}°</div>
                <div>Temp. : <strong>${formatTemp(pt.temperatures[t], unit, 1)}</strong></div>
                <div>Vent : <strong>${formatWind(pt.windSpeeds[t], unit)}</strong> (raf. ${formatWind(pt.windGusts[t], unit)}, ${degreesToCompassFr(pt.windDirections[t])})</div>
                <div>Pluie : <strong>${formatPrecip(pt.precipitations[t], unit)}</strong> · Neige ${(pt.snowfalls[t] ?? 0).toFixed(1)} cm</div>
                <div>Pression : <strong>${formatPressure(pt.pressures[t], unit)}</strong> · Nuages ${Math.round(pt.cloudCovers[t] ?? 0)}%</div>
                <div>UV : <strong>${(pt.uvIndices[t] ?? 0).toFixed(1)}</strong> · CAPE ${Math.round(pt.capes[t] ?? 0)} J/kg</div>
              </div>`
            )
            .addTo(map);
        });

        const marker = new maplibregl.Marker({ element: el, opacityWhenCovered: '0' })
          .setLngLat([pt.longitude, pt.latitude])
          .addTo(map);
        nextMarkers.push(marker);
      }
    }

    stationMarkersRef.current = nextMarkers;
  }, [mapReady, showStations, primaryBadgeLayer, useHdStationGrid, globalGrid, regionalGrid, committedGridStepIdx, unit]);

  const radarFrameTimeLabel = currentRadarFrame
    ? safeFormatDateFr(currentRadarFrame.time * 1000, { hour: '2-digit', minute: '2-digit' })
    : '—';

  const cameraAltKm = estimateCameraAltitudeKm(cameraState.zoom, cameraState.lat);
  const cameraAltLabel =
    cameraAltKm >= 1000
      ? `${Math.round(cameraAltKm).toLocaleString('fr-FR')} km`
      : cameraAltKm >= 10
        ? `${Math.round(cameraAltKm)} km`
        : `${cameraAltKm.toFixed(1)} km`;

  const handleToggleCoreOverlay = (key: CoreOverlayKey) => {
    setActiveCoreOverlays((prev) => {
      const nextEnabled = !prev[key];
      if (key === 'temperature' && nextEnabled) {
        setShowStations(true);
      }
      return {
        ...prev,
        [key]: nextEnabled,
      };
    });
  };

  const handleToggleWeatherMaster = () => {
    const anyOn =
      activeCoreKeys.length > 0 || showAtmosphericDepth || showStations;
    if (anyOn) {
      setActiveCoreOverlays({
        temperature: false,
        clouds: false,
        precipitation: false,
        wind: false,
        uv: false,
      });
      setShowAtmosphericDepth(false);
      setShowStations(false);
    } else {
      setActiveCoreOverlays({
        temperature: false,
        clouds: true,
        precipitation: true,
        wind: true,
        uv: false,
      });
    }
  };

  const handleToggleExtraMaster = () => {
    if (extraOverlay) {
      setExtraOverlay(null);
    } else {
      handleSelectExtraOverlay('radar');
    }
  };

  const handleToggleOceanMaster = () => {
    const res = toggleCategoryMaster(showOceanLayer, {
      currents: showOceanCurrents,
      tides: showTideStations,
      rogueWaves: showRogueWaves,
    });
    setShowOceanLayer(res.masterEnabled);
    setShowOceanCurrents(res.items.currents);
    setShowTideStations(res.items.tides);
    setShowRogueWaves(res.items.rogueWaves);
  };

  const handleToggleOceanItem = (key: OceanItemKey) => {
    const res = toggleCategorizedItem(
      showOceanLayer,
      {
        currents: showOceanCurrents,
        tides: showTideStations,
        rogueWaves: showRogueWaves,
      },
      key
    );
    setShowOceanLayer(res.masterEnabled);
    setShowOceanCurrents(res.items.currents);
    setShowTideStations(res.items.tides);
    setShowRogueWaves(res.items.rogueWaves);
  };

  const handleToggleEventsMaster = () => {
    const res = toggleCategoryMaster(showEvents, eventCategories);
    setShowEvents(res.masterEnabled);
    setEventCategories(res.items);
  };

  const handleToggleEventCategory = (cat: GlobalEventCategory) => {
    const res = toggleCategorizedItem(showEvents, eventCategories, cat);
    setShowEvents(res.masterEnabled);
    setEventCategories(res.items);
  };

  const handleToggleSpaceMaster = () => {
    const res = toggleCategoryMaster(showSpaceOnGlobe, spaceCategories);
    setShowSpaceOnGlobe(res.masterEnabled);
    setSpaceCategories(res.items);
  };

  const handleToggleSpaceCategory = (cat: SpaceCategoryKey) => {
    const res = toggleCategorizedItem(showSpaceOnGlobe, spaceCategories, cat);
    setShowSpaceOnGlobe(res.masterEnabled);
    setSpaceCategories(res.items);
  };

  const handleToggleSpaceEvent = (item: SpaceEventFilterItem) => {
    if (!showSpaceOnGlobe) setShowSpaceOnGlobe(true);
    if (!spaceCategories[item.category]) {
      setSpaceCategories((prev) => ({ ...prev, [item.category]: true }));
      setDisabledSpaceEventIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      return;
    }
    setDisabledSpaceEventIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
  };

  const handleSetAllSpaceEvents = (enableAll: boolean) => {
    if (enableAll) {
      setShowSpaceOnGlobe(true);
      setSpaceCategories({ ...DEFAULT_SPACE_CATEGORY_FILTERS });
      setDisabledSpaceEventIds(new Set());
    } else {
      setDisabledSpaceEventIds(new Set(spaceEventCatalog.map((e) => e.id)));
    }
  };

  const handleFocusSpaceEvent = (item: SpaceEventFilterItem) => {
    if (!showSpaceOnGlobe) setShowSpaceOnGlobe(true);
    if (!spaceCategories[item.category]) {
      setSpaceCategories((prev) => ({ ...prev, [item.category]: true }));
    }
    if (disabledSpaceEventIds.has(item.id)) {
      setDisabledSpaceEventIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
    setAutoSpin(false);
    mapRef.current?.flyTo({
      center: [item.lon, item.lat],
      zoom: item.zoom,
      pitch: item.zoom <= 2.4 ? 14 : 26,
      duration: 1200,
    });
  };

  const handleSelectExtraOverlay = (key: ExtraOverlayKey) => {
    setPlaying(false);
    setExtraOverlay((prev) => {
      const next = prev === key ? null : key;
      if (next === 'aqi' && mapRef.current) {
        const targetLat = location?.latitude ?? 46.8;
        const targetLon = location?.longitude ?? 2.4;
        if (mapRef.current.getZoom() < 4.5) {
          mapRef.current.flyTo({ center: [targetLon, targetLat], zoom: 6.2, duration: 1100 });
        }
        fetchRegionalHd(targetLat, targetLon, 3.6, true);
      }
      return next;
    });
  };

  const handleClearAllOverlays = () => {
    setPlaying(false);
    setActiveCoreOverlays({
      temperature: false,
      clouds: false,
      precipitation: false,
      wind: false,
      uv: false,
    });
    setShowAtmosphericDepth(false);
    setShowStations(false);
    setExtraOverlay(null);
    setShowOceanLayer(false);
    setShowEvents(false);
    setShowSpaceOnGlobe(false);
  };

  const handleShowEverythingOnGlobe = () => {
    setIsGlobe(true);
    setShowSpaceOnGlobe(true);
    setSpaceCategories({ ...DEFAULT_SPACE_CATEGORY_FILTERS });
    setDisabledSpaceEventIds(new Set());
    setShowEvents(true);
    setEventCategories(createEventCategoryFilters(true));
    setShowOceanLayer(true);
    setShowOceanCurrents(true);
    setShowTideStations(true);
    setShowRogueWaves(true);
    setShowDayNight(true);
    setShowAtmosphericDepth(true);
    setShowStations(true);
    setActiveCoreOverlays({
      temperature: true,
      clouds: true,
      precipitation: true,
      wind: true,
      uv: false,
    });
    setOverlayOpacities((prev) => ({
      ...prev,
      temperature: 0.46,
      clouds: 0.92,
      precipitation: 0.86,
      wind: 0.64,
    }));
    const map = mapRef.current;
    if (map && map.getZoom() > 2.6) {
      map.flyTo({ center: [6, 26], zoom: 1.45, pitch: 0, bearing: 0, duration: 1300 });
    }
  };

  const handleFlyToSpaceCoords = useCallback(
    (lat: number, lon: number, zoom: number, title: string, subtitle?: string) => {
      const map = mapRef.current;
      if (!map) return;
      setAutoSpin(false);
      setIsGlobe(true);
      setShowSpaceOnGlobe(true);
      setTilted3D(false);
      map.flyTo({ center: [lon, lat], zoom, pitch: 0, bearing: 0, duration: 1450 });
      activePopupRef.current?.remove();
      activePopupRef.current = new maplibregl.Popup({ offset: 14, maxWidth: '280px' })
        .setLngLat([lon, lat])
        .setHTML(
          `<div style="font-size:12px;line-height:1.45;">
            <div style="font-weight:700;color:#0f172a;margin-bottom:2px;">${escapeHtml(title)}</div>
            ${subtitle ? `<div style="font-family:JetBrains Mono,monospace;font-size:11px;color:#334155;">${escapeHtml(subtitle)}</div>` : ''}
          </div>`
        )
        .addTo(map);
    },
    []
  );

  const handleFlyToPlanet = () => {
    const map = mapRef.current;
    if (!map) return;
    onClearFocusTarget?.();
    setIsGlobe(true);
    setTilted3D(false);
    map.flyTo({ center: [6, 24], zoom: 1.9, pitch: 0, bearing: 0, duration: 1300 });
  };

  const handleFlyToOrbitSpace = () => {
    const map = mapRef.current;
    if (!map) return;
    onClearFocusTarget?.();
    setIsGlobe(true);
    setShowSpaceOnGlobe(true);
    setTilted3D(false);
    setShowDayNight(true);
    map.flyTo({ center: [8, 28], zoom: 1.05, pitch: 0, bearing: 0, duration: 1500 });
  };

  const handleFlyToLocation = () => {
    const map = mapRef.current;
    if (!map || !location) return;
    onClearFocusTarget?.();
    setAutoSpin(false);
    setTilted3D(true);
    map.flyTo({
      center: [location.longitude, location.latitude],
      zoom: 9.2,
      pitch: 52,
      bearing: 0,
      duration: 1600,
    });
  };

  const handleFlyToSearchResult = (loc: GeoLocation) => {
    const map = mapRef.current;
    setEarthSearch('');
    setEarthSearchResults([]);
    setAutoSpin(false);
    if (!map) return;
    setTilted3D(true);
    setClickedLoc(loc);
    setClickedReading(null);
    fetchJsonSafe<PointWeatherReading>(
      `/api/weather/point?lat=${loc.latitude.toFixed(4)}&lon=${loc.longitude.toFixed(4)}`,
      { fallbackError: 'Point météo recherché indisponible.' }
    )
      .then((data) => {
        if (data) setClickedReading(data);
      })
      .catch(() => {});
    fetchRegionalHd(loc.latitude, loc.longitude, 0.72, true);
    map.flyTo({
      center: [loc.longitude, loc.latitude],
      zoom: 8.6,
      pitch: 36,
      bearing: 0,
      duration: 1500,
    });
  };

  const handleFlyToLandmark = (lm: (typeof QUICK_3D_VIEWS)[number]) => {
    const map = mapRef.current;
    if (!map) return;
    setAutoSpin(false);
    setTerrain3D(true);
    handleClearAllOverlays();
    setTilted3D(true);
    map.flyTo({
      center: [lm.lon, lm.lat],
      zoom: lm.zoom,
      pitch: lm.pitch,
      bearing: lm.bearing,
      duration: 1900,
    });
  };

  const handleToggleTilt3D = () => {
    const map = mapRef.current;
    if (!map) return;
    const nextPitch = tilted3D ? 0 : 58;
    setTilted3D(!tilted3D);
    map.easeTo({ pitch: nextPitch, duration: 650 });
  };

  const handleToggleFullscreen = async () => {
    const el = stageWrapperRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const handleStepForecast = (delta: number) => {
    if (forecastStepsCount <= 1) return;
    setPlaying(false);
    jumpForecastStep(safeForecastStep + delta, true);
  };

  const activeSummaryLabels = [
    ...activeCoreKeys.map((k) => CORE_OVERLAY_META.find((m) => m.id === k)?.shortLabel ?? k),
    ...(extraOverlay
      ? [EXTRA_OVERLAY_OPTIONS.find((m) => m.id === extraOverlay)?.label ?? extraOverlay]
      : []),
  ];

  // Buffer bar percentages for the timeline slider visual indicator
  const playheadPct =
    forecastStepsCount > 1 ? (safeForecastStep / (forecastStepsCount - 1)) * 100 : 0;
  const bufferEndPct =
    forecastStepsCount > 1
      ? Math.min(100, ((safeForecastStep + bufferedAheadSteps) / (forecastStepsCount - 1)) * 100)
      : 0;

  return (
    <div className="space-y-3">
      {/* Full-Visual 3D Orbital Globe Viewport (Zero bulky top bar, icon-first floating HUD) */}
      <section
        ref={stageWrapperRef}
        aria-label="Globe 3D Google Earth et carte météo interactive"
        className={`relative rounded-2xl sm:rounded-xl overflow-hidden border border-slate-800/80 globe-space-stage ${
          isFullscreen ? 'h-screen w-screen rounded-none border-0' : ''
        }`}
      >
        <div
          ref={mapContainerRef}
          className={`w-full ${isFullscreen ? 'h-screen' : 'h-[calc(100dvh-204px)] min-h-[440px] sm:h-[82vh] sm:min-h-[650px] sm:max-h-[900px]'}`}
          data-testid="interactive-map"
        />

        {mapError && (
          <div
            role="alert"
            className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/88 p-4"
          >
            <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 text-center space-y-4 shadow-xl">
              <AlertTriangle className="w-7 h-7 text-amber-400 mx-auto" aria-hidden="true" />
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-white">
                  Affichage 3D temporairement indisponible
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">{mapError}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMapError(null);
                  setMapRetryKey((k) => k + 1);
                }}
                className="min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-500 inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Relancer la carte</span>
              </button>
            </div>
          </div>
        )}

        {/* Integrated 3D Orbital Space & Magnetosphere Canvas Layer (collapsed minimal trigger by default) */}
        <OrbitalSpaceOverlay
          spaceWeather={spaceWeather}
          location={effectiveEarthReference}
          fallbackCenter={{ lat: cameraState.lat, lon: cameraState.lon }}
          localCloudCoverPct={sampledLocalAtmosphere.cloudsPct}
          localUvIndex={sampledLocalAtmosphere.uvVal}
          orbitalFactor={orbitalState.factor}
          isOrbitalMode={orbitalState.isOrbitalMode && showSpaceOnGlobe && anySpaceCategoryActive}
          hasPlaybackBar={true}
          liveAnimationsEnabled={liveSpaceAnim}
          showMagnetosphere={
            showSpaceOnGlobe && (spaceCategories.magnetosphere || spaceCategories.solarWind)
          }
          activeTopic={activeOrbitalTopic}
          selectedSpacePoint={selectedSpacePoint}
          onSelectTopic={setActiveOrbitalTopic}
          onClearSelectedPoint={() => setSelectedSpacePoint(null)}
          onFlyToGlobeCoords={handleFlyToSpaceCoords}
          onStartGuidedTour={() => {
            setGuidedTourAutoPlay(true);
            flyToGuidedStop(0);
          }}
          onOpenSpaceTab={onOpenSpaceTab}
          onAskAi={onAskAi}
        />

        {/* ZERO-LATENCY 3D-PROJECTED ASTEROID, BOLIDE & ISS CALLOUT TAGS (DOM transform driven directly from WebGL camera!) */}
        {isGlobe && showSpaceOnGlobe && space3dAnchors.length > 0 && (
          <div
            data-testid="space-3d-anchors-overlay"
            className="hidden sm:block absolute inset-0 z-15 pointer-events-none overflow-hidden"
          >
            {space3dAnchors.map((anchor) => {
              const isBolideHovered =
                anchor.kind === 'bolide' && activeBolideId === anchor.eventId;
              return (
                <button
                  key={anchor.id}
                  ref={(el) => {
                    if (el) {
                      spaceAnchorElsRef.current.set(anchor.id, el);
                    } else {
                      spaceAnchorElsRef.current.delete(anchor.id);
                    }
                  }}
                  type="button"
                  data-testid={`space-3d-pin-${anchor.id}`}
                  onMouseEnter={() => {
                    if (anchor.kind === 'bolide') {
                      setHoveredBolideId(anchor.eventId);
                    }
                  }}
                  onMouseLeave={() => {
                    if (anchor.kind === 'bolide') {
                      setHoveredBolideId((curr) => (curr === anchor.eventId ? null : curr));
                    }
                  }}
                  onFocus={() => {
                    if (anchor.kind === 'bolide') {
                      setHoveredBolideId(anchor.eventId);
                    }
                  }}
                  onBlur={() => {
                    if (anchor.kind === 'bolide') {
                      setHoveredBolideId((curr) => (curr === anchor.eventId ? null : curr));
                    }
                  }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    const pt: SpaceGlobePointProperties = {
                      id: anchor.kind === 'bolide' ? anchor.eventId : anchor.id,
                      kind: anchor.kind === 'bolide' ? 'fireball' : anchor.kind,
                      topic: anchor.kind === 'asteroid' ? 'asteroids' : 'iss_bolides',
                      title:
                        anchor.kind === 'asteroid'
                          ? `Astéroïde ${anchor.label}`
                          : anchor.kind === 'iss'
                            ? 'Station Spatiale Internationale (ISS)'
                            : anchor.label,
                      subtitle: anchor.metricLine,
                      detail: anchor.statusLine,
                      color: anchor.accentHex,
                      scale: 1,
                      lat: anchor.lat,
                      lon: anchor.lon,
                    };
                    setSelectedEvent(null);
                    setSelectedSpacePoint(pt);
                    setGlobeContextCard(buildSpacePointGlobeContextCard(pt, spaceWeatherRef.current));
                  }}
                  style={{ opacity: 0, pointerEvents: 'none', willChange: 'transform' }}
                  className={`absolute top-0 left-0 -translate-y-1/2 px-2 py-1 rounded-lg backdrop-blur-md shadow-lg text-left transition-opacity duration-100 cursor-pointer group ${
                    isBolideHovered
                      ? 'bg-[#1a1008]/92 border border-amber-400/80 ring-1 ring-amber-400/40'
                      : 'bg-[#070D1B]/86 hover:bg-[#0D1730]/94 border border-white/14 hover:border-white/35'
                  }`}
                >
                  <span className="flex items-center gap-1.5 leading-none">
                    <span
                      className="w-2 h-2 rounded-full shrink-0 ring-2 ring-white/25"
                      style={{ backgroundColor: anchor.accentHex }}
                      aria-hidden="true"
                    />
                    <span className="text-[10.5px] font-bold text-white whitespace-nowrap">
                      {anchor.label}
                    </span>
                    {anchor.hazardous && (
                      <span className="text-[9px] font-mono font-bold text-rose-300 uppercase">
                        PHA
                      </span>
                    )}
                  </span>
                  <span className="block mt-0.5 text-[9.5px] font-mono tabular-nums text-sky-200 whitespace-nowrap leading-tight">
                    {anchor.metricLine}
                  </span>
                  <span className="block text-[9px] font-mono text-slate-400 whitespace-nowrap leading-tight">
                    {isBolideHovered ? 'Trajectoire 3D active' : anchor.statusLine}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Dedicated 3D MapLibre Seismic & Tsunami Shockwave Propagation Component */}
        <GlobeShockwaveController
          map={mapRef.current}
          mapReady={mapReady}
          events={filteredGlobalEvents}
          enabled={showEvents}
          isSoftwareGl={isSoftwareWebGl()}
          isInteractingRef={isUserInteractingRef}
          manualTrigger={shockwaveManualTrigger}
          onFocusEpicenter={(lat, lon) => {
            const map = mapRef.current;
            if (!map) return;
            if (autoSpinRafRef.current) {
              cancelAnimationFrame(autoSpinRafRef.current);
              autoSpinRafRef.current = null;
            }
            setAutoSpin(false);
            setTilted3D(true);
            map.flyTo({ center: [lon, lat], zoom: 4.3, pitch: 38, duration: 1100 });
          }}
        />

        {/* Compact Wind vs Ocean Currents Dual Separation Legend when both are active */}
        {activeCoreOverlays.wind && showOceanLayer && showOceanCurrents && !globeContextCard && (
          <div
            data-testid="wind-ocean-separation-legend"
            className="hidden sm:flex pointer-events-none absolute bottom-12 right-3 z-10 items-center gap-3 rounded-lg bg-slate-950/80 backdrop-blur-md border border-white/12 px-2.5 py-1.5 text-[10px] text-slate-200 shadow-lg"
          >
            <div className="flex items-center gap-1.5">
              <span
                className="inline-block w-6 h-1.5 rounded-full"
                style={{ background: 'linear-gradient(90deg, #e2e8f0, #818cf8, #c084fc)' }}
                aria-hidden="true"
              />
              <span className="font-medium text-indigo-200">Vent (air)</span>
            </div>
            <span aria-hidden="true" className="text-white/20">|</span>
            <div className="flex items-center gap-1.5">
              <span
                className="inline-block w-6 h-1.5 rounded-full"
                style={{ background: 'linear-gradient(90deg, #10b981, #fbbf24, #f43f5e)' }}
                aria-hidden="true"
              />
              <span className="font-medium text-emerald-200">Courants (mer · froid/chaud)</span>
            </div>
          </div>
        )}

        {/* Interactive Floating Contextual Card with Real-Height Altitude & Trajectory Diagram */}
        {globeContextCard && (
          <GlobeContextCard
            card={globeContextCard}
            spaceWeather={spaceWeather}
            referenceTimeMs={referenceTimeMs}
            onClose={() => {
              setGlobeContextCard(null);
              setSelectedEvent(null);
            }}
            onFocus3D={(lat, lon, zoom, pitch = 34) => {
              const map = mapRef.current;
              if (!map) return;
              setAutoSpin(false);
              setTilted3D(pitch >= 22);
              map.flyTo({ center: [lon, lat], zoom, pitch, duration: 1350 });
            }}
            onOpenLocationWeather={(lat, lon, label, country) => {
              const evLoc: GeoLocation = {
                name: label,
                country: country || 'Zone événement',
                latitude: lat,
                longitude: lon,
              };
              onAddLocation(evLoc);
              onSelectLocation(evLoc, true);
            }}
            onOpenSpaceDetails={
              globeContextCard.spaceTopic
                ? () => {
                    const targetTopic = globeContextCard.spaceTopic!;
                    setGlobeContextCard(null);
                    setActiveOrbitalTopic(targetTopic);
                  }
                : undefined
            }
            onTriggerShockwave={
              globeContextCard.kind === 'weather-event' && globeContextCard.rawEvent
                ? () => {
                    const ev = globeContextCard.rawEvent!;
                    if (ev.category === 'earthquake' || ev.category === 'tsunami') {
                      setShockwaveManualTrigger({
                        event: ev,
                        nonce: Date.now(),
                      });
                    } else {
                      setSecondaryHazardWaveTrigger({
                        event: ev,
                        startedAtMs: performance.now(),
                        durationMs: 10_000,
                        nonce: Date.now(),
                      });
                    }
                  }
                : globeContextCard.kind === 'rogue-wave'
                  ? () => {
                      setRogueWaveTrigger({
                        id: globeContextCard.id,
                        lat: globeContextCard.lat,
                        lon: globeContextCard.lon,
                        startedAtMs: performance.now(),
                        durationMs: 10_000,
                        nonce: Date.now(),
                      });
                    }
                  : undefined
            }
            onAskAi={onAskAi}
          />
        )}

        {/* Floating Cinematic 3D Guided Tour Story Card */}
        {guidedTourStepIdx !== null && !globeContextCard && guidedTourStops[guidedTourStepIdx] && (
          <div
            data-testid="guided-space-tour-card"
            className="absolute top-14 sm:top-3 left-2.5 right-2.5 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-30 sm:w-[420px] rounded-xl bg-[#050b18]/94 border border-emerald-400/40 shadow-2xl px-3.5 py-2.5 text-white space-y-2 animate-view-enter"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono tabular-nums text-emerald-300">
                {guidedTourStops[guidedTourStepIdx].stepNumber}/{guidedTourStops.length}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setGuidedTourAutoPlay((a) => !a)}
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-mono text-slate-200 cursor-pointer"
                >
                  {guidedTourAutoPlay ? 'Pause' : 'Auto'}
                </button>
                <button
                  type="button"
                  onClick={() => setGuidedTourStepIdx(null)}
                  aria-label="Fermer la visite guidée 3D"
                  className="p-1 rounded hover:bg-white/15 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-white">
                {guidedTourStops[guidedTourStepIdx].title}
              </h3>
              <p className="text-[11px] font-mono tabular-nums text-sky-300">
                {guidedTourStops[guidedTourStepIdx].subtitle}
              </p>
              <p className="text-xs text-slate-300 leading-snug pt-0.5">
                {guidedTourStops[guidedTourStepIdx].description}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setGuidedTourAutoPlay(false);
                  flyToGuidedStop(guidedTourStepIdx - 1);
                }}
                aria-label="Étape précédente"
                className="min-h-[30px] px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-1" aria-hidden="true">
                {guidedTourStops.map((st, idx) => (
                  <span
                    key={st.id}
                    className={`h-1.5 rounded-full transition-opacity ${
                      idx === guidedTourStepIdx ? 'w-4 bg-emerald-400' : 'w-1.5 bg-white/25'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setGuidedTourAutoPlay(false);
                  flyToGuidedStop(guidedTourStepIdx + 1);
                }}
                data-testid="guided-tour-next-btn"
                aria-label="Étape suivante"
                className="min-h-[30px] px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Floating Search Input (Fullscreen only — avoids duplicating LocationToolbar search in standard view) + Zone Drawer */}
        <div className="absolute top-2.5 sm:top-3 left-2.5 sm:left-3 z-20 w-[184px] sm:w-[228px] pointer-events-none">
          {isFullscreen && (
            <div className="relative flex items-center bg-[#070D1B]/86 backdrop-blur-md border border-white/12 rounded-xl shadow-lg pointer-events-auto">
              <Search className="w-3.5 h-3.5 text-slate-400 ml-2.5 shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={earthSearch}
                onChange={(e) => setEarthSearch(e.target.value)}
                placeholder="Lieu..."
                aria-label="Rechercher un lieu sur le globe 3D"
                className="w-full min-w-0 bg-transparent text-base sm:text-xs text-white placeholder:text-slate-400 px-2 py-1.5 sm:py-2 focus:outline-none"
              />
              {earthSearch ? (
                <button
                  type="button"
                  onClick={() => {
                    setEarthSearch('');
                    setEarthSearchResults([]);
                  }}
                  aria-label="Effacer la recherche"
                  className="p-1.5 text-slate-400 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : location ? (
                <button
                  type="button"
                  onClick={handleFlyToLocation}
                  title={`Centrer sur ${location.name}`}
                  aria-label={`Centrer sur ${location.name}`}
                  className="p-1.5 mr-0.5 text-sky-400 hover:text-sky-300 cursor-pointer shrink-0"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          )}

          {isFullscreen && (earthSearchResults.length > 0 || earthSearching) && (
            <div className="mt-1.5 w-[min(280px,calc(100vw-24px))] bg-[#070D1B]/94 backdrop-blur-md border border-white/14 rounded-xl shadow-xl overflow-hidden pointer-events-auto">
              {earthSearching ? (
                <div className="px-3 py-2 text-xs text-slate-300">Recherche…</div>
              ) : (
                <ul className="divide-y divide-white/10">
                  {earthSearchResults.map((res, idx) => (
                    <li key={`${res.latitude}-${res.longitude}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => handleFlyToSearchResult(res)}
                        className="w-full text-left px-3 py-2 hover:bg-sky-600/30 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{res.name}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {[res.admin1, res.country].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <span className="text-[10px] font-mono text-sky-300 shrink-0">→</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Optional Zone Analysis Drawer (opened only from Calques) */}
          {zoneAnalysisOpen && zoneAnalysis && (
            <div
              data-testid="map-zone-analysis-panel"
              className="mt-2 ml-12 w-[calc(100vw-72px)] max-w-[296px] max-h-[360px] overflow-y-auto rounded-xl bg-[#070D1B]/94 backdrop-blur-md border border-white/14 shadow-2xl p-3 text-white space-y-2.5 pointer-events-auto"
            >
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Zone · ~{zoneAnalysis.meshSpacingKm} km
                </span>
                <button
                  type="button"
                  onClick={() => setZoneAnalysisOpen(false)}
                  aria-label="Fermer l'analyse de zone"
                  className="w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                <div className="rounded-lg bg-white/[0.04] border border-white/10 p-1.5">
                  <span className="text-slate-400 block">ΔT</span>
                  <span className="font-semibold text-white">
                    {zoneAnalysis.tempMinC !== null && zoneAnalysis.tempMaxC !== null
                      ? `${formatTempShort(zoneAnalysis.tempMinC, unit)} → ${formatTempShort(zoneAnalysis.tempMaxC, unit)}`
                      : '—'}
                  </span>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 p-1.5">
                  <span className="text-slate-400 block">Vent</span>
                  <span className="font-semibold text-white">
                    {formatWind(zoneAnalysis.windMaxKmh, unit)} · {zoneAnalysis.dominantWindCompass}
                  </span>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 p-1.5">
                  <span className="text-slate-400 block">Pluie</span>
                  <span className="font-semibold text-cyan-300">
                    {zoneAnalysis.rainMaxMmH >= 0.08
                      ? `${formatPrecip(zoneAnalysis.rainMaxMmH, unit)}/h`
                      : 'Sec'}
                  </span>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 p-1.5">
                  <span className="text-slate-400 block">Pression</span>
                  <span className="font-semibold text-white">
                    {zoneAnalysis.pressureMinHpa !== null ? `${zoneAnalysis.pressureMinHpa} hPa` : '—'}
                  </span>
                </div>
              </div>
              {zoneAnalysis.rainPeakPoint && (
                <button
                  type="button"
                  onClick={() => {
                    const pt = zoneAnalysis.rainPeakPoint;
                    if (!pt || !mapRef.current) return;
                    setAutoSpin(false);
                    setActiveCoreOverlays((prev) => ({ ...prev, precipitation: true }));
                    const targetZoom = Math.max(cameraState.zoom, 5.6);
                    fetchRegionalHd(pt.lat, pt.lon, targetZoom >= 7 ? 2.2 : 5.8, true);
                    mapRef.current.flyTo({
                      center: [pt.lon, pt.lat],
                      zoom: targetZoom,
                      duration: 1300,
                    });
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-[11px] font-medium text-cyan-100 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" aria-hidden="true" />
                  <span>Cœur pluvieux</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Minimal Top-Right Floating Camera & Unified Filter Bar (ALL filters in one single place) */}
        <div
          className="absolute top-2.5 sm:top-3 right-[56px] sm:right-[54px] z-20 flex flex-col items-end"
          data-testid="map-3d-layer-selector"
        >
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#070D1B]/86 backdrop-blur-md border border-white/12 shadow-xl">
            <button
              type="button"
              onClick={() => setIsGlobe((v) => !v)}
              aria-pressed={isGlobe}
              aria-label={isGlobe ? 'Passer en carte 2D' : 'Passer en globe 3D'}
              title={isGlobe ? 'Globe 3D (cliquer pour 2D)' : 'Carte 2D (cliquer pour Globe 3D)'}
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                isGlobe
                  ? 'bg-sky-500/28 text-sky-300 border border-sky-400/50'
                  : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
              }`}
            >
              {isGlobe ? (
                <Globe className="w-4 h-4" aria-hidden="true" />
              ) : (
                <MapFlatIcon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleTilt3D}
              aria-pressed={tilted3D}
              aria-label={tilted3D ? 'Vue verticale' : 'Incliner la vue 3D'}
              title={tilted3D ? 'Vue dessus' : 'Incliner 3D'}
              className={`hidden sm:flex w-8 h-8 rounded-lg items-center justify-center transition-colors cursor-pointer ${
                tilted3D
                  ? 'bg-sky-500/28 text-sky-300 border border-sky-400/50'
                  : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
              }`}
            >
              <Compass className="w-4 h-4" aria-hidden="true" />
            </button>

            {isGlobe && (
              <button
                type="button"
                onClick={() => setAutoSpin((v) => !v)}
                aria-pressed={autoSpin}
                aria-label="Rotation automatique du globe"
                title="Rotation orbitale"
                className={`hidden sm:flex w-8 h-8 rounded-lg items-center justify-center transition-colors cursor-pointer ${
                  autoSpin
                    ? 'bg-sky-500/28 text-sky-300 border border-sky-400/50'
                    : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
                }`}
              >
                <RotateCw className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowDayNight((v) => !v)}
              aria-pressed={showDayNight}
              aria-label="Éclairage solaire Jour/Nuit"
              title="Éclairage Jour/Nuit"
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                showDayNight
                  ? 'bg-indigo-500/28 text-indigo-300 border border-indigo-400/50'
                  : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
              }`}
            >
              <Sun className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="toggle-layer-panel"
              onClick={() => setLayerPanelOpen((o) => !o)}
              aria-expanded={layerPanelOpen}
              aria-label="Ouvrir le panneau unifié des filtres"
              title="Filtres (météo, marin, événements, spatial, satellite)"
              className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                layerPanelOpen
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline text-xs font-medium">Filtres</span>
              {totalActiveLayersCount > 0 && (
                <span className="text-[10px] font-mono font-bold tabular-nums">
                  {totalActiveLayersCount}
                </span>
              )}
            </button>
          </div>

          {layerPanelOpen && (
            <UnifiedMapFilterPanel
              totalActiveFiltersCount={totalActiveLayersCount}
              isEarthPure={isEarthPure}
              onClose={() => setLayerPanelOpen(false)}
              onShowEverything={handleShowEverythingOnGlobe}
              onClearAll={handleClearAllOverlays}
              baseStyle={baseStyle}
              baseStyleLabels={BASE_STYLES}
              onSelectBaseStyle={setBaseStyle}
              terrain3D={terrain3D}
              onToggleTerrain3D={() => setTerrain3D((v) => !v)}
              liveSpaceAnim={liveSpaceAnim}
              onToggleLiveAnim={() => setLiveSpaceAnim((v) => !v)}
              guidedTourActive={guidedTourStepIdx !== null}
              onToggleGuidedTour={() => {
                setLayerPanelOpen(false);
                if (guidedTourStepIdx !== null) {
                  setGuidedTourStepIdx(null);
                } else {
                  setGuidedTourAutoPlay(true);
                  flyToGuidedStop(0);
                }
              }}
              onFlyToOrbit={() => {
                setLayerPanelOpen(false);
                handleFlyToOrbitSpace();
              }}
              autoTimeSync={autoTimeSync}
              onToggleAutoTimeSync={() => setAutoTimeSync((v) => !v)}
              hasZoneAnalysis={Boolean(zoneAnalysis)}
              onToggleZoneAnalysis={() => {
                setZoneAnalysisOpen((o) => !o);
                setLayerPanelOpen(false);
              }}
              quickViews={QUICK_3D_VIEWS}
              onFlyToLandmark={(lm) => {
                setLayerPanelOpen(false);
                handleFlyToLandmark(lm);
              }}
              coreOverlayMeta={CORE_OVERLAY_META}
              activeCoreOverlays={activeCoreOverlays}
              overlayOpacities={overlayOpacities}
              dynamicScales={dynamicScales}
              onToggleWeatherMaster={handleToggleWeatherMaster}
              onToggleCoreOverlay={handleToggleCoreOverlay}
              onChangeOverlayOpacity={(key, opacity) =>
                setOverlayOpacities((prev) => ({ ...prev, [key]: opacity }))
              }
              showPrecipVectors={showPrecipVectors}
              precipVectorCount={precipVectorCount}
              onTogglePrecipVectors={() => setShowPrecipVectors((v) => !v)}
              showAtmosphericDepth={showAtmosphericDepth}
              atmosphericDepthOpacity={atmosphericDepthOpacity}
              localAirDensityKgM3={localDepthMetrics.airDensityKgM3}
              onToggleAtmosphericDepth={() => setShowAtmosphericDepth((v) => !v)}
              onChangeAtmosphericDepthOpacity={setAtmosphericDepthOpacity}
              showStations={showStations}
              onToggleStations={() => setShowStations((v) => !v)}
              extraOptions={EXTRA_OVERLAY_OPTIONS}
              extraOverlay={extraOverlay}
              extraOpacity={extraOpacity}
              onToggleExtraMaster={handleToggleExtraMaster}
              onSelectExtraOverlay={handleSelectExtraOverlay}
              onChangeExtraOpacity={setExtraOpacity}
              showOceanLayer={showOceanLayer}
              oceanItems={{
                currents: showOceanCurrents,
                tides: showTideStations,
                rogueWaves: showRogueWaves,
              }}
              oceanLive={oceanLive}
              onToggleOceanMaster={handleToggleOceanMaster}
              onToggleOceanItem={handleToggleOceanItem}
              showEvents={showEvents}
              eventCategories={eventCategories}
              allGlobalEvents={globalAnalysis?.events ?? []}
              onToggleEventsMaster={handleToggleEventsMaster}
              onToggleEventCategory={handleToggleEventCategory}
              showSpaceOnGlobe={showSpaceOnGlobe}
              spaceCategories={spaceCategories}
              spaceEventCatalog={spaceEventCatalog}
              disabledSpaceEventIds={disabledSpaceEventIds}
              enabledSpaceEventCount={enabledSpaceEventCount}
              activeBolideId={activeBolideId}
              onHoverBolideId={(id) =>
                setHoveredBolideId((curr) => (id === null ? (curr ? null : curr) : id))
              }
              onToggleSpaceMaster={handleToggleSpaceMaster}
              onToggleSpaceCategory={handleToggleSpaceCategory}
              onToggleSpaceEvent={handleToggleSpaceEvent}
              onSetAllSpaceEvents={handleSetAllSpaceEvents}
              onFocusSpaceEvent={handleFocusSpaceEvent}
            />
          )}
        </div>

        {/* Fullscreen Button (Desktop right side below MapLibre Nav Control) */}
        <div className="hidden sm:block absolute top-[122px] right-[10px] z-20">
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
            aria-label={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
            className="w-[34px] h-[34px] rounded-xl bg-[#070D1B]/86 backdrop-blur-md text-slate-200 border border-white/15 shadow-xl flex items-center justify-center hover:bg-white/12 hover:text-white transition-colors cursor-pointer touch-press"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Quiet Single-Line Mono Telemetry (Updated via DOM ref — zero React re-renders!) */}
        <div
          className="absolute bottom-3 left-3 z-20 hidden lg:inline-flex items-center gap-2 px-2 py-0.5 rounded-md bg-[#050b18]/82 text-slate-300 border border-white/12 text-[10px] font-mono tabular-nums pointer-events-none"
          data-testid="map-precision-hud"
        >
          <span ref={hudCoordTextRef}>
            {formatLatLonHud(cameraState.lat, cameraState.lon)} · {cameraAltLabel}
          </span>
          {(globalGridLoading || regionalLoading || frameLoading) && (
            <Loader2 className="w-2.5 h-2.5 animate-spin text-sky-400" aria-hidden="true" />
          )}
        </div>

        {/* ULTRA-SLIM SINGLE-ROW FLOATING TIMELINE SCRUBBER (ALWAYS AVAILABLE!) */}
        <div
          className="absolute bottom-2.5 sm:bottom-3 inset-x-2.5 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-20 sm:w-[calc(100%-28px)] max-w-[540px] rounded-xl bg-[#070D1B]/88 backdrop-blur-md border border-white/12 shadow-2xl px-2.5 py-1.5 text-white"
          data-testid="map-3d-playback-bar"
        >
            {transportMode === 'forecast' ? (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <button
                  type="button"
                  data-testid="map-play-pause-btn"
                  onClick={() => setPlaying((p) => !p)}
                  disabled={forecastStepsCount <= 1}
                  aria-label={
                    playing ? 'Mettre en pause l’animation météo' : 'Lancer l’animation météo'
                  }
                  title={playing ? 'Pause' : 'Animer'}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  {playing ? (
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleStepForecast(-1)}
                  disabled={safeForecastStep <= 0}
                  aria-label="Reculer d'une échéance"
                  className="w-7 h-7 hidden sm:flex items-center justify-center rounded-md border border-white/12 text-slate-300 hover:bg-white/10 disabled:opacity-35 shrink-0 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepForecast(1)}
                  disabled={safeForecastStep >= forecastStepsCount - 1}
                  aria-label="Avancer d'une échéance"
                  className="w-7 h-7 hidden sm:flex items-center justify-center rounded-md border border-white/12 text-slate-300 hover:bg-white/10 disabled:opacity-35 shrink-0 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setPlaybackSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))
                  }
                  aria-label={`Vitesse ${playbackSpeed}×`}
                  title="Changer la vitesse de lecture"
                  className="px-1.5 h-7 text-[10px] font-mono font-semibold rounded-md bg-white/8 hover:bg-white/16 border border-white/12 text-sky-300 shrink-0 cursor-pointer"
                >
                  {playbackSpeed}×
                </button>

                <div className="relative flex-1 flex items-center min-w-[60px] sm:min-w-[100px]">
                  <div className="absolute left-0 right-0 h-1.5 rounded-full bg-white/12 overflow-hidden pointer-events-none">
                    <div
                      className="h-full bg-emerald-400/45 transition-all duration-300"
                      style={{
                        marginLeft: `${playheadPct}%`,
                        width: `${Math.max(0, bufferEndPct - playheadPct)}%`,
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, forecastStepsCount - 1)}
                    value={safeForecastStep}
                    onChange={(e) => {
                      setPlaying(false);
                      jumpForecastStep(Number(e.target.value), false);
                    }}
                    onMouseUp={(e) => {
                      jumpForecastStep(Number((e.target as HTMLInputElement).value), true);
                    }}
                    onTouchEnd={(e) => {
                      jumpForecastStep(Number((e.target as HTMLInputElement).value), true);
                    }}
                    className="relative z-10 w-full h-2 sm:h-1.5 accent-sky-400 cursor-pointer bg-transparent"
                    aria-label="Curseur temporel des prévisions météo 3D"
                  />
                </div>

                <span
                  data-testid="map-timeline-label"
                  className="text-[10px] sm:text-[11px] font-mono tabular-nums font-semibold text-sky-300 whitespace-nowrap truncate max-w-[185px] sm:max-w-none sm:shrink-0"
                >
                  {formatForecastStepLabel(
                    previewForecastIsoUtc,
                    baseForecastIsoUtc,
                    liveNowMs,
                    safeForecastStep === safeCommittedStep ? subStepFrac : 0
                  )}
                </span>
              </div>
            ) : transportMode === 'nasa' ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause' : 'Animer 7 jours'}
                  className="w-8 h-8 rounded-lg bg-sky-500 hover:bg-sky-400 text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="range"
                  min={1}
                  max={7}
                  value={8 - nasaDayOffset}
                  onChange={(e) => {
                    setPlaying(false);
                    setNasaDayOffset(8 - Number(e.target.value));
                  }}
                  className="flex-1 h-1.5 accent-sky-400 cursor-pointer"
                  aria-label="Date satellite NASA GIBS"
                />
                <span className="text-[11px] font-mono font-semibold text-sky-300 whitespace-nowrap shrink-0">
                  {gibsDate}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  disabled={activeRadarFrames.length <= 1}
                  aria-label={playing ? 'Pause' : 'Animer radar'}
                  className="w-8 h-8 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, activeRadarFrames.length - 1)}
                  value={safeRadarIdx}
                  onChange={(e) => {
                    setPlaying(false);
                    setRadarFrameIndex(Number(e.target.value));
                  }}
                  className="flex-1 h-1.5 accent-sky-400 cursor-pointer"
                  aria-label="Chronologie radar temps réel"
                />
                <span className="text-[11px] font-mono font-semibold text-sky-300 whitespace-nowrap shrink-0">
                  {radarFrameTimeLabel}
                </span>
              </div>
            )}
          </div>
      </section>

      {/* Selected Event Banner */}
      {selectedEvent && (
        <section className="bg-white dark:bg-[#111827] border border-orange-300 dark:border-orange-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-orange-600 dark:text-orange-400">
              {getEventCategoryMeta(selectedEvent.category).label} · {selectedEvent.source}
              {selectedEvent.country ? ` · ${selectedEvent.country}` : ''}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {selectedEvent.title}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {selectedEvent.description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const evLoc: GeoLocation = {
                name: selectedEvent.country || selectedEvent.title.slice(0, 28),
                country: selectedEvent.country || 'Zone événement',
                latitude: selectedEvent.latitude,
                longitude: selectedEvent.longitude,
              };
              onAddLocation(evLoc);
              onSelectLocation(evLoc, true);
            }}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 whitespace-nowrap cursor-pointer"
          >
            Ouvrir la météo complète de cette zone
          </button>
        </section>
      )}

      {/* Click-on-Earth Inspection Banner with Live Point Measurements */}
      {clickedLoc && (
        <section className="bg-white dark:bg-[#111827] border border-sky-200 dark:border-sky-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <MapPin className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {resolvingClick ? 'Identification du lieu sur le globe…' : clickedLoc.name}
                {clickedLoc.country && !resolvingClick ? `, ${clickedLoc.country}` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  {clickedLoc.latitude.toFixed(4)}°, {clickedLoc.longitude.toFixed(4)}°
                </span>
                {clickedReading && (
                  <>
                    <span className="text-slate-900 dark:text-white font-semibold">
                      Temp. {formatTemp(clickedReading.temperatureC, unit, 1)}
                    </span>
                    <span>
                      Vent {formatWind(clickedReading.windSpeedKmh, unit)}
                      {clickedReading.windDirectionDeg !== null
                        ? ` ${degreesToCompassFr(clickedReading.windDirectionDeg)}`
                        : ''}
                    </span>
                    <span>Pluie {formatPrecip(clickedReading.precipitationMm, unit)}</span>
                    {clickedReading.uvIndex !== null && (
                      <span>UV {clickedReading.uvIndex.toFixed(1)}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onAddLocation(clickedLoc);
                setClickedLoc(null);
                setClickedReading(null);
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ajouter à mes lieux</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onAddLocation(clickedLoc);
                onSelectLocation(clickedLoc, true);
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 cursor-pointer"
            >
              Charger la météo complète ici
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
