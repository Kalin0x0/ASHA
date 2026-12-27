import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const shared = { absWorkingDir: root, bundle: true, outdir: out, legalComments: 'none', logLevel: 'info' };

mkdirSync(out, { recursive: true });
await Promise.all([
  build({
    ...shared,
    entryPoints: ['src/main.ts', 'src/preload.ts'],
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    // Loaded from node_modules, which electron-builder packs along.
    external: ['electron', 'electron-updater'],
  }),
  build({ ...shared, entryPoints: ['src/ui/app.ts'], platform: 'browser', format: 'iife', target: 'chrome140' }),
]);
for (const file of ['app.html', 'app.css', 'logo.png']) copyFileSync(path.join(root, 'src/ui', file), path.join(out, file));
for (const file of ['icon.ico', 'trayTemplate.png', 'trayTemplate@2x.png']) {
  copyFileSync(path.join(root, 'assets', file), path.join(out, file));
}
