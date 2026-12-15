import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const installedChrome = process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app');
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 120000,
  use: {
    channel: installedChrome ? 'chrome' : undefined,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
  },
});
