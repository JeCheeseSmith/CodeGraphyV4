import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IAnalysisRelation } from '@codegraphy-dev/plugin-api';
import type { SalesforceRegistry } from '../registry';
import { maskSource } from '../source';
import { parseLwcBundlePath } from './bundle';

const STATIC_SPECIFIER = /\b(?:import|export)\s+(?:([^'";]*?)\s*from\s*)?(['"])([^'"\n]+)\2/g;
const DYNAMIC_SPECIFIER = /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;
const APEX_SPECIFIER = /^@salesforce\/apex(?:Continuation)?\/(.+)$/;
const COMPONENT_SPECIFIER = /^c\/([A-Za-z_$][\w$]*)$/;
const TEMPLATE_COMPONENT = /<c-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?=[\s/>])/g;
const COMPONENT_CLASS = /\bexport\s+default\s+class\s+([A-Za-z_$][\w$]*)/;
const BUNDLE_COMPANIONS = [
  { extension: '.html', sourceId: 'lwc-bundle-template' },
  { extension: '.css', sourceId: 'lwc-bundle-stylesheet' },
  { extension: '.js-meta.xml', sourceId: 'lwc-bundle-config' },
] as const;

export interface ModuleImport {
  specifier: string;
  /** Original names from `{ a, b as c }`, without aliases. */
  namedImports: string[];
}

export function extractModuleImports(content: string): ModuleImport[] {
  const source = maskSource(content, { maskStrings: false });
  const imports = new Map<string, Set<string>>();
  const add = (specifier: string, names: string[]): void => {
    const existing = imports.get(specifier) ?? new Set<string>();
    names.forEach(name => existing.add(name));
    imports.set(specifier, existing);
  };

  for (const match of source.matchAll(STATIC_SPECIFIER)) {
    add(match[3], readNamedImports(match[1]));
  }
  for (const match of source.matchAll(DYNAMIC_SPECIFIER)) {
    add(match[2], []);
  }

  return [...imports].map(([specifier, names]) => ({ specifier, namedImports: [...names] }));
}

export function extractModuleSpecifiers(content: string): string[] {
  return extractModuleImports(content).map(({ specifier }) => specifier);
}

function readNamedImports(clause: string | undefined): string[] {
  const braces = clause ? /\{([^}]*)\}/.exec(clause) : null;
  if (!braces) {
    return [];
  }

  return braces[1]
    .split(',')
    .map(part => part.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, '').trim())
    .filter(name => /^[A-Za-z_$][\w$]*$/.test(name) && name !== 'default');
}

export function extractTemplateComponents(content: string): string[] {
  const markup = content.replace(/<!--[\s\S]*?-->/g, ' ');
  const components = new Set<string>();
  for (const match of markup.matchAll(TEMPLATE_COMPONENT)) {
    components.add(match[1]);
  }
  return [...components];
}

export function kebabToCamelCase(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, character: string) => character.toUpperCase());
}

export function readComponentClassName(content: string): string | null {
  return COMPONENT_CLASS.exec(maskSource(content, { maskStrings: false }))?.[1] ?? null;
}

/**
 * Core names JavaScript class symbols `<file>:class:<name>`. Anchoring relations on
 * them keeps LWC visible when File Nodes are hidden.
 */
function classSymbolId(scriptPath: string, className: string | null): string | undefined {
  return className ? `${scriptPath}:class:${className}` : undefined;
}

function componentClassSymbolId(scriptPath: string): string | undefined {
  try {
    return classSymbolId(scriptPath, readComponentClassName(fs.readFileSync(scriptPath, 'utf8')));
  } catch {
    return undefined;
  }
}

interface SymbolEndpoints {
  fromSymbolId?: string;
  toSymbolId?: string;
}

export function analyzeLwcScript(
  filePath: string,
  content: string,
  registry: SalesforceRegistry,
  includeSymbols = true,
): IAnalysisRelation[] {
  const bundle = parseLwcBundlePath(filePath);
  if (!bundle) {
    return [];
  }

  const ownClassId = includeSymbols ? classSymbolId(filePath, readComponentClassName(content)) : undefined;
  const relations: IAnalysisRelation[] = [];
  const addRelation = (
    kind: IAnalysisRelation['kind'],
    sourceId: string,
    targetPath: string | null,
    specifier: string,
    metadata?: IAnalysisRelation['metadata'],
    endpoints: SymbolEndpoints = {},
  ): void => {
    if (targetPath && targetPath !== filePath) {
      relations.push({
        kind,
        sourceId,
        fromFilePath: filePath,
        toFilePath: targetPath,
        resolvedPath: targetPath,
        specifier,
        ...(metadata ? { metadata } : {}),
        ...endpoints,
      });
    }
  };
  const fromOwnClass: SymbolEndpoints = ownClassId ? { fromSymbolId: ownClassId } : {};

  for (const { specifier, namedImports } of extractModuleImports(content)) {
    const apex = APEX_SPECIFIER.exec(specifier);
    if (apex) {
      const segments = apex[1].split('.');
      const method = segments[segments.length - 1];
      const className = segments.length > 1 ? segments[segments.length - 2] : method;
      addRelation(
        'call',
        'lwc-apex-method',
        registry.resolveApexClass(className, filePath),
        specifier,
        { className, method, memberName: method },
        fromOwnClass,
      );
      continue;
    }

    const component = COMPONENT_SPECIFIER.exec(specifier);
    if (component) {
      const targetPath = registry.resolveLwcComponent(component[1], filePath);
      if (namedImports.length === 0) {
        const targetClassId = includeSymbols && targetPath ? componentClassSymbolId(targetPath) : undefined;
        addRelation('import', 'lwc-component-import', targetPath, specifier, undefined, {
          ...fromOwnClass,
          ...(targetClassId ? { toSymbolId: targetClassId } : {}),
        });
      }
      for (const importedName of namedImports) {
        addRelation('import', 'lwc-component-import', targetPath, specifier, { importedName }, fromOwnClass);
      }
      continue;
    }

    if (/^\.\.?\//.test(specifier) && /\.(?:html|css)$/.test(specifier)) {
      const targetPath = path.resolve(path.dirname(filePath), specifier);
      addRelation('import', 'lwc-bundle-import', fs.existsSync(targetPath) ? targetPath : null, specifier);
    }
  }

  if (bundle.isMainScript) {
    const stem = filePath.slice(0, -'.js'.length);
    for (const { extension, sourceId } of BUNDLE_COMPANIONS) {
      const companion = `${stem}${extension}`;
      addRelation('reference', sourceId, fs.existsSync(companion) ? companion : null, path.basename(companion));
    }
  }

  return relations;
}

export function analyzeLwcTemplate(
  filePath: string,
  content: string,
  registry: SalesforceRegistry,
  includeSymbols = true,
): IAnalysisRelation[] {
  const bundle = parseLwcBundlePath(filePath);
  if (!bundle) {
    return [];
  }

  const ownClassId = includeSymbols
    ? componentClassSymbolId(path.join(path.dirname(filePath), `${bundle.bundleName}.js`))
    : undefined;
  const relations: IAnalysisRelation[] = [];
  for (const tagName of extractTemplateComponents(content)) {
    const componentName = kebabToCamelCase(tagName);
    const targetPath = registry.resolveLwcComponent(componentName, filePath);
    if (targetPath && targetPath !== filePath) {
      const targetClassId = includeSymbols ? componentClassSymbolId(targetPath) : undefined;
      relations.push({
        kind: 'reference',
        sourceId: 'lwc-template-component',
        fromFilePath: filePath,
        toFilePath: targetPath,
        resolvedPath: targetPath,
        specifier: `c-${tagName}`,
        metadata: { component: componentName },
        ...(ownClassId ? { fromSymbolId: ownClassId } : {}),
        ...(targetClassId ? { toSymbolId: targetClassId } : {}),
      });
    }
  }

  return relations;
}
