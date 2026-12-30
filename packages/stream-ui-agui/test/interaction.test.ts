import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { StreamUi, UiNode } from '@techstore/stream-ui'
import { FORWARDED_KEY, createClient, type Interaction } from '../src/index'
import type { AgUiServer } from '../src/server'
import { find, startServer, trackedClock, until } from './helpers'

let server: AgUiServer
const received: Interaction[] = []
before(async () => void (server = await startServer({ onInteraction: (interaction) => received.push(interaction) })))
after(() => server.close())

async function advisor() {
  const client = createClient({ url: `${server.url}/fixtures/product-advisor` })
  const { surfaceIds } = await client.run().done
  const surfaceId = surfaceIds[0]!
  const ui = client.receiver.surfaces.get(surfaceId)!
  const node = <T extends UiNode['type']>(type: T) => {
    const found = find(ui.getSnapshot().root, (candidate) => candidate.type === type)
    assert.ok(found, `the fixture has no ${type}`)
    return found as Extract<UiNode, { type: T }>
  }
  return { client, surfaceId, ui, node }
}

const texts = (ui: StreamUi) => JSON.stringify(ui.getSnapshot().root)

test('a slider change reaches the server, clamped as the surface shows it', async () => {
  const { client, surfaceId, node } = await advisor()
  const slider = node('slider')
  received.length = 0
  const result = await client.interact(surfaceId, slider.id, 10_000_000).done
  assert.equal(result.outcome, 'success')
  assert.deepEqual(received, [{ type: 'change', surfaceId, nodeId: slider.id, value: slider.props.max }])
  assert.equal(node('slider').value, slider.props.max)
  // The reply is a screen of its own: a finished stream cannot be reopened.
  assert.equal(result.surfaceIds.length, 1)
  assert.notEqual(result.surfaceIds[0], surfaceId)
  const reply = client.receiver.surfaces.get(result.surfaceIds[0]!)!
  assert.ok(texts(reply).includes(`${slider.id} = ${slider.props.max}`))
  assert.equal(reply.getSnapshot().status, 'done')
})

test('a select change reaches the server', async () => {
  const { client, surfaceId, node } = await advisor()
  const select = node('select')
  const value = select.props.options.at(-1)!.value
  received.length = 0
  await client.interact(surfaceId, select.id, value).done
  assert.deepEqual(received, [{ type: 'change', surfaceId, nodeId: select.id, value }])
})

for (const type of ['button', 'product'] as const) {
  test(`a ${type}'s button reaches the server with its action and the controls' values`, async () => {
    const { client, surfaceId, ui, node } = await advisor()
    const target = node(type)
    const slider = node('slider')
    ui.setValue(slider.id, slider.props.min)
    received.length = 0
    await client.interact(surfaceId, target.id).done
    assert.equal(received.length, 1)
    const sent = received[0]!
    assert.equal(sent.type, 'action')
    assert.ok(sent.type === 'action')
    assert.equal(sent.nodeId, target.id)
    assert.equal(sent.action, target.props.action)
    assert.equal(sent.values[slider.id], slider.props.min)
    assert.equal(sent.values[node('select').id], node('select').value)
  })
}

test('an interaction the surface does not allow is never sent', async () => {
  const { client, surfaceId, node } = await advisor()
  received.length = 0
  assert.throws(() => client.interact('no-surface', 'x'), /no surface/)
  assert.throws(() => client.interact(surfaceId, 'no-node'), /no node/)
  assert.throws(() => client.interact(surfaceId, node('text').id), /cannot be interacted with/)
  assert.throws(() => client.interact(surfaceId, node('select').id, 'not-an-option'), /not an option/)
  assert.throws(() => client.interact(surfaceId, node('slider').id, 'loud'), /number/)
  assert.deepEqual(received, [])
})

test('an interaction while the screen is still streaming leaves that stream alone', async (t) => {
  const clock = trackedClock()
  const seen: Interaction[] = []
  const slow = await startServer({ clock, speed: 1, onInteraction: (interaction) => seen.push(interaction) })
  t.after(() => slow.close())
  const client = createClient({ url: `${slow.url}/fixtures/product-advisor` })
  const first = client.run()
  await until(() => client.receiver.surfaces.size === 1, 'the surface')
  const [surfaceId, ui] = [...client.receiver.surfaces][0]!
  clock.advance(2500)
  await until(() => !!find(ui.getSnapshot().root, (node) => node.type === 'slider'), 'the slider')
  const slider = find(ui.getSnapshot().root, (node) => node.type === 'slider')!
  assert.ok(slider.type === 'slider')
  const chosen = slider.props.min + slider.props.step
  assert.equal((await client.interact(surfaceId, slider.id, chosen).done).outcome, 'success')
  assert.equal(seen.length, 1)
  assert.equal(ui.getSnapshot().status, 'streaming')
  clock.runAll()
  assert.equal((await first.done).outcome, 'success')
  assert.equal(ui.getSnapshot().status, 'done')
  const after = ui.getNode(slider.id)!
  assert.ok(after.type === 'slider')
  assert.notEqual(after.props.value, chosen)
  assert.equal(after.value, chosen, "the stream overrode the user's choice")
})

test('a malformed interaction is refused before the run starts', async () => {
  received.length = 0
  for (const interaction of [
    { type: 'change', surfaceId: 's', nodeId: 'a' },
    { type: 'change', surfaceId: 's', nodeId: 'a', value: { nested: true } },
    { type: 'change', surfaceId: 's', nodeId: 'not an id', value: 1 },
    { type: 'action', surfaceId: 's', nodeId: 'a', values: {} },
    { type: 'action', surfaceId: 's', nodeId: 'a', action: 'go', values: { a: null } },
    { type: 'drag', surfaceId: 's', nodeId: 'a' },
    'click',
  ]) {
    const response = await fetch(`${server.url}/fixtures/product-advisor`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ threadId: 't', runId: 'r', messages: [], forwardedProps: { [FORWARDED_KEY]: { interaction } } }),
    })
    assert.equal(response.status, 400, JSON.stringify(interaction))
    await response.body?.cancel()
  }
  assert.deepEqual(received, [])
})
