import type { IFileAnalysisResult } from '@codegraphy-dev/plugin-api';
import { enrichWorkspaceFileAnalysis } from '../analysis/fileAnalysis/enrichment';
import { filterDisabledPluginFileAnalysis } from '../plugins/activityState/analysisFacts';
import { buildAnalysisNodeEdges, buildAnalysisNodes } from './analysisNodes';
import { collectConnectedAnalysisFileIds, createContainingFileNode } from './containingFiles';
import type { IGraphData } from './contracts';
import { buildWorkspaceGraphData, type IWorkspaceGraphDataOptions } from './workspaceData';
import { buildSymbolNodesAndEdges } from './symbols';
import { projectFileAnalysisConnections } from './symbolProjection';
import { shouldIncludeSymbolEndpointRelations, shouldProjectSymbolGraph } from './symbolVisibility';

export interface IWorkspaceGraphAnalysisDataOptions extends Omit<IWorkspaceGraphDataOptions, 'fileConnections'> {
  fileAnalysis: ReadonlyMap<string, IFileAnalysisResult>;
  nodeVisibility?: Readonly<Record<string, boolean>>;
}

export function buildWorkspaceGraphDataFromAnalysis(
  options: IWorkspaceGraphAnalysisDataOptions,
): IGraphData {
  const activeAnalysis = filterDisabledPluginFileAnalysis(options.fileAnalysis, options.disabledPlugins);
  const fileAnalysis = enrichWorkspaceFileAnalysis(activeAnalysis);
  const projectSymbols = shouldProjectSymbolGraph(options.nodeVisibility);
  const graphData = buildWorkspaceGraphData({
    ...options,
    fileConnections: projectFileAnalysisConnections(fileAnalysis, options.workspaceRoot, {
      includeSymbolEndpointRelations: shouldIncludeSymbolEndpointRelations(options.nodeVisibility),
    }),
  });
  const symbolGraph = projectSymbols
    ? buildSymbolNodesAndEdges(fileAnalysis, options.workspaceRoot, {
        cacheFiles: options.cacheFiles,
        gitIgnoredPaths: options.gitIgnoredPaths,
      })
    : { containingFileIds: new Set<string>(), edges: [], nodes: [] };
  const existingNodeIds = new Set(graphData.nodes.map(node => node.id));
  const containingFileNodes = Array.from(collectConnectedAnalysisFileIds(
    fileAnalysis,
    options.workspaceRoot,
    symbolGraph.containingFileIds,
    projectSymbols,
  )).filter(filePath => !existingNodeIds.has(filePath))
    .map(filePath => createContainingFileNode(filePath, options.cacheFiles));

  const knownNodeIds = new Set([
    ...existingNodeIds,
    ...containingFileNodes.map(node => node.id),
    ...symbolGraph.nodes.map(node => node.id),
  ]);
  const pluginNodes = [...new Map(
    buildAnalysisNodes(fileAnalysis, options.workspaceRoot).map(node => [node.id, node]),
  ).values()].filter(node => (
    !knownNodeIds.has(node.id) && options.nodeVisibility?.[node.nodeType ?? ''] !== false
  ));
  for (const node of pluginNodes) knownNodeIds.add(node.id);
  const knownEdgeIds = new Set(graphData.edges.map(edge => edge.id));
  const pluginEdges = buildAnalysisNodeEdges(fileAnalysis, options.workspaceRoot).filter(edge => (
    !knownEdgeIds.has(edge.id) && knownNodeIds.has(edge.from) && knownNodeIds.has(edge.to)
  ));

  return {
    nodes: [...graphData.nodes, ...containingFileNodes, ...symbolGraph.nodes, ...pluginNodes],
    edges: [...graphData.edges, ...symbolGraph.edges, ...pluginEdges],
  };
}
