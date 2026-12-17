import type {
  IGraphData,
  IGraphEdge,
  IGraphNode,
} from '@codegraphy-dev/plugin-api';
import { CORE_GRAPH_NODE_TYPES } from '../../graphControls/defaults/definitions';
import { buildWorkspaceGraphDataFromAnalysis, type IWorkspaceGraphAnalysisDataOptions } from '../analysisData';
import { buildAnalysisNodeEdges, buildAnalysisNodes } from '../analysisNodes';

export type CompleteWorkspaceGraphDataOptions = Omit<IWorkspaceGraphAnalysisDataOptions, 'nodeVisibility'>;

const COMPLETE_SYMBOL_VISIBILITY = Object.fromEntries(
  CORE_GRAPH_NODE_TYPES.map(definition => [definition.id, true]),
);

function mergeGraphData(...graphs: readonly IGraphData[]): IGraphData {
  const nodes = new Map<string, IGraphNode>();
  const edges = new Map<string, IGraphEdge>();
  for (const graph of graphs) {
    for (const node of graph.nodes) {
      const existing = nodes.get(node.id);
      nodes.set(node.id, existing ? mergeGraphNode(existing, node) : node);
    }
    for (const edge of graph.edges) {
      const existing = edges.get(edge.id);
      if (!existing) {
        edges.set(edge.id, edge);
        continue;
      }
      const sources = new Map(existing.sources.map(source => [source.id, source]));
      for (const source of edge.sources) sources.set(source.id, source);
      edges.set(edge.id, { ...existing, sources: [...sources.values()] });
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

function mergeGraphNode(existing: IGraphNode, incoming: IGraphNode): IGraphNode {
  const symbolNode = incoming.symbol ? incoming : existing.symbol ? existing : undefined;
  const metadata = existing.metadata || incoming.metadata
    ? { ...existing.metadata, ...incoming.metadata }
    : undefined;
  return {
    ...existing,
    ...incoming,
    ...(symbolNode ? {
      label: symbolNode.label,
      nodeType: symbolNode.nodeType,
      symbol: symbolNode.symbol,
    } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

export function buildCompleteWorkspaceGraphData(
  options: CompleteWorkspaceGraphDataOptions,
): IGraphData {
  const symbolGraph = buildWorkspaceGraphDataFromAnalysis({
    ...options,
    nodeVisibility: COMPLETE_SYMBOL_VISIBILITY,
  });
  const analysisGraph = {
    nodes: buildAnalysisNodes(options.fileAnalysis, options.workspaceRoot),
    edges: buildAnalysisNodeEdges(options.fileAnalysis, options.workspaceRoot),
  };
  return mergeGraphData(symbolGraph, analysisGraph);
}
