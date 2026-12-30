import { defineConfig, devices } from '@playwright/test'

/** `scripts/rust.mjs test` runs the suite twice: on a debug build, so that Leptos's own warnings
 * reach the console and fail the tests, then on the release build that `dist` holds. */
const port = 3660
const dir = process.env.HARNESS_DIR ?? 'target/harness'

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
    command: `node scripts/serve.mjs ${dir} ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
})
