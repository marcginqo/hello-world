import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Writes sw.js with the names of all files the app needs to open. */
function storedApp(): Plugin {
  return {
    name: 'stored-app',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const built = Object.keys(bundle)
          .filter((name) => /\.(js|css)$/.test(name) || /latin-wght/.test(name))
          .map((name) => `/${name}`);
        const files = ['/', ...built.sort()];
        const template = readFileSync('src/sw.js', 'utf8');
        const version = createHash('sha256').update(template + files.join()).update(readFileSync('index.html')).digest('hex').slice(0, 12);
        this.emitFile({
          type: 'asset', fileName: 'sw.js',
          source: template.replace('__FILES__', JSON.stringify(files)).replace('__VERSION__', JSON.stringify(version)),
        });
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), storedApp()],
  server: {
    proxy: { '/api': `http://localhost:${process.env.PORT ?? 8787}` },
  },
});
