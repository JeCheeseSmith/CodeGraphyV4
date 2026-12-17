import fs from 'node:fs';
import path from 'node:path';
import { createGraph } from './dependencyGraph.js';
import { setSettings } from './headlessVscode';
import { readFindings, type SalesforceFileFindings } from './sqliteReader';

export const OUTPUT_RELATIVE_PATH = '.codegraphy/salesforcedependency.sqlite';

/** Runs the Salesforce SQLite export for the workspace and reads it back as per-file findings. */
export async function exportFindings(
  workspaceRoot: string,
  options: Record<string, unknown>,
): Promise<Map<string, SalesforceFileFindings>> {
  const outputFile = path.join(workspaceRoot, OUTPUT_RELATIVE_PATH);
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.rmSync(outputFile, { force: true });
  setSettings({
    showMethods: true,
    showExternalClasses: true,
    ...options,
    exportSqlite: true,
    sqliteFile: outputFile,
  });
  await createGraph(workspaceRoot, null, ['--all', '--sqlite-only', '--quiet-sqlite']);
  return fs.existsSync(outputFile) ? readFindings(outputFile) : new Map();
}
