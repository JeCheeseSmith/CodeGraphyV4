import { describe, expect, it } from 'vitest';
import { computeTopologicalLayers } from '../../../../../../../../src/webview/components/graph/rendering/surface/owned2d/frame/physics/topologicalLayers';

describe('computeTopologicalLayers', () => {
  it('places each node below all of its sources using the longest path', () => {
    // 0 -> 1 -> 3, 0 -> 2 -> 3, 0 -> 3
    const layers = computeTopologicalLayers(
      Uint32Array.from([0, 1, 0, 2, 0]),
      Uint32Array.from([1, 3, 2, 3, 3]),
      4,
    );
    expect([...layers]).toEqual([0, 1, 1, 2]);
  });

  it('ignores edges that close a cycle', () => {
    const layers = computeTopologicalLayers(Uint32Array.from([0, 1, 2]), Uint32Array.from([1, 2, 0]), 3);
    expect([...layers]).toEqual([0, 1, 2]);
  });
});
