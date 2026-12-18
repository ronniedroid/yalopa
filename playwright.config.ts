import { defineConfig, devices } from '@playwright/test';

const port = 8788;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /cleanup\.spec/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testIgnore: /cleanup\.spec/ },
    // Deletes every class quiz in the local database, so it runs last, on its own.
    { name: 'cleanup', testMatch: /cleanup\.spec/, dependencies: ['desktop', 'phone'] },
  ],
  // Builds in "test" mode (local database, test password from .dev.vars.test) and serves it
  // with the same runtime Cloudflare uses.
  webServer: {
    command: `npm run db:local && npx astro build --mode test && npx astro preview --port ${port} --ignore-lock`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
