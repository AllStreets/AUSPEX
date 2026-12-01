import { defineConfig } from 'vitest/config';
// An inline (empty) PostCSS config stops Vite searching parent directories for one.
export default defineConfig({ css: { postcss: {} }, test: { environment: 'node' } });
