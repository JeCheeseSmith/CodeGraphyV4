// Stand-in for the `vscode` module so the vendored graph code can run inside Core.
let settings: Record<string, unknown> = {};

export function setSettings(next: Record<string, unknown>): void {
  settings = next;
}

const noop = (): undefined => undefined;

export const workspace = {
  getConfiguration: () => ({
    get: <T>(key: string, defaultValue: T): T =>
      (key in settings ? settings[key] : defaultValue) as T,
  }),
};

export const window = {
  showInformationMessage: noop,
  showErrorMessage: noop,
  showWarningMessage: noop,
};
