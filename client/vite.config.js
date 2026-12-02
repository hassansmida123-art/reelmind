import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Proxy keeps the browser on one origin in dev, so CORS and cookies
    // behave the same here as they will behind a reverse proxy later.
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
      '/media': { target: 'http://localhost:5000', changeOrigin: true },
    },
  },
});
