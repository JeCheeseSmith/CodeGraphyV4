import * as path from 'node:path';
import type {
  IAnalysisFile,
  IFileAnalysisResult,
  IPlugin,
  IPluginAnalysisContext,
  IPluginEdgeType,
  IPluginNodeType,
  IPluginGraphScopeCapabilities,
} from '@codegraphy-dev/plugin-api';
import { analyzeApex, APEX_LANGUAGE, APEX_TRIGGER_KIND } from './apex/analysis';
import { analyzeLwcScript, analyzeLwcTemplate } from './lwc/analysis';
import { manifest } from './metadata';
import { SalesforceRegistry } from './registry';

const TRIGGER_NODE_TYPE = `plugin:${manifest.id}:symbol:${APEX_TRIGGER_KIND}`;

export function createSalesforcePlugin(): IPlugin {
  let registry: SalesforceRegistry | null = null;

  const getRegistry = (workspaceRoot: string): SalesforceRegistry => {
    registry ??= new SalesforceRegistry(workspaceRoot);
    return registry;
  };

  const registerWorkspaceFiles = (
    target: SalesforceRegistry,
    absolutePaths: readonly string[],
  ): Set<string> => {
    const added = new Set<string>();
    for (const absolutePath of absolutePaths) {
      const kind = target.register(absolutePath);
      if (kind) {
        added.add(kind);
      }
    }
    return added;
  };

  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    apiVersion: manifest.apiVersion,
    supportedExtensions: manifest.supportedExtensions,
    defaultFilters: manifest.defaultFilters,
    updateImpact: manifest.updateImpact,

    contributeNodeTypes: (): IPluginNodeType[] => [{
      id: TRIGGER_NODE_TYPE,
      label: 'Apex Trigger',
      defaultVisible: false,
      parentId: 'symbol',
      matchSymbolKinds: ['trigger'],
      matchSymbolPluginKind: APEX_TRIGGER_KIND,
      matchSymbolSource: manifest.id,
      matchSymbolLanguage: APEX_LANGUAGE,
      description: {
        description: 'Apex triggers that run before or after record changes.',
        examples: [{ label: 'Apex', code: 'trigger AccountTrigger on Account (before insert) {}' }],
      },
    }],

    contributeEdgeTypes: (): IPluginEdgeType[] => [],

    contributeGraphScopeCapabilities: (): IPluginGraphScopeCapabilities => ({
      nodeTypes: [
        'symbol:class',
        'symbol:interface',
        'symbol:enum',
        'symbol:method',
        TRIGGER_NODE_TYPE,
      ],
      edgeTypes: ['import', 'call', 'inherit', 'implements', 'reference'],
    }),

    async initialize(workspaceRoot: string, context?: IPluginAnalysisContext): Promise<void> {
      registry = new SalesforceRegistry(workspaceRoot);
      if (context?.workspaceFiles) {
        registerWorkspaceFiles(registry, context.workspaceFiles.map(file => file.absolutePath));
        registry.markComplete();
      }
    },

    async onPreAnalyze(files: IAnalysisFile[], workspaceRoot: string): Promise<void> {
      registry = new SalesforceRegistry(workspaceRoot);
      registerWorkspaceFiles(registry, files.map(file => file.absolutePath));
      registry.markComplete();
    },

    async onFilesChanged(files: IAnalysisFile[], workspaceRoot: string): Promise<string[]> {
      const target = getRegistry(workspaceRoot);
      const added = registerWorkspaceFiles(target, files.map(file => file.absolutePath));
      const dependents = [
        ...(added.has('apex') ? target.getApexFiles() : []),
        ...(added.has('apex') || added.has('lwc') ? target.getLwcFiles() : []),
      ];

      return dependents.map(absolutePath =>
        path.relative(workspaceRoot, absolutePath).replace(/\\/g, '/'),
      );
    },

    async analyzeFile(
      filePath: string,
      content: string,
      workspaceRoot: string,
      context?: IPluginAnalysisContext,
    ): Promise<IFileAnalysisResult> {
      const target = getRegistry(workspaceRoot);
      const extension = path.extname(filePath).toLowerCase();

      if (extension === '.cls' || extension === '.trigger') {
        const { relations, symbols } = analyzeApex(filePath, content, target, {
          relativePath: path.relative(workspaceRoot, filePath).replace(/\\/g, '/'),
          sourcePluginId: manifest.id,
          includeSymbols: context?.features?.symbols !== false,
        });
        return { filePath, relations, ...(symbols.length > 0 ? { symbols } : {}) };
      }

      if (extension === '.js') {
        return {
          filePath,
          relations: analyzeLwcScript(filePath, content, target, context?.features?.symbols !== false),
        };
      }

      if (extension === '.html') {
        return {
          filePath,
          relations: analyzeLwcTemplate(filePath, content, target, context?.features?.symbols !== false),
        };
      }

      return { filePath, relations: [] };
    },

    onUnload(): void {
      registry = null;
    },
  };
}

export default createSalesforcePlugin;
