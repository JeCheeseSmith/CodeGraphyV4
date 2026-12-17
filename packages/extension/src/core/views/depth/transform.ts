import type { IGraphData } from '../../../shared/graph/contracts';
import type { IViewContext } from '../contracts';
import { buildUndirectedAdjacencyList, walkDepthFromNodes } from './graph';
import { clampDepthLimit, MAX_DEPTH_LIMIT } from './limits';

export function getDepthGraphMaxDepthLimit(
  data: IGraphData,
  focusedFile: string | undefined,
  fallbackMaxDepthLimit: number = MAX_DEPTH_LIMIT,
  depthRootFiles?: readonly string[],
): number {
  const adjacencyList = buildUndirectedAdjacencyList(data);
  const depths = walkDepthFromNodes(
    depthRootFiles?.length ? depthRootFiles : focusedFile ? [focusedFile] : [],
    MAX_DEPTH_LIMIT,
    adjacencyList,
  );
  if (depths.size === 0) {
    return fallbackMaxDepthLimit;
  }

  const maxReachableDepth = Math.max(...depths.values());
  return clampDepthLimit(maxReachableDepth, MAX_DEPTH_LIMIT);
}

export function getDepthGraphEffectiveDepthLimit(
  data: IGraphData,
  context: IViewContext,
  fallbackMaxDepthLimit: number = MAX_DEPTH_LIMIT,
): number {
  const maxDepthLimit = getDepthGraphMaxDepthLimit(
    data,
    context.focusedFile,
    fallbackMaxDepthLimit,
    context.depthRootFiles,
  );
  return clampDepthLimit(context.depthLimit, maxDepthLimit);
}

export function filterDepthGraph(data: IGraphData, context: IViewContext): IGraphData {
  const adjacencyList = buildUndirectedAdjacencyList(data);
  const reachableDepths = walkDepthFromNodes(
    context.depthRootFiles?.length
      ? context.depthRootFiles
      : context.focusedFile
        ? [context.focusedFile]
        : [],
    MAX_DEPTH_LIMIT,
    adjacencyList,
  );

  if (reachableDepths.size === 0) {
    return data;
  }

  const maxReachableDepth = Math.max(...reachableDepths.values());
  const effectiveDepthLimit = clampDepthLimit(
    context.depthLimit,
    clampDepthLimit(maxReachableDepth, MAX_DEPTH_LIMIT),
  );
  const depths = new Map(
    [...reachableDepths].filter(([, depth]) => depth <= effectiveDepthLimit),
  );
  const includedNodeIds = new Set(depths.keys());
  const nodes = data.nodes
    .filter(node => includedNodeIds.has(node.id))
    .map(node => ({
      ...node,
      depthLevel: depths.get(node.id),
    }));
  const edges = data.edges.filter(
    edge => includedNodeIds.has(edge.from) && includedNodeIds.has(edge.to),
  );

  return { nodes, edges };
}
