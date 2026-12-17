import path from 'node:path';
import type { IPlugin } from '@codegraphy-dev/plugin-api';
import {
  EDGE_TYPES, NODE_TYPES, PLUGIN_ID, toAnalysisResult,
} from './analysis';
import type { SalesforceFileFindings } from './sqliteReader';

export interface SalesforcePluginOptions {
  options?: Record<string, unknown>;
  /** Replaces the SQLite export; used by tests. */
  exportFindings?: (
    workspaceRoot: string,
    options: Record<string, unknown>,
  ) => Promise<Map<string, SalesforceFileFindings>>;
}

// Loaded lazily: the vendored export code needs the (aliased) `vscode` module at load time.
const defaultExport: NonNullable<SalesforcePluginOptions['exportFindings']> = async (root, options) =>
  (await import('./exporter')).exportFindings(root, options);

export function createSalesforcePlugin(factoryOptions: SalesforcePluginOptions = {}): IPlugin {
  const options = factoryOptions.options ?? {};
  const runExport = factoryOptions.exportFindings ?? defaultExport;
  let findings = new Map<string, SalesforceFileFindings>();

  const refresh = async (workspaceRoot: string): Promise<void> => {
    try {
      findings = await runExport(workspaceRoot, options);
    } catch (error) {
      findings = new Map();
      console.error(`[${PLUGIN_ID}] Salesforce export failed: ${(error as Error).message}`);
    }
  };

  return {
    id: PLUGIN_ID,
    name: 'Salesforce',
    version: '0.4.0',
    apiVersion: '^4.0.0',
    supportedExtensions: ['.cls', '.trigger', '.js', '.html', '.cmp', '.page', '.component', '.xml'],
    defaultFilters: ['**/.sfdx/**', '**/.sf/**'],
    updateImpact: { toggle: 'reanalyze-plugin-files', defaultSetting: 'reanalyze-plugin-files' },

    contributeNodeTypes: () => NODE_TYPES,
    contributeEdgeTypes: () => EDGE_TYPES,
    contributeGraphScopeCapabilities: () => ({
      nodeTypes: ['symbol:class', 'symbol:method', ...NODE_TYPES.map((type) => type.id)],
      edgeTypes: ['import', 'call', 'inherit', 'implements', 'reference', 'contains', ...EDGE_TYPES.map((edge) => edge.id)],
    }),

    initialize: (workspaceRoot) => refresh(workspaceRoot),

    // Analysis passes run per file; refresh the export once up front so they all read current data.
    onPreAnalyze: (_files, workspaceRoot) => refresh(workspaceRoot),

    async onFilesChanged(_files, workspaceRoot) {
      await refresh(workspaceRoot);
      return [...findings.keys()];
    },

    async analyzeFile(filePath, _content, workspaceRoot, context) {
      const relativePath = path.relative(workspaceRoot, filePath).replace(/\\/g, '/');
      const found = findings.get(relativePath);
      if (!found) return { filePath, relations: [] };
      const includeSymbols = context?.features?.symbols !== false;
      return toAnalysisResult(filePath, workspaceRoot, found, includeSymbols);
    },

    onUnload() {
      findings = new Map();
    },
  };
}

export default createSalesforcePlugin;
