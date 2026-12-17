import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { createSalesforcePlugin } from '../src/plugin';
import type { SalesforceFileFindings, SalesforceNode } from '../src/sqliteReader';

const node = (key: string, kind: string, relativePath: string | null): SalesforceNode => ({
  key, kind, relativePath, name: key, language: 'apex', parentId: null, fileId: null,
});

describe('Salesforce plugin', () => {
  const root = path.resolve('workspace');
  const service = node('a.cls#A:class', 'class', 'a.cls');
  const external = node('external:Foo', 'class', null);
  const findings = new Map<string, SalesforceFileFindings>([
    ['a.cls', {
      symbols: [service],
      nodes: new Map([[external.key, external]]),
      relations: [
        { source: service, target: external, type: 'uses' },
        { source: service, target: node('b.cls#B:class', 'class', 'b.cls'), type: 'call' },
      ],
    }],
  ]);

  it('exports on initialize and reports the findings per file', async () => {
    const exportFindings = vi.fn().mockResolvedValue(findings);
    const plugin = createSalesforcePlugin({ exportFindings });
    await plugin.initialize?.(root);

    const result = await plugin.analyzeFile!(path.join(root, 'a.cls'), '', root);

    expect(exportFindings).toHaveBeenCalledWith(root, {});
    expect(result.symbols?.map((symbol) => symbol.id)).toEqual(['a.cls#A:class']);
    expect(result.nodes).toEqual([expect.objectContaining({ id: 'external:Foo', nodeType: 'plugin:codegraphy.salesforce:external-class' })]);
    expect(result.relations).toEqual([
      expect.objectContaining({ kind: 'codegraphy.salesforce:uses', toNodeId: 'external:Foo' }),
      expect.objectContaining({ kind: 'call', toSymbolId: 'b.cls#B:class', toFilePath: `${root.replace(/\\/g, '/')}/b.cls` }),
    ]);
  });

  it('re-exports on change and returns the files with findings', async () => {
    const exportFindings = vi.fn().mockResolvedValue(findings);
    const plugin = createSalesforcePlugin({ exportFindings });
    expect(await plugin.onFilesChanged?.([], root)).toEqual(['a.cls']);
    expect(exportFindings).toHaveBeenCalledTimes(1);
  });

  it('keeps analysing empty when the export fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const plugin = createSalesforcePlugin({ exportFindings: vi.fn().mockRejectedValue(new Error('boom')) });
    await plugin.initialize?.(root);
    expect(await plugin.analyzeFile!(path.join(root, 'a.cls'), '', root)).toEqual({ filePath: path.join(root, 'a.cls'), relations: [] });
    error.mockRestore();
  });
});
