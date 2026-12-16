import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseLwcBundlePath } from './lwc/bundle';

export type RegisteredKind = 'apex' | 'lwc';

/**
 * Path-based index of Apex classes and LWC bundles. Names come from the file
 * layout, which Salesforce requires to match the declared class or component.
 */
export class SalesforceRegistry {
  private readonly apexClasses = new Map<string, Set<string>>();
  private readonly lwcComponents = new Map<string, Set<string>>();

  /** When true, the registry saw the whole workspace, so disk probing is skipped. */
  private complete = false;

  constructor(readonly workspaceRoot: string) {}

  markComplete(): void {
    this.complete = true;
  }

  /** Registers a file and returns its kind when it newly became resolvable. */
  register(absolutePath: string): RegisteredKind | null {
    if (absolutePath.toLowerCase().endsWith('.cls')) {
      const name = path.basename(absolutePath).slice(0, -'.cls'.length).toLowerCase();
      return addEntry(this.apexClasses, name, absolutePath) ? 'apex' : null;
    }

    const bundle = parseLwcBundlePath(absolutePath);
    if (bundle?.isMainScript) {
      return addEntry(this.lwcComponents, bundle.bundleName, absolutePath) ? 'lwc' : null;
    }

    return null;
  }

  getApexFiles(): string[] {
    return flatten(this.apexClasses);
  }

  getLwcFiles(): string[] {
    return flatten(this.lwcComponents);
  }

  resolveApexClass(className: string, fromFile: string): string | null {
    const registered = pickClosest(existing(this.apexClasses.get(className.toLowerCase())), fromFile);
    if (registered || this.complete) {
      return registered;
    }

    const directory = path.dirname(fromFile);
    return firstExisting([
      path.join(directory, `${className}.cls`),
      path.join(directory, '..', 'classes', `${className}.cls`),
      path.join(directory, '..', '..', 'classes', `${className}.cls`),
    ]);
  }

  resolveLwcComponent(componentName: string, fromFile: string): string | null {
    const registered = pickClosest(existing(this.lwcComponents.get(componentName)), fromFile);
    if (registered || this.complete) {
      return registered;
    }

    const bundle = parseLwcBundlePath(fromFile);
    const bundleRoot = bundle ? path.dirname(path.dirname(fromFile)) : path.dirname(fromFile);
    return firstExisting([path.join(bundleRoot, componentName, `${componentName}.js`)]);
  }
}

function addEntry(index: Map<string, Set<string>>, key: string, absolutePath: string): boolean {
  const entries = index.get(key) ?? new Set<string>();
  const isNew = !entries.has(absolutePath);
  entries.add(absolutePath);
  index.set(key, entries);
  return isNew;
}

function flatten(index: Map<string, Set<string>>): string[] {
  return [...index.values()].flatMap(entries => [...entries]);
}

function existing(entries: Set<string> | undefined): string[] {
  return [...(entries ?? [])].filter(isFile);
}

function firstExisting(candidates: string[]): string | null {
  return candidates.map(candidate => path.normalize(candidate)).find(isFile) ?? null;
}

function isFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function pickClosest(candidates: string[], fromFile: string): string | null {
  if (candidates.length <= 1) {
    return candidates[0] ?? null;
  }

  const fromSegments = path.dirname(fromFile).split(path.sep);
  const score = (candidate: string): number => {
    const segments = path.dirname(candidate).split(path.sep);
    let shared = 0;
    while (shared < segments.length && segments[shared] === fromSegments[shared]) {
      shared += 1;
    }
    return shared;
  };

  return [...candidates].sort((left, right) => score(right) - score(left) || left.localeCompare(right))[0];
}
