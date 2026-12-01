import { defineConfig } from 'vitest/config';
// An inline PostCSS config stops Vite searching parent folders for one.
export default defineConfig({ css: { postcss: {} }, test: { environment: 'node' } });
