import { useCallback, useEffect, useRef, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { Activity, Crosshair, RotateCcw, Waves, X } from 'lucide-react';
import type { GlobalWeatherEvent } from '../types/weather';
import {
  buildShockwaveFrame,
  createShockwaveBurstFromEvent,
  type ActiveShockwaveBurst,
  type ShockwaveFrameResult,
} from '../utils/shockwaveAnimation';
import {
  getWorkerSafeGeoJsonCadence,
  shouldClearGeoJsonSource,
} from '../utils/layerStabilizer';
import { clamp01, lerpShockwaveFrames } from '../utils/vectorLerp';
import {
  recycleGeoJsonSourcesWithGc,
  type ManagedVectorSourceSpec,
} from '../utils/mapVectorGc';

const RINGS_SOURCE_ID = 'alert-shockwave-rings-source';
const FILL_SOURCE_ID = 'alert-shockwave-fill-source';
const EPICENTER_SOURCE_ID = 'alert-shockwave-epicenter-source';

const FILL_LAYER_ID = 'alert-shockwave-fill-layer';
const GLOW_LAYER_ID = 'alert-shockwave-glow-layer';
const RING_LAYER_ID = 'alert-shockwave-ring-layer';
const EPICENTER_PULSE_LAYER_ID = 'alert-shockwave-epicenter-pulse-layer';
const EPICENTER_LABEL_LAYER_ID = 'alert-shockwave-epicenter-label-layer';

const SHOCKWAVE_GC_SPECS: readonly ManagedVectorSourceSpec[] = [
  { sourceId: FILL_SOURCE_ID, layerIds: [FILL_LAYER_ID] },
  { sourceId: RINGS_SOURCE_ID, layerIds: [GLOW_LAYER_ID, RING_LAYER_ID] },
  {
    sourceId: EPICENTER_SOURCE_ID,
    layerIds: [EPICENTER_PULSE_LAYER_ID, EPICENTER_LABEL_LAYER_ID],
  },
];

interface GlobeShockwaveControllerProps {
  map: maplibregl.Map | null;
  mapReady: boolean;
  events: GlobalWeatherEvent[];
  enabled: boolean;
  isSoftwareGl: boolean;
  isInteractingRef: React.MutableRefObject<boolean>;
  /** Explicit user-requested wave trigger (e.g. clicking "Jouer l'onde" on a tsunami/earthquake card) */
  manualTrigger?: { event: GlobalWeatherEvent; nonce: number } | null;
  onFocusEpicenter?: (lat: number, lon: number, title: string) => void;
}

const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] };

export function GlobeShockwaveController({
  map,
  mapReady,
  events,
  enabled,
  isSoftwareGl,
  isInteractingRef,
  manualTrigger,
  onFocusEpicenter,
}: GlobeShockwaveControllerProps) {
  const mapRef = useRef<maplibregl.Map | null>(map);
  mapRef.current = map;
  const burstsRef = useRef<ActiveShockwaveBurst[]>([]);
  const seededRef = useRef<boolean>(false);
  const layersInstalledRef = useRef<boolean>(false);
  const prevKeyframeRef = useRef<{ frame: ShockwaveFrameResult; ts: number } | null>(null);
  const nextKeyframeRef = useRef<{ frame: ShockwaveFrameResult; ts: number } | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(false);
  const [activeTelemetry, setActiveTelemetry] = useState<
    ShockwaveFrameResult['telemetry'][number] | null
  >(null);

  // Install dedicated MapLibre sources & 3D-globe-compatible shockwave layers once map is ready
  useEffect(() => {
    if (!map || !mapReady) return;

    const ensureSourcesAndLayers = () => {
      try {
        if (!map.getSource(RINGS_SOURCE_ID)) {
          map.addSource(RINGS_SOURCE_ID, { type: 'geojson', data: EMPTY_FC });
        }
        if (!map.getSource(FILL_SOURCE_ID)) {
          map.addSource(FILL_SOURCE_ID, { type: 'geojson', data: EMPTY_FC });
        }
        if (!map.getSource(EPICENTER_SOURCE_ID)) {
          map.addSource(EPICENTER_SOURCE_ID, { type: 'geojson', data: EMPTY_FC });
        }

        const beforeLayer = map.getLayer('events-points-layer')
          ? 'events-points-layer'
          : undefined;

        if (!map.getLayer(FILL_LAYER_ID)) {
          map.addLayer(
            {
              id: FILL_LAYER_ID,
              type: 'fill',
              source: FILL_SOURCE_ID,
              paint: {
                'fill-color': ['get', 'color'],
                'fill-opacity': ['get', 'opacity'],
                'fill-opacity-transition': { duration: 0, delay: 0 },
              },
            },
            beforeLayer
          );
        }

        if (!map.getLayer(GLOW_LAYER_ID)) {
          map.addLayer(
            {
              id: GLOW_LAYER_ID,
              type: 'line',
              source: RINGS_SOURCE_ID,
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': ['get', 'glowColor'],
                'line-width': ['+', ['get', 'width'], 4.5],
                'line-opacity': ['*', ['get', 'opacity'], 0.34],
                'line-opacity-transition': { duration: 0, delay: 0 },
                'line-blur': 3.5,
              },
            },
            beforeLayer
          );
        }

        if (!map.getLayer(RING_LAYER_ID)) {
          map.addLayer(
            {
              id: RING_LAYER_ID,
              type: 'line',
              source: RINGS_SOURCE_ID,
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': ['get', 'color'],
                'line-width': ['get', 'width'],
                'line-opacity': ['get', 'opacity'],
                'line-opacity-transition': { duration: 0, delay: 0 },
              },
            },
            beforeLayer
          );
        }

        if (!map.getLayer(EPICENTER_PULSE_LAYER_ID)) {
          map.addLayer({
            id: EPICENTER_PULSE_LAYER_ID,
            type: 'circle',
            source: EPICENTER_SOURCE_ID,
            paint: {
              'circle-radius': ['get', 'pulseRadius'],
              'circle-radius-transition': { duration: 0, delay: 0 },
              'circle-color': ['get', 'color'],
              'circle-opacity': ['*', ['get', 'pulseOpacity'], 0.25],
              'circle-opacity-transition': { duration: 0, delay: 0 },
              'circle-stroke-color': ['get', 'color'],
              'circle-stroke-width': 2.0,
              'circle-stroke-opacity': ['get', 'pulseOpacity'],
              'circle-stroke-opacity-transition': { duration: 0, delay: 0 },
            },
          });
        }

        if (!map.getLayer(EPICENTER_LABEL_LAYER_ID)) {
          map.addLayer({
            id: EPICENTER_LABEL_LAYER_ID,
            type: 'symbol',
            source: EPICENTER_SOURCE_ID,
            minzoom: 1.5,
            layout: {
              'text-field': ['get', 'label'],
              'text-size': 10,
              'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
              'text-offset': [0, 1.45],
              'text-allow-overlap': false,
              'text-optional': true,
            },
            paint: {
              'text-color': '#ffffff',
              'text-halo-color': 'rgba(2, 6, 23, 0.92)',
              'text-halo-width': 1.5,
            },
          });
        }

        layersInstalledRef.current = true;
      } catch {
        // Style might still be transitioning
      }
    };

    ensureSourcesAndLayers();
    map.on('styledata', ensureSourcesAndLayers);

    return () => {
      map.off('styledata', ensureSourcesAndLayers);
      layersInstalledRef.current = false;
      prevKeyframeRef.current = null;
      nextKeyframeRef.current = null;
      try {
        for (const lid of [
          EPICENTER_LABEL_LAYER_ID,
          EPICENTER_PULSE_LAYER_ID,
          RING_LAYER_ID,
          GLOW_LAYER_ID,
          FILL_LAYER_ID,
        ]) {
          if (map.getLayer(lid)) map.removeLayer(lid);
        }
        for (const sid of [EPICENTER_SOURCE_ID, FILL_SOURCE_ID, RINGS_SOURCE_ID]) {
          if (map.getSource(sid)) map.removeSource(sid);
        }
      } catch {
        // Map may already be disposed
      }
    };
  }, [map, mapReady]);

  // Garbage-collect stale MapLibre shockwave vector sources on automatic feed refreshes.
  // Shockwave animations NEVER play automatically — they are strictly on-demand via user click ("Jouer l'onde").
  useEffect(() => {
    if (!events || events.length === 0) return;
    const isInitial = !seededRef.current;
    seededRef.current = true;

    if (!isInitial && mapRef.current && layersInstalledRef.current) {
      prevKeyframeRef.current = null;
      nextKeyframeRef.current = null;
      recycleGeoJsonSourcesWithGc(
        mapRef.current,
        SHOCKWAVE_GC_SPECS,
        new Map([
          [FILL_SOURCE_ID, EMPTY_FC],
          [RINGS_SOURCE_ID, EMPTY_FC],
          [EPICENTER_SOURCE_ID, EMPTY_FC],
        ])
      );
    }
  }, [events]);

  // Support explicit user replay / simulation of any earthquake or tsunami event
  useEffect(() => {
    if (!manualTrigger?.event) return;
    const now = performance.now();
    const burst = createShockwaveBurstFromEvent(manualTrigger.event, now, {
      isNewAlert: true,
      loopAmbient: false,
      durationMs: manualTrigger.event.category === 'tsunami' ? 12_000 : 10_000,
    });
    const others = burstsRef.current.filter((b) => b.eventId !== burst.eventId);
    burstsRef.current = [burst, ...others].slice(0, 5);
    prevKeyframeRef.current = null;
    nextKeyframeRef.current = null;
    setBannerDismissed(false);
  }, [manualTrigger]);

  // Smooth LERP-interpolated shockwave propagation loop:
  // Computes exact geodesic keyframes at a coarse interval and linearly interpolates
  // ring/fill/epicenter coordinates smoothly on intermediate frames for silky fluid expansion.
  useEffect(() => {
    if (!map || !mapReady) return;
    const clearSources = () => {
      prevKeyframeRef.current = null;
      nextKeyframeRef.current = null;
      try {
        (map.getSource(RINGS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
        (map.getSource(FILL_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
        (map.getSource(EPICENTER_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
      } catch {
        // ignore disposed map
      }
    };

    if (!enabled) {
      clearSources();
      setActiveTelemetry(null);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { shockwaveTickMs } = getWorkerSafeGeoJsonCadence(isSoftwareGl, reducedMotion);
    const keyframeSpanMs = reducedMotion ? shockwaveTickMs : isSoftwareGl ? 520 : 240;
    const renderTickMs = reducedMotion
      ? shockwaveTickMs
      : isSoftwareGl
        ? Math.max(150, Math.round(shockwaveTickMs * 0.5))
        : 64;
    const ringSegments = isSoftwareGl ? 28 : 48;
    let lastDrawTs = -renderTickMs;
    let lastUiTs = -400;
    let sourcesCleared = false;
    let frameTickCount = 0;
    let rafId = 0;

    const step = (ts: number) => {
      rafId = requestAnimationFrame(step);
      if (document.hidden || !layersInstalledRef.current) return;
      // Avoid GeoJSON worker re-tessellation while user drags/zooms for rock-solid pan/zoom stability
      if (isInteractingRef.current && lastDrawTs > 0) return;
      if (ts - lastDrawTs < renderTickMs) return;
      lastDrawTs = ts;

      // Prune completed one-shot bursts while keeping ambient active monitoring bursts
      const prevCount = burstsRef.current.length;
      burstsRef.current = burstsRef.current.filter(
        (b) => b.loopAmbient || ts - b.startedAtMs < b.durationMs
      );
      if (burstsRef.current.length !== prevCount) {
        prevKeyframeRef.current = null;
        nextKeyframeRef.current = null;
      }

      if (burstsRef.current.length === 0) {
        if (shouldClearGeoJsonSource(false, sourcesCleared)) {
          clearSources();
          sourcesCleared = true;
        }
        if (ts - lastUiTs >= 400) {
          lastUiTs = ts;
          setActiveTelemetry(null);
        }
        return;
      }

      sourcesCleared = false;
      frameTickCount += 1;

      // Advance geodesic keyframe pair whenever the current interpolation window completes
      if (!prevKeyframeRef.current || !nextKeyframeRef.current || ts >= nextKeyframeRef.current.ts) {
        const startFrame =
          nextKeyframeRef.current && ts - nextKeyframeRef.current.ts < keyframeSpanMs * 1.5
            ? nextKeyframeRef.current
            : { frame: buildShockwaveFrame(burstsRef.current, ts, ringSegments), ts };
        const endTs = Math.max(ts + keyframeSpanMs, startFrame.ts + keyframeSpanMs);
        prevKeyframeRef.current = startFrame;
        nextKeyframeRef.current = {
          frame: buildShockwaveFrame(burstsRef.current, endTs, ringSegments),
          ts: endTs,
        };
      }

      const prevKf = prevKeyframeRef.current;
      const nextKf = nextKeyframeRef.current;
      const alpha = clamp01((ts - prevKf.ts) / Math.max(1, nextKf.ts - prevKf.ts));
      const frame = lerpShockwaveFrames(prevKf.frame, nextKf.frame, alpha);

      try {
        (map.getSource(RINGS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
          frame.rings
        );
        (map.getSource(FILL_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
          frame.fills
        );
        // Update epicenter pulse every 2nd tick so symbol labels stay completely rock-solid without blinking
        if (frameTickCount % 2 === 1) {
          (map.getSource(EPICENTER_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
            frame.epicenters
          );
        }
      } catch {
        // ignore transient map state
      }

      if (ts - lastUiTs >= 240) {
        lastUiTs = ts;
        const primary =
          frame.telemetry.find((t) => t.isNewAlert) ?? frame.telemetry[0] ?? null;
        setActiveTelemetry(primary);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [map, mapReady, enabled, isSoftwareGl, isInteractingRef]);

  const handleReplay = useCallback(() => {
    const targetId = activeTelemetry?.eventId;
    const matched =
      events.find((e) => e.id === targetId) ??
      events.find((e) => e.category === 'tsunami' || e.category === 'earthquake');
    if (!matched) return;
    const now = performance.now();
    const fresh = createShockwaveBurstFromEvent(matched, now, {
      isNewAlert: true,
      loopAmbient: false,
      durationMs: matched.category === 'tsunami' ? 12_000 : 10_000,
    });
    const others = burstsRef.current.filter((b) => b.eventId !== fresh.eventId);
    burstsRef.current = [fresh, ...others].slice(0, 5);
    prevKeyframeRef.current = null;
    nextKeyframeRef.current = null;
    setBannerDismissed(false);
  }, [activeTelemetry?.eventId, events]);

  if (!enabled || bannerDismissed || !activeTelemetry) return null;

  const isTsunami = activeTelemetry.kind === 'tsunami';

  return (
    <div
      data-testid="shockwave-alert-banner"
      className="pointer-events-auto absolute top-14 sm:top-3 left-14 sm:left-16 right-3 sm:right-auto sm:max-w-[355px] z-20 rounded-xl bg-slate-950/92 backdrop-blur-md border border-white/16 shadow-2xl px-3 py-2 text-white"
    >
      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
            isTsunami
              ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
              : 'bg-rose-500/20 border-rose-400/50 text-rose-300'
          }`}
        >
          {isTsunami ? (
            <Waves className="w-4 h-4 animate-pulse" aria-hidden="true" />
          ) : (
            <Activity className="w-4 h-4 animate-pulse" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`text-[10px] font-semibold uppercase tracking-wider truncate ${
                isTsunami ? 'text-cyan-300' : 'text-amber-300'
              }`}
            >
              {isTsunami ? 'Onde de choc · Tsunami' : 'Onde sismique en direct'}
            </span>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Masquer le moniteur d’onde de choc"
              className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <p className="text-xs font-semibold text-white truncate mt-0.5">
            {activeTelemetry.title}
          </p>

          <p className="text-[11px] font-mono tabular-nums text-slate-300 mt-0.5">
            {isTsunami ? (
              <>
                Crête frontale{' '}
                <span className="text-cyan-300 font-semibold">
                  {activeTelemetry.primaryFrontKm} km
                </span>
                {activeTelemetry.secondaryFrontKm
                  ? ` · Train ${activeTelemetry.secondaryFrontKm} km`
                  : ''}
              </>
            ) : (
              <>
                Onde P{' '}
                <span className="text-amber-300 font-semibold">
                  {activeTelemetry.primaryFrontKm} km
                </span>
                {activeTelemetry.secondaryFrontKm ? (
                  <>
                    {' · '}Onde S{' '}
                    <span className="text-rose-300 font-semibold">
                      {activeTelemetry.secondaryFrontKm} km
                    </span>
                  </>
                ) : null}
              </>
            )}
          </p>

          <div className="mt-1.5 flex items-center gap-1.5">
            {onFocusEpicenter && (
              <button
                type="button"
                data-testid="shockwave-focus-btn"
                onClick={() =>
                  onFocusEpicenter(
                    activeTelemetry.latitude,
                    activeTelemetry.longitude,
                    activeTelemetry.title
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/10 hover:bg-white/20 text-white border border-white/15 cursor-pointer"
              >
                <Crosshair className="w-3 h-3" aria-hidden="true" />
                <span>Centrer</span>
              </button>
            )}
            <button
              type="button"
              data-testid="shockwave-replay-btn"
              onClick={handleReplay}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border cursor-pointer ${
                isTsunami
                  ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border-cyan-400/40'
                  : 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border-rose-400/40'
              }`}
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Rejouer l’onde</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
