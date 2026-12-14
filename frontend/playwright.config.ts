import { defineConfig, devices } from '@playwright/test';

// End-to-end tests against the local stack: `supabase start` (repo root), then `npm run e2e`.
// The dev server is started if it is not already running.
export default defineConfig({
  testDir: './e2e',
  // Headless Chromium (CI and local) renders the 3D map with software WebGL; the three-resident
  // flow reloads the map several times and needs about two minutes there.
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5180',
    ...devices['Pixel 7'],
    // Pixel ratio 1: several 3D map pages at once otherwise overload headless software WebGL.
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  outputDir: '../.playwright-mcp/e2e-results',
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5180',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
