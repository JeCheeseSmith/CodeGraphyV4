import type { GraphViewProviderMessageListenerSource } from '../listener';
import {
  canOpenGraphPath,
  normalizeGraphMutationDirectory,
  resolveGraphOpenPath,
} from './pathResolution';
import type { GraphViewProviderPrimaryActions } from './types';
import { setDepthScopeLocked } from '../../../../workspaceFiles/depthScopeLock';

type FileActions = Pick<
  GraphViewProviderPrimaryActions,
  | 'openSelectedNode'
  | 'activateNode'
  | 'canOpenPath'
  | 'setFocusedFile'
  | 'setDepthScopeLocked'
  | 'openFile'
  | 'revealInExplorer'
  | 'copyToClipboard'
  | 'deleteFiles'
  | 'renameFile'
  | 'createFile'
  | 'createFolder'
  | 'toggleFavorites'
  | 'addToExclude'
  | 'getFileInfo'
>;

export function createFileActions(source: GraphViewProviderMessageListenerSource): FileActions {
  return {
    openSelectedNode: nodeId => source._openSelectedNode(resolveGraphOpenPath(source, nodeId)),
    activateNode: nodeId => source._activateNode(resolveGraphOpenPath(source, nodeId)),
    canOpenPath: filePath => canOpenGraphPath(source, filePath),
    setFocusedFile: filePath => source.setFocusedFile(filePath),
    setDepthScopeLocked: locked => setDepthScopeLocked(source, locked),
    openFile: filePath => source._openFile(resolveGraphOpenPath(source, filePath)),
    revealInExplorer: filePath => source._revealInExplorer(resolveGraphOpenPath(source, filePath)),
    copyToClipboard: text => source._copyToClipboard(text),
    deleteFiles: paths => source._deleteFiles(paths),
    renameFile: filePath => source._renameFile(filePath),
    createFile: directory => source._createFile(normalizeGraphMutationDirectory(directory)),
    createFolder: directory => source._createFolder(normalizeGraphMutationDirectory(directory)),
    toggleFavorites: paths => source._toggleFavorites(paths),
    addToExclude: patterns => source._addToExclude(patterns),
    getFileInfo: filePath => source._getFileInfo(resolveGraphOpenPath(source, filePath)),
  };
}
