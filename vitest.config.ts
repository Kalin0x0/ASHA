import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Central test runner for the monorepo. Pure-logic packages and the web
 * library helpers are deterministic and run in a Node environment — no DB,
 * Redis, or browser required.
 */
const root = fileURLToPath(new URL('.', import.meta.url));
const pkg = (name: string) => resolve(root, `packages/${name}/src/index.ts`);

export default defineConfig({
  // Resolve workspace packages from source so tests run without a prior `dist`
  // build (the package `exports` point at dist, which CI/dev may not have built).
  resolve: {
    alias: {
      '@asha/config': pkg('config'),
      '@asha/contracts': pkg('contracts'),
      '@asha/crypto': pkg('crypto'),
      '@asha/db': pkg('db'),
      '@asha/events': pkg('events'),
      '@asha/logger': pkg('logger'),
      '@asha/proxy-labels': pkg('proxy-labels'),
      '@asha/rbac': pkg('rbac'),
      // Web app path alias ('@/x' → apps/web/src/x). Safe: the alias matcher only
      // matches '@' when followed by '/', so the '@asha/*' entries above are
      // unaffected.
      '@': resolve(root, 'apps/web/src'),
    },
  },
  // The API/agent classes use legacy NestJS decorators; tests instantiate them
  // directly (no DI metadata needed), but esbuild must accept the syntax.
  esbuild: {
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
  },
  test: {
    include: [
      'packages/**/src/**/*.test.ts',
      'apps/web/src/**/*.test.ts',
      'apps/api/src/**/*.test.ts',
      'apps/connection-proxy/src/**/*.test.ts',
      // apps/agent was missing here, so any test written for the Docker/K8s
      // provisioning path — GPU wiring, device passthrough, sidecar teardown —
      // would silently never run.
      'apps/agent/src/**/*.test.ts',
      // The Windows app is no workspace package; only its parts without Electron
      // are tested here.
      'desktop/src/**/*.test.ts',
    ],
    environment: 'node',
    passWithNoTests: false,
  },
});
