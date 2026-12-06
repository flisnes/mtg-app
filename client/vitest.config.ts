import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts on purpose: the app config pulls in the PWA
// plugin and https certs, none of which belong in a Node test run.
export default defineConfig({
  // The one build-time constant the app defines (see vite.config.ts), so a
  // module that reaches version.ts or errorLog.ts can be imported by a test.
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
  test: {
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
  },
});
