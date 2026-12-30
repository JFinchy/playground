import { defineConfig, devices } from '@playwright/test'

const port = 3751

export default defineConfig({
  testDir: './browser',
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    // The pixel comparisons are exact. With partial raster, what a tile holds depends on the order
    // its parts happened to be repainted: a few pixels a shade apart between identical pages.
    launchOptions: { args: ['--disable-partial-raster'] },
  },
  webServer: {
    command: 'mix run --no-compile harness/serve.exs',
    env: { PORT: String(port), MIX_ENV: 'dev' },
    url: `http://127.0.0.1:${port}/blank`,
    reuseExistingServer: false,
  },
})
