import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIsolatedDemSources,
  HILLSHADE_DEM_SOURCE_ID,
  resolveTerrainRenderPolicy,
  TERRAIN_3D_DEM_SOURCE_ID,
} from './globeTerrainConfig';

test('buildIsolatedDemSources creates strictly distinct tile URLs and source IDs for hillshade and 3D terrain', () => {
  assert.notEqual(HILLSHADE_DEM_SOURCE_ID, TERRAIN_3D_DEM_SOURCE_ID);

  const { hillshadeSource, terrain3dSource } = buildIsolatedDemSources(
    (p) => `https://example.com/api/tiles/${p}/{z}/{x}/{y}`
  );

  assert.equal(hillshadeSource.type, 'raster-dem');
  assert.equal(terrain3dSource.type, 'raster-dem');
  assert.equal(hillshadeSource.encoding, 'terrarium');
  assert.equal(terrain3dSource.encoding, 'terrarium');
  assert.notEqual(hillshadeSource.tiles?.[0], terrain3dSource.tiles?.[0]);
  assert.ok(hillshadeSource.tiles?.[0].includes('demRole=hillshade'));
  assert.ok(terrain3dSource.tiles?.[0].includes('demRole=terrain3d'));
});

test('resolveTerrainRenderPolicy disables setTerrain on globe projection and enables it on zoomed Mercator view', () => {
  const globeZoomed = resolveTerrainRenderPolicy({
    isGlobe: true,
    terrain3D: true,
    isSoftwareGl: false,
    zoom: 8.0,
    tilted3D: true,
  });
  assert.equal(globeZoomed.enableTerrain3d, false, '3D terrain must remain off on globe projection');
  assert.notEqual(globeZoomed.hillshadeSourceId, globeZoomed.terrainSourceId);

  const mercatorZoomed = resolveTerrainRenderPolicy({
    isGlobe: false,
    terrain3D: true,
    isSoftwareGl: false,
    zoom: 6.2,
    tilted3D: false,
  });
  assert.equal(mercatorZoomed.enableTerrain3d, true, '3D terrain must enable on zoomed Mercator map');

  const mercatorSoftGl = resolveTerrainRenderPolicy({
    isGlobe: false,
    terrain3D: true,
    isSoftwareGl: true,
    zoom: 7.0,
    tilted3D: true,
  });
  assert.equal(mercatorSoftGl.enableTerrain3d, false, '3D terrain stays off on software WebGL');
});
