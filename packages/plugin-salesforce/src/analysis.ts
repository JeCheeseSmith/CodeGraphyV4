import type { GraphEdgeKind, IFileAnalysisResult, IPluginEdgeType, IPluginNodeType } from '@codegraphy-dev/plugin-api';
import type { SalesforceFileFindings, SalesforceNode } from './sqliteReader';

export const PLUGIN_ID = 'codegraphy.salesforce';
export const EXTERNAL_NODE_TYPE = `plugin:${PLUGIN_ID}:external-class`;
export const SOBJECT_NODE_TYPE = `plugin:${PLUGIN_ID}:sobject`;

const CORE_EDGE_KINDS = new Set(['call', 'import', 'inherit', 'implements', 'contains', 'reference']);

export const USES_EDGE_KIND: GraphEdgeKind = `${PLUGIN_ID}:uses`;
export const ON_EDGE_KIND: GraphEdgeKind = `${PLUGIN_ID}:on`;

// Symbol kinds Core has no node type for; each gets a plugin node type so it is not hidden.
const PLUGIN_SYMBOL_KINDS: Record<string, { pluginKind: string; label: string }> = {
  trigger: { pluginKind: 'trigger', label: 'Apex Trigger' },
  component: { pluginKind: 'component', label: 'Lightning / Aura / Visualforce Component' },
  flow: { pluginKind: 'flow', label: 'Flow' },
  page: { pluginKind: 'page', label: 'Visualforce Page' },
};

export const NODE_TYPES: IPluginNodeType[] = [
  { id: EXTERNAL_NODE_TYPE, label: 'Apex External Class', defaultVisible: true, parentId: 'symbol' },
  { id: SOBJECT_NODE_TYPE, label: 'sObject', defaultVisible: true, parentId: 'symbol' },
  ...Object.entries(PLUGIN_SYMBOL_KINDS).map(([kind, { pluginKind, label }]) => ({
    id: `plugin:${PLUGIN_ID}:symbol:${pluginKind}`,
    label,
    defaultVisible: true,
    parentId: 'symbol',
    matchSymbolKinds: [kind],
    matchSymbolPluginKind: pluginKind,
    matchSymbolSource: PLUGIN_ID,
  })),
];

export const EDGE_TYPES: IPluginEdgeType[] = [
  { id: USES_EDGE_KIND, label: 'Uses', defaultVisible: true },
  { id: ON_EDGE_KIND, label: 'On', defaultVisible: true },
];

export function edgeKindFor(type: string): GraphEdgeKind {
  return CORE_EDGE_KINDS.has(type) ? (type as GraphEdgeKind) : `${PLUGIN_ID}:${type}`;
}

const nodeTypeFor = (node: SalesforceNode): string =>
  node.kind === 'class' ? EXTERNAL_NODE_TYPE : SOBJECT_NODE_TYPE;

export function toAnalysisResult(
  filePath: string,
  workspaceRoot: string,
  found: SalesforceFileFindings,
  includeSymbols: boolean,
): IFileAnalysisResult {
  const root = workspaceRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const absolute = (relative: string): string => `${root}/${relative}`;
  const endpoint = (node: SalesforceNode, side: 'from' | 'to') =>
    node.relativePath
      ? {
          [`${side}FilePath`]: absolute(node.relativePath),
          ...(includeSymbols ? { [`${side}SymbolId`]: node.key } : {}),
        }
      : { [`${side}NodeId`]: node.key };

  return {
    filePath,
    nodeTypes: NODE_TYPES,
    edgeTypes: EDGE_TYPES,
    ...(includeSymbols
      ? {
          symbols: found.symbols.map((node) => ({
            id: node.key,
            name: node.name,
            kind: node.kind,
            filePath,
            metadata: {
              language: node.language,
              source: PLUGIN_ID,
              ...(PLUGIN_SYMBOL_KINDS[node.kind] ? { pluginKind: PLUGIN_SYMBOL_KINDS[node.kind].pluginKind } : {}),
            },
          })),
        }
      : {}),
    nodes: [...found.nodes.values()].map((node) => ({
      id: node.key,
      nodeType: nodeTypeFor(node),
      label: node.name,
      filePath,
      metadata: { language: node.language, source: PLUGIN_ID },
    })),
    relations: found.relations.map(({ source, target, type }) => {
      const to = endpoint(target, 'to');
      return {
        kind: edgeKindFor(type),
        pluginId: PLUGIN_ID,
        sourceId: `salesforce-${type}`,
        // A file-less source is still reported by the file that owns the other end.
        fromFilePath: filePath,
        ...endpoint(source, 'from'),
        ...to,
        ...('toFilePath' in to ? { resolvedPath: to.toFilePath } : {}),
      };
    }),
  };
}
