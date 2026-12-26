import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

mkdirSync(resolve('dist/electron'), { recursive: true });

await Promise.all([
  build({
    entryPoints: [resolve('electron/main.ts')],
    outfile: resolve('dist/electron/main.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
  }),
  build({
    entryPoints: [resolve('electron/preload.ts')],
    outfile: resolve('dist/electron/preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
  }),
]);

console.log('Electron main & preload built successfully.');
