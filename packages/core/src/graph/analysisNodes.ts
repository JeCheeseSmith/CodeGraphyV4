import type {
  IAnalysisRelation,
  IFileAnalysisResult,
  IGraphEdge,
  IGraphEdgeSource,
  IGraphNode,
} from '@codegraphy-dev/plugin-api';
import { createGraphEdgeId } from './edgeIdentity';
import { toRepoRelativeGraphPath } from './symbolPaths';
function normalizeGraphId(id: string, workspaceRoot: string): string {
  const normalized = id.replace(/\\/g, '/');
  const normalizedRoot = workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '');
  return normalized.startsWith(`${normalizedRoot}/`)
    ? normalized.slice(normalizedRoot.length + 1)
    : normalized;
}

export function buildAnalysisNodes(
  fileAnalysis: ReadonlyMap<string, IFileAnalysisResult>,
  workspaceRoot: string,
): IGraphNode[] {
  return [...fileAnalysis.values()].flatMap(analysis => (analysis.nodes ?? []).map(node => ({
    id: normalizeGraphId(node.id, workspaceRoot),
    label: node.label,
    nodeType: node.nodeType,
    metadata: {
      ...node.metadata,
      ...(node.filePath ? { filePath: toRepoRelativeGraphPath(node.filePath, workspaceRoot) } : {}),
      ...(node.parentId ? { parentId: normalizeGraphId(node.parentId, workspaceRoot) } : {}),
    },
  })));
}

function relationEndpoint(
  relation: IAnalysisRelation,
  side: 'from' | 'to',
  workspaceRoot: string,
): string | undefined {
  if (side === 'from') {
    return normalizeGraphId(
      relation.fromNodeId ?? relation.fromSymbolId ?? relation.fromFilePath,
      workspaceRoot,
    );
  }
  const target = relation.toNodeId
    ?? relation.toSymbolId
    ?? relation.resolvedPath
    ?? relation.toFilePath
    ?? undefined;
  return target ? normalizeGraphId(target, workspaceRoot) : undefined;
}

function createRelationSource(relation: IAnalysisRelation): IGraphEdgeSource {
  const pluginId = relation.pluginId ?? 'codegraphy.core';
  return {
    id: `${pluginId}:${relation.sourceId}`,
    pluginId,
    sourceId: relation.sourceId,
    label: relation.sourceId,
    ...(relation.variant ? { variant: relation.variant } : {}),
    ...(relation.metadata ? { metadata: relation.metadata } : {}),
  };
}

export function buildAnalysisNodeEdges(
  fileAnalysis: ReadonlyMap<string, IFileAnalysisResult>,
  workspaceRoot: string,
): IGraphEdge[] {
  return [...fileAnalysis.values()].flatMap(analysis => (analysis.relations ?? []).flatMap(relation => {
    if (!relation.fromNodeId && !relation.toNodeId) return [];
    const from = relationEndpoint(relation, 'from', workspaceRoot);
    const to = relationEndpoint(relation, 'to', workspaceRoot);
    if (!from || !to) return [];
    return [{
      id: createGraphEdgeId({
        from,
        to,
        kind: relation.kind,
        type: relation.type,
        variant: relation.variant,
      }),
      from,
      to,
      kind: relation.kind,
      sources: [createRelationSource(relation)],
      ...(relation.metadata ? { metadata: relation.metadata } : {}),
    }];
  }));
}
