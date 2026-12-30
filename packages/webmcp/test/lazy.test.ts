import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initWebMcp } from '../src/lazy'
import { installWebMcpDouble } from '../src/testing'

test('does nothing on a server or a browser without the API', async () => {
  assert.equal(await initWebMcp(), null)
  assert.equal(await initWebMcp({ window: undefined }), null)
  assert.equal(await initWebMcp({ window: { document: {} } }), null)
})

for (const shape of ['chrome', 'draft'] as const) {
  test(`registers the tools where the ${shape} API is`, async () => {
    const window = { document: {} }
    const double = installWebMcpDouble(window, shape)
    const registration = await initWebMcp({ window })
    assert.equal(registration?.toolNames.length, 5)
    assert.equal(double.list().length, 5)
  })
}

test('registers nothing once its signal is aborted', async () => {
  const window = { document: {} }
  const double = installWebMcpDouble(window)
  const controller = new AbortController()
  const registering = initWebMcp({ window, signal: controller.signal })
  controller.abort()
  await registering
  assert.equal(double.list().length, 0)
})
