/**
 * Assigns each node the length of the longest path reaching it, so every edge points
 * from a lower layer to a higher one. Back edges closing a cycle are ignored.
 */
export function computeTopologicalLayers(
  edgeSources: Uint32Array,
  edgeTargets: Uint32Array,
  nodeCount: number,
): Uint32Array {
  const outgoing: number[][] = Array.from({ length: nodeCount }, () => []);
  for (let edge = 0; edge < edgeSources.length; edge += 1) {
    const source = edgeSources[edge];
    const target = edgeTargets[edge];
    if (source < nodeCount && target < nodeCount && source !== target) outgoing[source].push(target);
  }

  const forward = removeBackEdges(outgoing);
  const inDegree = new Uint32Array(nodeCount);
  forward.forEach(targets => targets.forEach((target) => { inDegree[target] += 1; }));

  const layers = new Uint32Array(nodeCount);
  const queue: number[] = [];
  for (let node = 0; node < nodeCount; node += 1) if (inDegree[node] === 0) queue.push(node);
  for (let head = 0; head < queue.length; head += 1) {
    const node = queue[head];
    for (const target of forward[node]) {
      layers[target] = Math.max(layers[target], layers[node] + 1);
      inDegree[target] -= 1;
      if (inDegree[target] === 0) queue.push(target);
    }
  }
  return layers;
}

function removeBackEdges(outgoing: readonly number[][]): number[][] {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const state = new Uint8Array(outgoing.length);
  const forward: number[][] = outgoing.map(() => []);

  for (let root = 0; root < outgoing.length; root += 1) {
    if (state[root] !== WHITE) continue;
    const stack: Array<{ node: number; next: number }> = [{ node: root, next: 0 }];
    state[root] = GRAY;
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (frame.next >= outgoing[frame.node].length) {
        state[frame.node] = BLACK;
        stack.pop();
        continue;
      }
      const target = outgoing[frame.node][frame.next];
      frame.next += 1;
      if (state[target] === GRAY) continue;
      forward[frame.node].push(target);
      if (state[target] === WHITE) {
        state[target] = GRAY;
        stack.push({ node: target, next: 0 });
      }
    }
  }
  return forward;
}
