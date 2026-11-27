import { defineConfig } from 'vite';

// GlanceGram ships as a packaged .ehpk loaded by the Even App WebView, so
// asset URLs must be relative to the package root.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
