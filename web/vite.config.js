import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Vite config — proxy `/api/*` ke Fastify (default :3000) sehingga
 * di komponen React kita cukup fetch path relatif tanpa CORS dance.
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
