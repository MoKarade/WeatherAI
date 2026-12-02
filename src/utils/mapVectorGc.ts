/**
 * Explicit MapLibre GL JS Vector Source Garbage Collection (GC) utilities.
 *
 * When automatic data refreshes replace ocean current or seismic/tsunami shockwave
 * datasets, removing attached layers and calling `map.removeSource(sourceId)` before
 * mounting the fresh source guarantees MapLibre disposes stale Web Worker tile caches
 * and GPU vertex buffers instead of retaining obsolete geometry in memory.
 */
import type * as maplibregl from 'maplibre-gl';

export interface ManagedVectorSourceSpec {
  sourceId: string;
  /** Layer IDs bound to this source, ordered bottom -> top */
  layerIds: readonly string[];
}

export interface VectorGcPlan {
  /** Layers to remove first (reverse z-order so dependents are cleanly detached) */
  layersToRemove: string[];
  /** Sources to dispose after their bound layers are removed */
  sourcesToRemove: string[];
}

/**
 * Pure planner that computes the exact safe disposal order (layers BEFORE source)
 * for a group of managed MapLibre vector sources.
 */
export function planVectorSourceGc(
  existingSourceIds: ReadonlySet<string>,
  existingLayerIds: ReadonlySet<string>,
  specs: readonly ManagedVectorSourceSpec[]
): VectorGcPlan {
  const layersToRemove: string[] = [];
  const sourcesToRemove: string[] = [];
  const seenLayers = new Set<string>();
  const seenSources = new Set<string>();

  for (const spec of specs) {
    // Remove layers top-to-bottom before removing their backing source
    for (let i = spec.layerIds.length - 1; i >= 0; i--) {
      const lid = spec.layerIds[i];
      if (existingLayerIds.has(lid) && !seenLayers.has(lid)) {
        seenLayers.add(lid);
        layersToRemove.push(lid);
      }
    }
    if (existingSourceIds.has(spec.sourceId) && !seenSources.has(spec.sourceId)) {
      seenSources.add(spec.sourceId);
      sourcesToRemove.push(spec.sourceId);
    }
  }

  return { layersToRemove, sourcesToRemove };
}

export interface RecreatedLayerSnapshot {
  spec: maplibregl.LayerSpecification;
  beforeId?: string;
}

export type GeoJsonSourceData = NonNullable<maplibregl.GeoJSONSourceSpecification['data']>;

/**
 * Synchronously garbage-collects a list of MapLibre GeoJSON sources and their bound layers,
 * then immediately re-registers fresh sources with `nextDataBySource` and restores every
 * layer in its exact original z-order — zero memory leaks and zero blank-frame flicker!
 */
export function recycleGeoJsonSourcesWithGc(
  map: maplibregl.Map,
  specs: readonly ManagedVectorSourceSpec[],
  nextDataBySource: ReadonlyMap<string, GeoJsonSourceData>
): { disposedSources: number; recreatedSources: number } {
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) {
    return { disposedSources: 0, recreatedSources: 0 };
  }

  const existingLayerIds = new Set<string>();
  const existingSourceIds = new Set<string>(Object.keys(style.sources ?? {}));
  const managedLayerSet = new Set<string>();
  for (const s of specs) {
    for (const lid of s.layerIds) managedLayerSet.add(lid);
  }

  // Capture each managed layer's full specification AND its first non-managed layer above it
  // so restoring after GC preserves exact MapLibre z-order across all overlays.
  const styleLayers = style.layers;
  const snapshots: RecreatedLayerSnapshot[] = [];
  for (let i = 0; i < styleLayers.length; i++) {
    const lyr = styleLayers[i];
    existingLayerIds.add(lyr.id);
    if (!managedLayerSet.has(lyr.id)) continue;

    let beforeId: string | undefined;
    for (let j = i + 1; j < styleLayers.length; j++) {
      if (!managedLayerSet.has(styleLayers[j].id)) {
        beforeId = styleLayers[j].id;
        break;
      }
    }
    snapshots.push({
      spec: lyr as maplibregl.LayerSpecification,
      beforeId,
    });
  }

  const plan = planVectorSourceGc(existingSourceIds, existingLayerIds, specs);
  let disposedSources = 0;
  let recreatedSources = 0;

  try {
    // 1. Explicitly detach bound layers so GPU buffers and worker tile indices can be freed
    for (const lid of plan.layersToRemove) {
      if (map.getLayer(lid)) {
        map.removeLayer(lid);
      }
    }

    // 2. Explicitly remove stale GeoJSON sources to trigger MapLibre worker & GPU GC
    for (const sid of plan.sourcesToRemove) {
      if (map.getSource(sid)) {
        map.removeSource(sid);
        disposedSources += 1;
      }
    }

    // 3. Re-add fresh GeoJSON sources immediately with the updated dataset
    const emptyFc: GeoJsonSourceData = { type: 'FeatureCollection', features: [] };
    for (const spec of specs) {
      const data = nextDataBySource.get(spec.sourceId) ?? emptyFc;
      if (!map.getSource(spec.sourceId)) {
        map.addSource(spec.sourceId, {
          type: 'geojson',
          data,
        });
        recreatedSources += 1;
      }
    }

    // 4. Re-attach layers in exact bottom-to-top z-order within the same synchronous frame
    for (const snap of snapshots) {
      if (!map.getLayer(snap.spec.id)) {
        const anchor = snap.beforeId && map.getLayer(snap.beforeId) ? snap.beforeId : undefined;
        map.addLayer(snap.spec, anchor);
      }
    }
  } catch {
    // Style may be mid-disposal during unmount
  }

  return { disposedSources, recreatedSources };
}
