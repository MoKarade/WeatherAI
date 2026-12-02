import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveClosestMapClickCandidate, type GlobeClickCandidate } from './globeHitTest';

describe('resolveClosestMapClickCandidate', () => {
  it('picks the exact closest bolide over a farther asteroid or earthquake', () => {
    const candidates: GlobeClickCandidate<string>[] = [
      { kind: 'orbital-point', id: 'ast-1', distPx: 11.5, maxRadiusPx: 18, payload: 'asteroid' },
      { kind: 'event-point', id: 'eq-1', distPx: 9.2, maxRadiusPx: 18, payload: 'earthquake' },
      { kind: 'space-3d-anchor', id: 'bolide-2', distPx: 3.1, maxRadiusPx: 22, payload: 'bolide-2' },
    ];
    const winner = resolveClosestMapClickCandidate(candidates);
    assert.ok(winner);
    assert.equal(winner.id, 'bolide-2');
    assert.equal(winner.payload, 'bolide-2');
  });

  it('prefers foreground 3D bolide orb when stacked within 4.5px of an underlying ground event', () => {
    const candidates: GlobeClickCandidate<string>[] = [
      { kind: 'event-point', id: 'fire-9', distPx: 4.0, maxRadiusPx: 18, payload: 'fire' },
      { kind: 'space-3d-anchor', id: 'bolide-7', distPx: 6.5, maxRadiusPx: 22, payload: 'bolide-7' },
    ];
    const winner = resolveClosestMapClickCandidate(candidates);
    assert.ok(winner);
    assert.equal(winner.id, 'bolide-7');
  });

  it('picks a clearly closer ground event if the 3D bolide orb is much farther away', () => {
    const candidates: GlobeClickCandidate<string>[] = [
      { kind: 'event-point', id: 'eq-5', distPx: 2.0, maxRadiusPx: 18, payload: 'eq-5' },
      { kind: 'space-3d-anchor', id: 'bolide-7', distPx: 16.0, maxRadiusPx: 22, payload: 'bolide-7' },
    ];
    const winner = resolveClosestMapClickCandidate(candidates);
    assert.ok(winner);
    assert.equal(winner.id, 'eq-5');
  });

  it('falls back to background ocean current line only when no point marker is hit', () => {
    const candidates: GlobeClickCandidate<string>[] = [
      { kind: 'ocean-current-line', id: 'gulf-stream', distPx: 5.0, maxRadiusPx: 14, payload: 'gs' },
      { kind: 'ocean-vector', id: 'gs-hatteras', distPx: 12.0, maxRadiusPx: 18, payload: 'hatteras' },
    ];
    const winner = resolveClosestMapClickCandidate(candidates);
    assert.ok(winner);
    assert.equal(winner.id, 'gs-hatteras');

    const lineOnly = resolveClosestMapClickCandidate([candidates[0]]);
    assert.ok(lineOnly);
    assert.equal(lineOnly.id, 'gulf-stream');
  });

  it('ignores out-of-radius candidates cleanly', () => {
    const winner = resolveClosestMapClickCandidate([
      { kind: 'space-3d-anchor', id: 'far', distPx: 26, maxRadiusPx: 20, payload: 'far' },
    ]);
    assert.equal(winner, null);
  });
});
