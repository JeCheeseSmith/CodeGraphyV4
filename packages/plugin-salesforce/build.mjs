import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);

execFileSync(
  process.execPath,
  [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.build.json'],
  { stdio: 'inherit' },
);

await build({
  entryPoints: ['src/plugin.ts'],
  outfile: 'dist/plugin.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  sourcemap: true,
  target: 'node22',
  // The vendored graph code targets the VS Code host; run it against a headless stand-in.
  alias: { vscode: fileURLToPath(new URL('./src/headlessVscode.ts', import.meta.url)) },
  // sql.js loads its wasm relative to its own package; apex-parser stays a runtime dependency.
  external: ['sql.js', 'apex-parser'],
  banner: {
    js: [
      "import { createRequire as __cgCreateRequire } from 'node:module';",
      "import { fileURLToPath as __cgFileURLToPath } from 'node:url';",
      "import { dirname as __cgDirname } from 'node:path';",
      'const require = __cgCreateRequire(import.meta.url);',
      'const __filename = __cgFileURLToPath(import.meta.url);',
      'const __dirname = __cgDirname(__filename);',
    ].join('\n'),
  },
});
