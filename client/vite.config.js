import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Follow the API's PORT from server/.env so the two never disagree.
  // (macOS AirPlay Receiver squats on 5000, so Mac users may set PORT=5001.)
  const serverEnv = loadEnv(mode, '../server', '');
  const api = `http://localhost:${serverEnv.PORT || 5000}`;

  return {
    plugins: [react()],
    server: {
      port: 5173,
      // Proxy keeps the browser on one origin in dev, so CORS and cookies
      // behave the same here as they will behind a reverse proxy later.
      proxy: {
        '/api': { target: api, changeOrigin: true },
        '/media': { target: api, changeOrigin: true },
      },
    },
  };
});
