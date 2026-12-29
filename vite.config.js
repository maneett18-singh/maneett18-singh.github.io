import { defineConfig } from 'vite';
// Relative paths, so the build works at a domain root or under a GitHub Pages project path
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 900 } });
