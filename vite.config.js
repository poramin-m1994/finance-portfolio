import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import htmlKit from './build/html-kit.js';

const root = import.meta.dirname;

// every .html file in the project root is a page
const input = Object.fromEntries(
  readdirSync(root)
    .filter((f) => f.endsWith('.html'))
    .map((f) => [f.replace(/\.html$/, ''), resolve(root, f)]),
);

export default defineConfig({
  base: './',
  plugins: [tailwindcss(), htmlKit()],
  build: {
    rollupOptions: { input },
    chunkSizeWarningLimit: 700, // ECharts is most of the bundle
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api/yahoo': {
        target: 'https://query1.finance.yahoo.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/yahoo/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0',
        },
      },
    },
  },
});
