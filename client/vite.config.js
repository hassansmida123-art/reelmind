import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The API's port, from server/.env, so the proxy and the server never
 * disagree. (macOS AirPlay Receiver squats on 5000, so Mac users may set
 * PORT=5001.)
 *
 * Read by hand on purpose. Vite's loadEnv() treats any NODE_ENV it finds
 * as the user's choice of build mode, and server/.env says
 * NODE_ENV=development: using it here made `vite build` bundle React's
 * development build, which more than doubled the size of the app.
 */
function apiPort() {
  // The environment wins over the file, as it did with loadEnv(): a test
  // harness can start Vite with PORT=<its server's port>.
  const fromEnv = process.env.API_PORT ?? process.env.PORT;
  if (fromEnv) return fromEnv;
  try {
    const env = readFileSync(new URL('../server/.env', import.meta.url), 'utf8');
    return env.match(/^\s*PORT\s*=\s*"?(\d+)"?\s*$/m)?.[1] ?? 5000;
  } catch {
    return 5000; // no server/.env yet
  }
}

export default defineConfig(() => {
  const api = `http://localhost:${apiPort()}`;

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
