import { defineConfig, devices } from '@playwright/test';

// Device layout checks (docs/ui-device-checklist.md): the same sheet checks on phones, tablets and
// desktop, in WebKit (iPhone/iPad, = Safari) and Chromium (Android, desktop). Local only, against
// the local stack: `supabase start`, optionally the market seed (supabase/dev/dev-seed-market-trades.sql),
// then `npm run check:devices`. One-time browser install: `npx playwright install webkit chromium`.
// Screenshots for a human look land in .playwright-mcp/device-checks/<device>/ (git-ignored).
// A dev server that is already running wins (Vite refuses a second one): BASE_URL=http://localhost:5173.
const baseURL = process.env.BASE_URL ?? 'http://localhost:5180';
const viewports = [
  // Phones (smallest and largest of each family; heights already exclude the browser bars)
  { name: 'iphone-se', use: devices['iPhone SE'] },
  { name: 'iphone-13', use: devices['iPhone 13'] },
  { name: 'iphone-15-pro-max', use: devices['iPhone 15 Pro Max'] },
  { name: 'galaxy-s9-plus', use: devices['Galaxy S9+'] },
  { name: 'pixel-7', use: devices['Pixel 7'] },
  // Tablets, portrait and landscape
  { name: 'ipad-mini', use: devices['iPad Mini'] },
  { name: 'ipad-mini-landscape', use: devices['iPad Mini landscape'] },
  { name: 'ipad-pro-11-landscape', use: devices['iPad Pro 11 landscape'] },
  { name: 'galaxy-tab-s9', use: devices['Galaxy Tab S9'] },
  { name: 'galaxy-tab-s4-landscape', use: devices['Galaxy Tab S4 landscape'] },
  // Desktop
  { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
];

export default defineConfig({
  testDir: './device-checks',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  // Every page renders the 3D map with software WebGL; more workers starve each other.
  workers: 3,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  outputDir: '../.playwright-mcp/device-checks-results',
  projects: viewports.map((v) => ({ name: v.name, use: { ...v.use, deviceScaleFactor: 1 } })),
  webServer: process.env.BASE_URL
    ? undefined
    : { command: 'npm run dev', url: baseURL, reuseExistingServer: true, timeout: 60_000 },
});
