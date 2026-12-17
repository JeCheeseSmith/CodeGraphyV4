import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as vscode from 'vscode';

import { getNavCommands } from '../../../src/extension/commands/navigation';

function makeProvider() {
  return {
    getGraphData: vi.fn(() => ({
      nodes: [
        { id: 'src/app.ts' },
        { id: 'src/lib.ts' },
        { id: 'src/nested/deep.ts' },
        { id: 'src', nodeType: 'folder' },
        { id: 'test/app.test.ts' },
      ],
      edges: [],
    })),
    openInEditor: vi.fn(),
    sendCommand: vi.fn(),
    sendToWebview: vi.fn(),
    setDepthRootFiles: vi.fn(),
    setDepthLimit: vi.fn(() => Promise.resolve()),
    setDepthMode: vi.fn(() => Promise.resolve()),
  };
}

describe('getNavCommands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(vscode.workspace.getWorkspaceFolder).mockImplementation((_uri) => ({
      uri: vscode.Uri.file('/workspace'),
      name: 'workspace',
      index: 0,
    }));
    vi.mocked(vscode.workspace.fs.stat).mockResolvedValue({
      type: vscode.FileType.File,
      ctime: 0,
      mtime: 0,
      size: 0,
    });
  });

  it('returns all expected navigation command definitions', () => {
    const provider = makeProvider();
    const commands = getNavCommands(provider as never);

    const ids = commands.map((cmd) => cmd.id);
    expect(ids).toContain('codegraphy.open');
    expect(ids).toContain('codegraphy.openDependencyGraph');
    expect(ids).toContain('codegraphy.openInEditor');
    expect(ids).toContain('codegraphy.fitView');
    expect(ids).toContain('codegraphy.zoomIn');
    expect(ids).toContain('codegraphy.zoomOut');
    expect(ids).toContain('codegraphy.toggleDepthMode');
  });

  describe('openDependencyGraph command', () => {
    it('opens selected indexed files at depth three and locks their scope', async () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((command) =>
        command.id === 'codegraphy.openDependencyGraph'
      )!;
      const appUri = vscode.Uri.file('/workspace/src/app.ts');
      const libUri = vscode.Uri.file('/workspace/src/lib.ts');

      await cmd.handler(appUri, [appUri, libUri]);

      expect(provider.setDepthRootFiles).toHaveBeenCalledWith([
        'src/app.ts',
        'src/lib.ts',
      ]);
      expect(provider.setDepthLimit).toHaveBeenCalledWith(3);
      expect(provider.setDepthMode).toHaveBeenCalledWith(true);
      expect(provider.sendToWebview).toHaveBeenCalledWith({
        type: 'DEPTH_SCOPE_LOCK_UPDATED',
        payload: { locked: true },
      });
    });

    it('does not open the graph when no selected file is indexed', async () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((command) =>
        command.id === 'codegraphy.openDependencyGraph'
      )!;

      await cmd.handler(vscode.Uri.file('/workspace/src/missing.ts'));

      expect(provider.setDepthRootFiles).not.toHaveBeenCalled();
      expect(vscode.window.showWarningMessage).toHaveBeenCalled();
    });

    it('uses every indexed file below a selected directory as a root', async () => {
      vi.mocked(vscode.workspace.fs.stat).mockResolvedValue({
        type: vscode.FileType.Directory,
        ctime: 0,
        mtime: 0,
        size: 0,
      });
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((command) =>
        command.id === 'codegraphy.openDependencyGraph'
      )!;

      await cmd.handler(vscode.Uri.file('/workspace/src'));

      expect(provider.setDepthRootFiles).toHaveBeenCalledWith([
        'src/app.ts',
        'src/lib.ts',
        'src/nested/deep.ts',
      ]);
    });
  });

  describe('open command', () => {
    it('opens the CodeGraphy container and focuses the graph view', async () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((cmd) => cmd.id === 'codegraphy.open')!;

      await cmd.handler();

      expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
        'workbench.view.extension.codegraphy'
      );
      expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
        'codegraphy.graphView.focus'
      );
    });
  });

  describe('openInEditor command', () => {
    it('calls openInEditor on the provider', () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((cmd) => cmd.id === 'codegraphy.openInEditor')!;

      cmd.handler();

      expect(provider.openInEditor).toHaveBeenCalledOnce();
    });
  });

  describe('fitView command', () => {
    it('sends FIT_VIEW command to the provider', () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((cmd) => cmd.id === 'codegraphy.fitView')!;

      cmd.handler();

      expect(provider.sendCommand).toHaveBeenCalledWith('FIT_VIEW');
    });
  });

  describe('zoomIn command', () => {
    it('sends ZOOM_IN command to the provider', () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((cmd) => cmd.id === 'codegraphy.zoomIn')!;

      cmd.handler();

      expect(provider.sendCommand).toHaveBeenCalledWith('ZOOM_IN');
    });
  });

  describe('zoomOut command', () => {
    it('sends ZOOM_OUT command to the provider', () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((cmd) => cmd.id === 'codegraphy.zoomOut')!;

      cmd.handler();

      expect(provider.sendCommand).toHaveBeenCalledWith('ZOOM_OUT');
    });
  });

  describe('toggleDepthMode command', () => {
    it('sends TOGGLE_DEPTH_MODE command to the provider', () => {
      const provider = makeProvider();
      const commands = getNavCommands(provider as never);
      const cmd = commands.find((cmd) => cmd.id === 'codegraphy.toggleDepthMode')!;

      cmd.handler();

      expect(provider.sendCommand).toHaveBeenCalledWith('TOGGLE_DEPTH_MODE');
    });
  });

});
