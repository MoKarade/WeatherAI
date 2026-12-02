import test from 'node:test';
import assert from 'node:assert/strict';
import { planVectorSourceGc, type ManagedVectorSourceSpec } from './mapVectorGc.ts';

test('planVectorSourceGc removes layers in reverse z-order before removing their backing sources', () => {
  const specs: ManagedVectorSourceSpec[] = [
    {
      sourceId: 'ocean-currents-source',
      layerIds: ['ocean-currents-glow-layer', 'ocean-currents-line-layer', 'ocean-currents-flow-layer'],
    },
    {
      sourceId: 'ocean-currents-vectors-source',
      layerIds: ['ocean-currents-vectors-glow-layer', 'ocean-currents-vectors-layer'],
    },
  ];
  const existingSources = new Set(['ocean-currents-source', 'ocean-currents-vectors-source', 'base-source']);
  const existingLayers = new Set([
    'ocean-currents-glow-layer',
    'ocean-currents-line-layer',
    'ocean-currents-flow-layer',
    'ocean-currents-vectors-glow-layer',
    'ocean-currents-vectors-layer',
  ]);

  const plan = planVectorSourceGc(existingSources, existingLayers, specs);
  assert.deepEqual(plan.layersToRemove, [
    'ocean-currents-flow-layer',
    'ocean-currents-line-layer',
    'ocean-currents-glow-layer',
    'ocean-currents-vectors-layer',
    'ocean-currents-vectors-glow-layer',
  ]);
  assert.deepEqual(plan.sourcesToRemove, [
    'ocean-currents-source',
    'ocean-currents-vectors-source',
  ]);
});

test('planVectorSourceGc skips absent sources/layers cleanly and deduplicates repeated specs', () => {
  const specs: ManagedVectorSourceSpec[] = [
    {
      sourceId: 'alert-shockwave-rings-source',
      layerIds: ['alert-shockwave-glow-layer', 'alert-shockwave-ring-layer'],
    },
    {
      sourceId: 'alert-shockwave-rings-source',
      layerIds: ['alert-shockwave-ring-layer'],
    },
  ];
  const plan = planVectorSourceGc(
    new Set(['alert-shockwave-rings-source']),
    new Set(['alert-shockwave-ring-layer']),
    specs
  );

  assert.deepEqual(plan.layersToRemove, ['alert-shockwave-ring-layer']);
  assert.deepEqual(plan.sourcesToRemove, ['alert-shockwave-rings-source']);
});
