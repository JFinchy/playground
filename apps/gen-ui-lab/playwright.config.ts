import { defineConfig, devices } from '@playwright/test'

/** The dev server, not a build: its React warnings are console errors, which the tests fail on. */
const port = 3601

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    // For the tests that compare pixels: with partial raster, what a page repainted as its stream
    // arrived can leave a rounded edge one shade off another page that has the very same DOM.
    launchOptions: { args: ['--disable-partial-raster'] },
  },
  webServer: {
    command: `pnpm exec vite --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    // Ports nothing listens on: `tests/embedded.spec.ts` answers for the harnesses itself.
    env: { LEPTOS_HARNESS_PORT: '3698', PHOENIX_HARNESS_PORT: '3798' },
  },
})
