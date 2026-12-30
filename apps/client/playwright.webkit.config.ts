import { defineConfig, devices } from '@playwright/test';

// The tests that need Safari's engine (`mise run test:webkit`): the dev scenes in Playwright's
// WebKit, against the dev server. Not part of CI: the job `visual` runs Chromium only.
export default defineConfig({
  testDir: 'visual',
  testMatch: '**/*.webkit.spec.ts',
  outputDir: 'node_modules/.playwright',
  reporter: 'list',
  use: {
    ...devices['Desktop Safari'],
    baseURL: 'http://localhost:5198',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  },
  projects: [{ name: 'webkit' }],
  webServer: {
    command: 'pnpm exec vite --port 5198 --strictPort',
    url: 'http://localhost:5198',
  },
});
