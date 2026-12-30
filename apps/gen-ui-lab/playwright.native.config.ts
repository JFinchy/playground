/**
 * The lab in front of the real Leptos and Phoenix harnesses. Needs their toolchains: a renderer
 * without one is skipped, loudly, unless REQUIRE_RUST or REQUIRE_ELIXIR says to fail.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

const port = 3602

const HARNESSES = [
  { name: 'leptos', script: 'stream-ui-leptos/scripts/rust.mjs', serve: 'serve', port: 3662, path: '/', required: 'REQUIRE_RUST' },
  { name: 'phoenix', script: 'stream-ui-phoenix/scripts/elixir.mjs', serve: 'dev', port: 3752, path: '/blank', required: 'REQUIRE_ELIXIR' },
]

const scriptOf = (script: string) => fileURLToPath(new URL(`../../packages/${script}`, import.meta.url))

// Looked for once: the workers read this file too, and inherit the answer.
process.env.LAB_HARNESSES ??= HARNESSES.filter(({ name, script, required }) => {
  const { status, stderr } = spawnSync(process.execPath, [scriptOf(script), 'available'], { encoding: 'utf8' })
  if (status === 0) return true
  if (process.env[required]) throw new Error(`${required} is set, but: ${stderr.trim()}`)
  console.warn(`gen-ui-lab test:native: SKIPPED ${name}. ${stderr.trim()}. It was NOT tested in the lab.`)
  return false
})
  .map(({ name }) => name)
  .join(',')

const served = HARNESSES.filter(({ name }) => process.env.LAB_HARNESSES!.split(',').includes(name))

export default defineConfig({
  testDir: './native',
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${port}` },
  webServer: [
    {
      command: `pnpm exec vite --port ${port}`,
      url: `http://127.0.0.1:${port}`,
      reuseExistingServer: false,
      env: { LEPTOS_HARNESS_PORT: '3662', PHOENIX_HARNESS_PORT: '3752' },
    },
    ...served.map((harness) => ({
      command: `node ${JSON.stringify(scriptOf(harness.script))} ${harness.serve}`,
      url: `http://127.0.0.1:${harness.port}${harness.path}`,
      env: { PORT: String(harness.port) },
      reuseExistingServer: false,
      // The first run compiles.
      timeout: 900_000,
      stdout: 'pipe' as const,
    })),
  ],
})
