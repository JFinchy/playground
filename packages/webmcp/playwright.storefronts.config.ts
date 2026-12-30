import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

/*
 * Each real app, registering its own tools, through the browser's own WebMCP implementation.
 * Opt-in (`pnpm test:storefronts`): it depends on the apps, so it is not part of `pnpm test`.
 * Ports 3910-3916 for the apps and 3960 for the stand-in API.
 *
 * web-leptos needs Rust and trunk, and web-phoenix needs Elixir, so neither runs by default:
 *   WEBMCP_APPS=web-leptos,web-phoenix pnpm test:storefronts
 */
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const API = 'http://localhost:3960'

/** The Vite apps run their dev server, with the API address rewritten (storefronts/vite.config.ts). */
const vite = (name: string, port: number) => ({
  name,
  port,
  command: `pnpm exec vite --config ${here('storefronts/vite.config.ts')} --port ${port} --strictPort`,
  env: {} as Record<string, string>,
})

const ALL = [
  vite('web-vanilla', 3910),
  vite('web-react', 3911),
  vite('web-solid', 3912),
  vite('web-svelte', 3913),
  {
    name: 'web-next',
    port: 3914,
    command: 'pnpm exec next build && pnpm exec next start -p 3914',
    env: { API_URL: API, NEXT_TELEMETRY_DISABLED: '1' },
  },
  {
    name: 'web-leptos',
    port: 3915,
    command: [
      'pnpm --filter @techstore/devtools build',
      'pnpm --filter @techstore/webmcp build:auto',
      'trunk build --release',
      'trunk serve --release --port 3915 --no-autoreload',
    ].join(' && '),
    env: { CARGO_INCREMENTAL: '0' },
  },
  {
    name: 'web-phoenix',
    port: 3916,
    command: [
      `node ${here('storefronts/seed-db.mjs')} ${here('test-results/phoenix.db')}`,
      'mix do deps.get --only prod + compile + assets.deploy',
      'mix phx.server',
    ].join(' && '),
    env: {
      MIX_ENV: 'prod',
      PORT: '3916',
      PHX_SERVER: 'true',
      PHX_HOST: 'localhost',
      DATABASE_PATH: here('test-results/phoenix.db'),
      // Throwaway, local only: prod config refuses to boot without one.
      SECRET_KEY_BASE: 'test-only-not-a-secret-'.repeat(4),
    },
  },
]

const wanted = process.env.WEBMCP_APPS?.split(',') ?? ['web-vanilla', 'web-react', 'web-solid', 'web-svelte', 'web-next']
const unknown = wanted.filter((name) => !ALL.some((app) => app.name === name))
if (unknown.length) throw new Error(`Unknown app(s) in WEBMCP_APPS: ${unknown.join(', ')}`)
const APPS = ALL.filter((app) => wanted.includes(app.name))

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
    },
  })),
  webServer: [
    { command: `node ${here('storefronts/api.mjs')} 3960`, url: `${API}/products`, reuseExistingServer: false },
    ...APPS.map(({ name, port, command, env }) => ({
      command,
      env,
      cwd: here(`../../apps/${name}`),
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      // A cold Rust or Elixir build takes minutes.
      timeout: 900_000,
    })),
  ],
})
