import assert from 'node:assert/strict'
import { createServer, type ServerResponse } from 'node:http'
import { test, type TestContext } from 'node:test'
import { createStreamUi, replay, type StreamUi } from '@techstore/stream-ui'
import { ACTIVITY_TYPE, createClient, type RunHandle } from '../src/index'
import type { RunEnd } from '../src/server'
import { fixture, onFreePort, startServer, trackedClock, until, view } from './helpers'

/** What the tree is after `ms` of the recording, with no transport. */
function after(ms: number): StreamUi {
  const ui = createStreamUi()
  const clock = trackedClock()
  replay(fixture('sales-dashboard'), ui, { clock })
  clock.advance(ms)
  return ui
}

/** A run held part-way through: the server's time only moves when the test says so. */
async function halfway(t: TestContext) {
  const clock = trackedClock()
  const ends: [string, RunEnd][] = []
  const server = await startServer({ clock, speed: 1, onRunEnd: (runId, how) => ends.push([runId, how]) })
  t.after(() => server.close())
  const client = createClient({ url: `${server.url}/fixtures/sales-dashboard` })
  const run: RunHandle = client.run()
  await until(() => client.receiver.surfaces.size === 1, 'the surface')
  const ui = [...client.receiver.surfaces.values()][0]!
  clock.advance(2000)
  const expected = after(2000)
  assert.ok(expected.getSnapshot().root.children.length > 0)
  await until(() => JSON.stringify(ui.getSnapshot().root) === JSON.stringify(expected.getSnapshot().root), 'half the stream')
  assert.ok(clock.pending() > 0)
  return { clock, ends, server, client, run, ui, expected }
}

test('disconnect: aborting stops the server replay and keeps what had arrived', async (t) => {
  const { clock, ends, run, ui, expected } = await halfway(t)
  run.abort()
  assert.equal((await run.done).outcome, 'aborted')
  await until(() => ends.length === 1, 'the server to notice')
  assert.deepEqual(ends, [[run.runId, 'disconnected']])
  assert.equal(clock.pending(), 0, 'the replay timer is still running')
  clock.runAll()
  expected.end('cancelled')
  assert.deepEqual(view(ui), view(expected))
})

test('cancellation: a run the server stops is closed as cancelled, not as success', async (t) => {
  const { clock, ends, server, run, ui, expected } = await halfway(t)
  assert.equal(server.cancel('no-such-run'), false)
  assert.equal(server.cancel(run.runId), true)
  assert.equal((await run.done).outcome, 'cancelled')
  assert.deepEqual(ends, [[run.runId, 'cancelled']])
  assert.equal(clock.pending(), 0)
  expected.end('cancelled')
  assert.deepEqual(view(ui), view(expected))
})

test('cancellation: closing the server cancels the runs in progress', async (t) => {
  const { clock, server, run, ui } = await halfway(t)
  await server.close()
  assert.equal((await run.done).outcome, 'cancelled')
  assert.equal(clock.pending(), 0)
  assert.equal(ui.getSnapshot().status, 'cancelled')
})

test('abort before the server has answered is still an abort', async (t) => {
  const server = await startServer()
  t.after(() => server.close())
  const client = createClient({ url: `${server.url}/fixtures/messy` })
  const run = client.run()
  run.abort()
  assert.equal((await run.done).outcome, 'aborted')
})

for (const [label, cut] of [
  ['the connection drops', (response: ServerResponse) => response.destroy()],
  ['the body just ends', (response: ServerResponse) => response.end()],
] as const) {
  test(`truncation: when ${label} with no terminal event, the run is not reported as success`, async (t) => {
    const events = [
      { type: 'RUN_STARTED', threadId: 't', runId: 'r' },
      { type: 'ACTIVITY_SNAPSHOT', messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [{ op: 'add', id: 'a', type: 'text' }] } },
    ]
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), () => setTimeout(() => cut(response), 30))
    })
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const port = await onFreePort(
      (port) =>
        new Promise<number>((resolve, reject) => {
          server.once('error', reject)
          server.listen(port, '127.0.0.1', () => resolve(port))
        }),
    )
    const client = createClient({ url: `http://127.0.0.1:${port}/` })
    const result = await client.run().done
    assert.equal(result.outcome, 'truncated')
    const ui = client.receiver.surfaces.get('s')!
    assert.equal(ui.getSnapshot().root.children.length, 1)
    assert.equal(ui.getSnapshot().status, 'truncated')
  })
}

const started = { type: 'RUN_STARTED', threadId: 't', runId: 'r' }
const finished = { type: 'RUN_FINISHED', threadId: 't', runId: 'r' }
test('a run that fails after writing leaves the screen failed', async () => {
  const body = [
    { type: 'RUN_STARTED', threadId: 't', runId: 'r' },
    { type: 'ACTIVITY_SNAPSHOT', messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [{ op: 'add', id: 'a', type: 'text' }] } },
    { type: 'ACTIVITY_SNAPSHOT', messageId: 7, activityType: ACTIVITY_TYPE, content: {} },
  ]
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join('')
  const fetch = async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  const client = createClient({ url: 'http://unused.invalid/', fetch })
  assert.equal((await client.run().done).outcome, 'error')
  assert.equal(client.receiver.surfaces.get('s')!.getSnapshot().status, 'failed')
})

for (const [label, events] of [
  ['opens without RUN_STARTED', [{ type: 'ACTIVITY_SNAPSHOT', messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [] } }]],
  ['carries a malformed event', [started, { type: 'ACTIVITY_SNAPSHOT', messageId: 7, activityType: ACTIVITY_TYPE, content: {} }]],
  ['has data that is not JSON', [started, '{nope']],
  ['goes on after the run closed', [started, finished, { type: 'ACTIVITY_SNAPSHOT', messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [] } }]],
] as const) {
  test(`a stream that ${label} is an error, not a truncation`, async () => {
    const body = events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join('')
    const fetch = async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    const result = await createClient({ url: 'http://unused.invalid/', fetch }).run().done
    assert.equal(result.outcome, 'error')
    assert.ok(result.message)
  })
}
