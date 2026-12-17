import type { GraphViewProvider } from '../graphViewProvider';
import { getNavCommands } from './navigation';
import { getExportCommands } from './export';

export interface CommandDefinition {
  id: string;
  handler: (...args: unknown[]) => void | Promise<void>;
}

/** Returns all CodeGraphy command definitions. */
export function getCommandDefinitions(provider: GraphViewProvider): CommandDefinition[] {
  return [...getNavCommands(provider), ...getExportCommands(provider)];
}
