/**
 * @fileoverview Navigation and view command definitions.
 * @module extension/commands/navigation
 */

import * as vscode from 'vscode';
import * as path from 'path';
import type { GraphViewProvider } from '../graphViewProvider';
import type { CommandDefinition } from './definitions';
import { setDepthScopeLocked } from '../workspaceFiles/depthScopeLock';

const FILETREE_DEPTH_LIMIT = 3;

function isUri(value: unknown): value is vscode.Uri {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { fsPath?: unknown }).fsPath === 'string';
}

function collectExplorerResources(args: readonly unknown[]): vscode.Uri[] {
  const [resource, selectedResources] = args;
  const candidates = Array.isArray(selectedResources) && selectedResources.length > 0
    ? selectedResources
    : [resource];
  const resources = candidates.filter(isUri);
  return [...new Map(resources.map(uri => [uri.fsPath, uri])).values()];
}

async function getSelectedGraphFileIds(
  resources: readonly vscode.Uri[],
  provider: GraphViewProvider,
): Promise<string[]> {
  const graphFileIds = provider.getGraphData().nodes
    .filter(node => (node.nodeType ?? 'file') === 'file')
    .map(node => node.id);
  const graphFileIdSet = new Set(graphFileIds);
  const fileIds: string[] = [];

  for (const resource of resources) {
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(resource);
    if (!workspaceFolder) {
      continue;
    }

    const stat = await vscode.workspace.fs.stat(resource);
    const relativePath = path.relative(workspaceFolder.uri.fsPath, resource.fsPath);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      continue;
    }

    const graphPath = relativePath.replace(/\\/g, '/');
    if ((stat.type & vscode.FileType.File) !== 0) {
      if (graphFileIdSet.has(graphPath)) {
        fileIds.push(graphPath);
      }
      continue;
    }

    if ((stat.type & vscode.FileType.Directory) !== 0) {
      const directoryPrefix = graphPath ? `${graphPath}/` : '';
      fileIds.push(...graphFileIds.filter(fileId => fileId.startsWith(directoryPrefix)));
    }
  }

  return [...new Set(fileIds)];
}

async function openGraphView(): Promise<void> {
  await vscode.commands.executeCommand('workbench.view.extension.codegraphy');
  await vscode.commands.executeCommand('codegraphy.graphView.focus');
}

export function getNavCommands(provider: GraphViewProvider): CommandDefinition[] {
  return [
    {
      id: 'codegraphy.open',
      handler: openGraphView,
    },
    {
      id: 'codegraphy.openDependencyGraph',
      handler: async (...args) => {
        const fileIds = await getSelectedGraphFileIds(
          collectExplorerResources(args),
          provider,
        );
        if (fileIds.length === 0) {
          await vscode.window.showWarningMessage(
            'The selected files or directories are not in the current CodeGraphy index.',
          );
          return;
        }

        await openGraphView();
        provider.setDepthRootFiles(fileIds);
        await provider.setDepthLimit(FILETREE_DEPTH_LIMIT);
        await provider.setDepthMode(true);
        setDepthScopeLocked(provider, true);
        provider.sendToWebview({
          type: 'DEPTH_SCOPE_LOCK_UPDATED',
          payload: { locked: true },
        });
      },
    },
    { id: 'codegraphy.openInEditor', handler: () => { provider.openInEditor(); } },
    { id: 'codegraphy.fitView', handler: () => { provider.sendCommand('FIT_VIEW'); } },
    { id: 'codegraphy.zoomIn', handler: () => { provider.sendCommand('ZOOM_IN'); } },
    { id: 'codegraphy.zoomOut', handler: () => { provider.sendCommand('ZOOM_OUT'); } },
    { id: 'codegraphy.toggleDepthMode', handler: () => { provider.sendCommand('TOGGLE_DEPTH_MODE'); } },
  ];
}
