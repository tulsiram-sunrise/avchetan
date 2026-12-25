import { defineConfig } from '@playwright/test';

/**
 * The PC's screenshot tests (looks/, docs/product/new-look.md §5). They open the Vite build in
 * Microsoft Edge, the engine of the app's WebView2, so they run on Windows only (CI's
 * `desktop-looks` job). Run `pnpm --filter @avchetan/desktop looks`.
 */
export default defineConfig({
  testDir: 'looks',
  testMatch: '*.pw.ts',
  snapshotPathTemplate: '{testDir}/screens/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  expect: {
    // Text drawn by another Edge build differs by a few pixels' smoothing; a changed look doesn't.
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' },
  },
  use: {
    baseURL: 'http://localhost:4174',
    channel: 'msedge',
    viewport: { width: 1100, height: 900 },
    timezoneId: 'UTC',
    locale: 'en-GB',
  },
  webServer: {
    command: 'pnpm vite preview --port 4174 --strictPort',
    url: 'http://localhost:4174/main.html',
    reuseExistingServer: !process.env.CI,
  },
});
