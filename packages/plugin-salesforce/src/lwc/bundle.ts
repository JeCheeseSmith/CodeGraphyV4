export interface LwcBundlePath {
  bundleName: string;
  /** File name without its directory, such as `card.html`. */
  fileName: string;
  /** True for `<bundle>/<bundle>.js`, the component class entry point. */
  isMainScript: boolean;
}

const LWC_BUNDLE_PATH = /(?:^|\/)lwc\/([^/]+)\/([^/]+)$/;

export function parseLwcBundlePath(filePath: string): LwcBundlePath | null {
  const match = LWC_BUNDLE_PATH.exec(filePath.replace(/\\/g, '/'));
  if (!match) {
    return null;
  }

  const [, bundleName, fileName] = match;
  return { bundleName, fileName, isMainScript: fileName === `${bundleName}.js` };
}
