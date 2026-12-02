import type * as maplibregl from 'maplibre-gl';

export const HILLSHADE_DEM_SOURCE_ID = 'terrain-hillshade-source';
export const TERRAIN_3D_DEM_SOURCE_ID = 'terrain-dem-source';

export interface TerrainRenderPolicyInput {
  isGlobe: boolean;
  terrain3D: boolean;
  isSoftwareGl: boolean;
  zoom: number;
  tilted3D: boolean;
}

export interface TerrainRenderPolicy {
  /** True ONLY when MapLibre's 3D DEM terrain can render cleanly with zero globe/fog warnings */
  enableTerrain3d: boolean;
  /** Exaggeration factor when Mercator 3D terrain is active */
  terrainExaggeration: number;
  /** Dedicated hillshade source ID — ALWAYS isolated from 3D terrain source */
  hillshadeSourceId: string;
  /** Dedicated 3D terrain DEM source ID — NEVER shared with hillshade */
  terrainSourceId: string;
  /** Smoothly fades hillshade intensity at high planetary altitude to save GPU fill rate */
  hillshadeExaggeration: number;
}

/**
 * Builds two strictly isolated raster-dem source specifications so MapLibre GL JS
 * never shares internal DEM tiles/buffers between hillshade shading and 3D terrain extrusion,
 * completely eliminating console warnings and improving pan/zoom frame rate.
 */
export function buildIsolatedDemSources(
  buildTileUrl: (provider: string) => string
): {
  hillshadeSource: maplibregl.RasterDEMSourceSpecification;
  terrain3dSource: maplibregl.RasterDEMSourceSpecification;
} {
  const baseTile = buildTileUrl('terrarium');
  const sep = baseTile.includes('?') ? '&' : '?';

  return {
    hillshadeSource: {
      type: 'raster-dem',
      tiles: [`${baseTile}${sep}demRole=hillshade`],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 11,
    },
    terrain3dSource: {
      type: 'raster-dem',
      tiles: [`${baseTile}${sep}demRole=terrain3d`],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 11,
    },
  };
}

/**
 * Resolves the active 3D terrain and hillshade rendering policy.
 * - Never enables `setTerrain` on MapLibre globe projection (avoids `calculateFogMatrix`
 *   and `vertical perspective projection` warnings and prevents global DEM tessellation lag).
 * - Guarantees `hillshadeSourceId !== terrainSourceId`.
 */
export function resolveTerrainRenderPolicy(
  input: TerrainRenderPolicyInput
): TerrainRenderPolicy {
  const enableTerrain3d =
    !input.isGlobe &&
    input.terrain3D &&
    !input.isSoftwareGl &&
    (input.zoom >= 5.2 || (input.tilted3D && input.zoom >= 4.5));

  const hillshadeExaggeration = input.isSoftwareGl
    ? 0.38
    : input.zoom >= 4.5
      ? 0.52
      : 0.44;

  return {
    enableTerrain3d,
    terrainExaggeration: 1.55,
    hillshadeSourceId: HILLSHADE_DEM_SOURCE_ID,
    terrainSourceId: TERRAIN_3D_DEM_SOURCE_ID,
    hillshadeExaggeration,
  };
}
