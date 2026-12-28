import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative paths work at any GitHub Pages address
  build: {
    outDir: 'docs', // GitHub Pages can publish this folder straight from the main branch
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
    rollupOptions: { output: { manualChunks: (id) => (id.includes('rapier') ? 'rapier' : id.includes('node_modules/three') ? 'three' : undefined) } },
  },
  test: { include: ['tests/unit/**/*.test.js'] },
});
