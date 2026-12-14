import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Снимает `type="module"` и `crossorigin` с собранной разметки.
 * Без этого статическая сборка не открывается с `file://` (двойным щелчком),
 * то есть перестаёт быть автономной. Годно для IIFE-бандла.
 */
const fileProtocolPlugin: Plugin = {
  name: 'iife-file-protocol',
  apply: 'build',
  transformIndexHtml: (html) =>
    html
      .replace(/<script type="module" crossorigin/g, '<script defer')
      .replace(/ crossorigin/g, ''),
};

export default defineConfig({
  base: './',
  plugins: [fileProtocolPlugin],
  build: {
    target: 'es2022',
    outDir: 'dist',
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      output: { format: 'iife' },
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
  },
});
