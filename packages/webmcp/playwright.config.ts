import { defineConfig, devices } from '@playwright/test'

// 3900 is the demo's dev port; the tests run their own server so they never reuse it.
const PORT = 3901
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }
/** Turns on the browser's own, unreleased, `document.modelContext`. */
const launchOptions = { args: ['--enable-blink-features=WebMCP'] }

export default defineConfig({
  testDir: './browser',
  outputDir: './test-results',
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    // The test double, in an ordinary browser.
    { name: 'double', use: desktop },
    // The implementation inside Playwright's own Chromium.
    { name: 'real-chromium', use: { ...desktop, channel: 'chromium', launchOptions } },
    // The implementation inside the installed Google Chrome: `pnpm test:chrome`.
    ...(process.env.WEBMCP_CHROME ? [{ name: 'real-chrome', use: { ...desktop, channel: 'chrome', launchOptions } }] : []),
  ],
  webServer: {
    command: `vite --config demo/vite.config.ts --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
})
