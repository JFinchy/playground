import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createLogger, createServer } from 'vite'

/**
 * When Vite's dependency scan fails it finds dependencies only as pages ask for them, then
 * reloads the page to apply them: in CI that reload has landed in the middle of a test.
 */
test("the dev server's dependency scan succeeds from a cold cache", async () => {
  const errors: string[] = []
  const logger = createLogger('error')
  logger.error = (message) => void errors.push(message)
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'gen-ui-lab-vite-'))
  const server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    cacheDir,
    customLogger: logger,
    server: { port: 0, strictPort: false },
    // The order that fails: a Solid file scanned before anything else has resolved `react`,
    // which the scan's JSX settings ask for and the Solid package cannot see.
    optimizeDeps: { entries: ['../../packages/stream-ui-solid/src/mount.tsx'] },
  })
  try {
    await server.listen()
    await server.environments.client.depsOptimizer?.scanProcessing
    assert.deepEqual(errors, [])
  } finally {
    await server.close()
    await rm(cacheDir, { recursive: true, force: true })
  }
})
