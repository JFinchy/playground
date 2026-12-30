import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

/*
 * The DOM adapter against the real apps' markup, through the browser's own WebMCP
 * implementation. Opt-in (`pnpm test:storefronts`): it depends on the apps, so it is not part of
 * `pnpm test`. Ports 3910-3913 for the apps and 3960 for the stand-in API.
 */
export const APPS = [
  { name: 'web-vanilla', port: 3910 },
  { name: 'web-react', port: 3911 },
  { name: 'web-solid', port: 3912 },
  { name: 'web-svelte', port: 3913 },
]

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  testDir: './storefronts',
  outputDir: './test-results/storefronts',
  reporter: [['list']],
  workers: 1,
  projects: APPS.map(({ name, port }) => ({
    name,
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1280, height: 800 },
      baseURL: `http://localhost:${port}`,
      channel: process.env.WEBMCP_CHROME ? 'chrome' : 'chromium',
      launchOptions: { args: ['--enable-blink-features=WebMCP'] },
    },
  })),
  webServer: [
    { command: `node ${here('storefronts/api.mjs')} 3960`, url: 'http://localhost:3960/products', reuseExistingServer: false },
    ...APPS.map(({ name, port }) => ({
      command: `pnpm exec vite --config ${here('storefronts/vite.config.ts')} --port ${port} --strictPort`,
      cwd: here(`../../apps/${name}`),
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
    })),
  ],
})
