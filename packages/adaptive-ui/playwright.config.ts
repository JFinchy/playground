import { defineConfig, devices } from '@playwright/test'

// 3700 is the demo's dev port; the tests run their own server so they never reuse it.
const PORT = 3701

export default defineConfig({
  testDir: './browser',
  outputDir: './test-results',
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], viewport: { width: 1100, height: 700 }, baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `vite --config demo/vite.config.ts --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
})
