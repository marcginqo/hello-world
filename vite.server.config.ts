import { defineConfig } from 'vite';

/** Compiles the server ahead of time, which halves the work of starting it. */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: true,
    outDir: 'dist-server',
    rolldownOptions: { input: ['server/index.ts', 'server/prepare.ts'] },
  },
});
