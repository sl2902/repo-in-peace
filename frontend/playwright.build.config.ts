import { defineConfig, devices } from '@playwright/test';

const PORT = 4199;

/**
 * Checks against the production build, served by `vite preview` (run `npm run build` first): what visitors to the live site get. The
 * dev server's helpers (window.repoInPeace, the opening move switched off) are not in this build, so these checks look at the page and
 * the network only. Run: `npm run build && npx playwright test -c playwright.build.config.ts`.
 */
export default defineConfig({
  testDir: './e2e-build',
  timeout: 300_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 720 } },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
