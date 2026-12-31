import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { StreamUi, UiNode } from '@techstore/stream-ui'
import { FORWARDED_KEY, createClient, type AgUiInteraction, type Client, type RunHandle } from '../src/index'
import type { AgUiServer } from '../src/server'
import { find, startServer, trackedClock, until } from './helpers'

let server: AgUiServer
const received: AgUiInteraction[] = []
before(async () => void (server = await startServer({ onInteraction: (interaction) => received.push(interaction) })))
after(() => server.close())

/** What a host does: send on whatever the store says the user did. */
function wire(client: Client, surfaceId: string, ui: StreamUi): RunHandle[] {
  const runs: RunHandle[] = []
  ui.onInteraction((interaction) => runs.push(client.send(surfaceId, interaction)))
  return runs
}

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
  return { client, surfaceId, ui, node, runs: wire(client, surfaceId, ui) }
}

const replyText = (ui: StreamUi) => {
  const reply = ui.getNode('reply')
  return reply?.type === 'text' ? reply.props.text : undefined
}

test('a slider change reaches the server, and the reply updates the same screen', async () => {
  const { client, surfaceId, ui, node, runs } = await advisor()
  const slider = node('slider')
  received.length = 0
  ui.setValue(slider.id, 10_000_000)
  const result = await runs[0]!.done
  assert.equal(result.outcome, 'success')
  assert.deepEqual(received, [{ type: 'change', surfaceId, screenId: 'product-advisor', nodeId: slider.id, value: slider.props.max }])
  assert.deepEqual(result.surfaceIds, [surfaceId])
  assert.equal(client.receiver.surfaces.size, 1)
  assert.equal(client.receiver.surfaces.get(surfaceId), ui)
  assert.equal(replyText(ui), `Received: ${slider.id} = ${slider.props.max}`)
  assert.equal(ui.getSnapshot().status, 'done')
  assert.equal(node('slider').value, slider.props.max)
  assert.deepEqual(ui.getSnapshot().diagnostics, [])

  // A second interaction revises the first reply rather than adding another.
  ui.setValue(slider.id, slider.props.min)
  await runs[1]!.done
  assert.equal(replyText(ui), `Received: ${slider.id} = ${slider.props.min}`)
  assert.deepEqual(ui.getSnapshot().diagnostics, [])
})

test('a select change reaches the server', async () => {
  const { surfaceId, ui, node, runs } = await advisor()
  const select = node('select')
  const value = select.props.options.at(-1)!.value
  received.length = 0
  ui.setValue(select.id, value)
  await runs[0]!.done
  assert.deepEqual(received, [{ type: 'change', surfaceId, screenId: 'product-advisor', nodeId: select.id, value }])
})

for (const type of ['button', 'product'] as const) {
  test(`a ${type}'s button reaches the server with its action and the controls' values`, async () => {
    const { ui, node, runs } = await advisor()
    const target = node(type)
    const slider = node('slider')
    ui.setValue(slider.id, slider.props.min)
    await runs[0]!.done
    received.length = 0
    ui.press(target.id)
    await runs[1]!.done
    assert.equal(received.length, 1)
    const sent = received[0]!
    assert.ok(sent.type === 'action')
    assert.equal(sent.nodeId, target.id)
    assert.equal(sent.action, target.props.action)
    assert.equal(sent.values[slider.id], slider.props.min)
    assert.equal(sent.values[node('select').id], node('select').value)
    assert.equal(replyText(ui), `Received: ${target.props.action} from ${target.id}`)
  })
}

test('nothing is sent for a screen the client does not have', async () => {
  const { client } = await advisor()
  received.length = 0
  assert.throws(() => client.send('no-surface', { type: 'change', screenId: '', nodeId: 'a', value: 1 }), /no surface/)
  assert.deepEqual(received, [])
})

test('an interaction while the screen is still streaming leaves that stream alone', async (t) => {
  const clock = trackedClock()
  const seen: AgUiInteraction[] = []
  const slow = await startServer({ clock, speed: 1, onInteraction: (interaction) => seen.push(interaction) })
  t.after(() => slow.close())
  const client = createClient({ url: `${slow.url}/fixtures/product-advisor` })
  const first = client.run()
  await until(() => client.receiver.surfaces.size === 1, 'the surface')
  const [surfaceId, ui] = [...client.receiver.surfaces][0]!
  const runs = wire(client, surfaceId, ui)
  clock.advance(2500)
  await until(() => !!find(ui.getSnapshot().root, (node) => node.type === 'slider'), 'the slider')
  const slider = find(ui.getSnapshot().root, (node) => node.type === 'slider')!
  assert.ok(slider.type === 'slider')
  const chosen = slider.props.min + slider.props.step
  ui.setValue(slider.id, chosen)
  assert.equal((await runs[0]!.done).outcome, 'success')
  assert.equal(seen.length, 1)
  assert.equal(ui.getSnapshot().status, 'streaming')
  assert.equal(replyText(ui), `Received: ${slider.id} = ${chosen}`)
  clock.runAll()
  assert.equal((await first.done).outcome, 'success')
  assert.equal(ui.getSnapshot().status, 'done')
  assert.deepEqual(ui.getSnapshot().diagnostics, [])
  const after = ui.getNode(slider.id)!
  assert.ok(after.type === 'slider')
  assert.notEqual(after.props.value, chosen)
  assert.equal(after.value, chosen, "the stream overrode the user's choice")
})

test('a malformed interaction is refused before the run starts', async () => {
  received.length = 0
  const good = { surfaceId: 's', screenId: '', nodeId: 'a' }
  for (const interaction of [
    { type: 'change', ...good },
    { type: 'change', ...good, value: { nested: true } },
    { type: 'change', ...good, nodeId: 'not an id', value: 1 },
    { type: 'change', ...good, screenId: 'not an id', value: 1 },
    { type: 'change', surfaceId: 's', nodeId: 'a', value: 1 },
    { type: 'change', screenId: '', nodeId: 'a', value: 1 },
    { type: 'action', ...good, values: {} },
    { type: 'action', ...good, action: 'go', values: { a: null } },
    { type: 'drag', ...good },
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
