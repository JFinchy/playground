import { defineConfig, devices } from '@playwright/test'

/** The dev server, not a build: its React warnings are console errors, which the tests fail on. */
const port = 3601

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: `pnpm exec vite --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
})
