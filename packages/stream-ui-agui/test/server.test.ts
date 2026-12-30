import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { EventSchemas } from '@ag-ui/core/schemas'
import { createClient } from '../src/index'
import type { AgUiServer } from '../src/server'
import { FIXTURE_NAMES, direct, fixture, startServer, view } from './helpers'

let server: AgUiServer
before(async () => void (server = await startServer()))
after(() => server.close())

const input = { threadId: 't', runId: 'r1', messages: [], tools: [], context: [], state: {}, forwardedProps: {} }
const post = (path: string, body: unknown = input, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  fetch(server.url + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })

for (const name of FIXTURE_NAMES) {
  test(`${name}: over HTTP the client reassembles the same tree as direct parsing`, async () => {
    const client = createClient({ url: `${server.url}/fixtures/${name}` })
    const result = await client.run().done
    assert.equal(result.outcome, 'success')
    assert.equal(result.surfaceIds.length, 1)
    assert.deepEqual(view(client.receiver.surfaces.get(result.surfaceIds[0]!)!), view(direct(...fixture(name).chunks.map((c) => c.data))))
    assert.deepEqual(client.receiver.warnings, [])
  })
}

test('the response is AG-UI over SSE: LF framing, one valid event per data line, started and finished', async () => {
  const response = await post('/fixtures/product-advisor')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'text/event-stream')
  const body = await response.text()
  assert.ok(!body.includes('\r'))
  const events = body.split('\n\n').filter(Boolean).map((frame) => {
    assert.match(frame, /^data: [^\n]+$/)
    return EventSchemas.parse(JSON.parse(frame.slice('data: '.length)))
  })
  assert.deepEqual(events[0], { type: 'RUN_STARTED', threadId: 't', runId: 'r1', protocolVersion: '1.0' })
  assert.deepEqual(events.at(-1), { type: 'RUN_FINISHED', threadId: 't', runId: 'r1', outcome: { type: 'success' } })
})

test('bad requests are refused before any run starts', async () => {
  const cases: [string, Promise<Response>, number][] = [
    ['unknown fixture', post('/fixtures/nope'), 404],
    ['path traversal', post('/fixtures/..%2Fpackage'), 404],
    ['wrong path', post('/agent'), 404],
    ['wrong method', fetch(`${server.url}/fixtures/messy`), 405],
    ['not declared as JSON', post('/fixtures/messy', JSON.stringify(input), { 'content-type': 'text/plain' }), 415],
    ['not JSON', post('/fixtures/messy', '{nope'), 400],
    ['not a RunAgentInput', post('/fixtures/messy', { runId: 1 }), 400],
    ['bad speed', post('/fixtures/messy?speed=-1'), 400],
    ['too large', post('/fixtures/messy', ' '.repeat(2_000_000)), 413],
  ]
  for (const [label, request, status] of cases) {
    const response = await request
    assert.equal(response.status, status, label)
    assert.equal(response.headers.get('content-type'), 'application/json', label)
    await response.body?.cancel()
  }
})

test('a refused request is reported by the client as an error', async () => {
  const result = await createClient({ url: `${server.url}/fixtures/nope` }).run().done
  assert.equal(result.outcome, 'error')
  assert.match(result.message ?? '', /404/)
})
