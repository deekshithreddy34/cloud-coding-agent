import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: origin, trace: 'retain-on-failure' },
  webServer: {
    command: 'bun run dev --host 127.0.0.1 --port 4173 --strictPort',
    url: origin,
    env: { VITE_API_ORIGIN: origin },
  },
});
