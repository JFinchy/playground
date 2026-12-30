/** How a screen ends, continues and is identified, and what goes back to the host. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStreamUi, FORMAT_VERSION, type Interaction, type StreamUi } from '../src/index'
import { add, nodeOf, wire } from './helpers'

const screen = (id: string, v: unknown = FORMAT_VERSION) => ({ op: 'screen', v, id })
const codes = (ui: StreamUi) => ui.getSnapshot().diagnostics.map((d) => d.code)
const ids = (ui: StreamUi) => ui.getSnapshot().root.children.map((node) => node.id)
const heard = (ui: StreamUi) => {
  const events: Interaction[] = []
  ui.onInteraction((event) => events.push(event))
  return events
}

for (const status of ['done', 'failed', 'cancelled', 'truncated'] as const) {
  test(`end('${status}') sets that status and keeps what had arrived`, () => {
    const ui = createStreamUi()
    ui.push(wire(add('a', 'text', { text: 'kept' })))
    const update = ui.end(status)
    assert.equal(ui.getSnapshot().status, status)
    assert.equal(update.revision, 2)
    assert.equal(nodeOf(ui, 'a', 'text').props.text, 'kept')
    // Only the first end counts.
    ui.end('failed')
    assert.equal(ui.getSnapshot().status, status)
  })
}

test('a stream that did not finish drops its half line without a diagnostic', () => {
  for (const status of ['failed', 'cancelled', 'truncated'] as const) {
    const ui = createStreamUi()
    ui.push(wire(add('a', 'text')) + '{"op":"add","id":"b","ty')
    ui.end(status)
    assert.deepEqual([ids(ui), codes(ui)], [['a'], []], status)
  }
  const ui = createStreamUi()
  ui.push('{"op":"add","id":"b","ty')
  ui.end()
  assert.deepEqual(codes(ui), ['invalid-json'])
})

test('reopen lets a reply update the screen, keeping what the user chose', () => {
  const ui = createStreamUi()
  ui.push(wire(add('budget', 'slider', { value: 800, max: 2000 }), add('total', 'metric', { label: 'Total' })))
  ui.end()
  ui.setValue('budget', 1200)

  const reopened = ui.reopen()
  assert.equal(ui.getSnapshot().status, 'streaming')
  assert.deepEqual([reopened.added, reopened.updated, reopened.removed], [[], [], []])
  assert.equal(reopened.revision, 4)

  ui.push(wire({ op: 'set', id: 'total', props: { value: 1150 } }, { op: 'set', id: 'budget', props: { value: 500 } }, add('note', 'text')))
  ui.end()
  assert.equal(ui.getSnapshot().status, 'done')
  assert.equal(nodeOf(ui, 'total', 'metric').props.value, 1150)
  assert.equal(nodeOf(ui, 'budget', 'slider').value, 1200)
  assert.deepEqual(ids(ui), ['budget', 'total', 'note'])
  assert.deepEqual(codes(ui), [])
})

test('reopen works from every ended status and starts with an empty line buffer', () => {
  for (const status of ['done', 'failed', 'cancelled', 'truncated'] as const) {
    const ui = createStreamUi()
    ui.push('{"op":"add","id":"half"')
    ui.end(status)
    ui.reopen()
    // A byte order mark starts the new segment, as it may start any stream.
    ui.push('\uFEFF' + wire(add('a', 'text')))
    ui.end()
    assert.deepEqual(ids(ui), ['a'], status)
    assert.deepEqual(codes(ui), status === 'done' ? ['invalid-json'] : [], status)
  }
})

test('reopening a stream that is still open changes nothing', () => {
  const ui = createStreamUi()
  ui.push('{"op":"add","id":"a",')
  const snapshot = ui.getSnapshot()
  ui.reopen()
  assert.equal(ui.getSnapshot(), snapshot)
  ui.push('"type":"text"}\n')
  assert.deepEqual(ids(ui), ['a'])
})

test('a screen line names the screen and draws nothing', () => {
  const ui = createStreamUi()
  assert.equal(ui.getSnapshot().screenId, '')
  const update = ui.push(wire(screen('advisor')))
  assert.equal(ui.getSnapshot().screenId, 'advisor')
  assert.deepEqual([update.revision, update.added, update.updated], [1, [], []])
  // A reply repeats it.
  ui.end()
  ui.reopen()
  ui.push(wire(screen('advisor'), add('a', 'text')))
  assert.deepEqual([ids(ui), codes(ui), ui.getSnapshot().status], [['a'], [], 'streaming'])
})

test('a screen line needs no id, and a bad id is only reported', () => {
  const ui = createStreamUi()
  ui.push(wire({ op: 'screen', v: 1 }, { op: 'screen', v: 1, id: 'not an id' }, { op: 'screen', v: 1, id: 7 }, add('a', 'text')))
  assert.deepEqual(codes(ui), ['invalid-id', 'invalid-id'])
  assert.deepEqual([ui.getSnapshot().screenId, ids(ui)], ['', ['a']])
})

for (const [what, line, code] of [
  ['a later format version', screen('s', 2), 'unsupported-version'],
  ['a version that is not a number', screen('s', '1'), 'unsupported-version'],
  ['no version', { op: 'screen', id: 's' }, 'unsupported-version'],
  ['another screen', screen('other'), 'screen-mismatch'],
] as const) {
  test(`${what} fails the screen and ignores the rest of the stream`, () => {
    const ui = createStreamUi()
    ui.push(wire(screen('s'), add('before', 'text'), line, add('after', 'text')))
    assert.deepEqual([ui.getSnapshot().status, ids(ui), codes(ui)], ['failed', ['before'], [code]])
    assert.equal(ui.getSnapshot().diagnostics[0]!.line, 3)

    // Later chunks of the same stream are ignored in silence, and closing it changes nothing.
    const snapshot = ui.getSnapshot()
    ui.push(wire(add('later', 'text')))
    ui.end()
    assert.equal(ui.getSnapshot(), snapshot)
    assert.equal(snapshot.screenId, 's')

    // A new segment is read again.
    ui.reopen()
    ui.push(wire(screen('s'), add('again', 'text')))
    ui.end()
    assert.deepEqual([ui.getSnapshot().status, ids(ui)], ['done', ['before', 'again']])
  })
}

test('a refused screen line without its newline still ends as failed', () => {
  const ui = createStreamUi()
  ui.push(JSON.stringify(screen('s', 2)))
  ui.end()
  assert.equal(ui.getSnapshot().status, 'failed')
})

test('every update says whether the stream or the user caused it', () => {
  const ui = createStreamUi()
  const causes: string[] = []
  ui.subscribe((update) => causes.push(update.cause))
  ui.push(wire(add('s', 'slider')))
  ui.setValue('s', 4)
  ui.end()
  ui.reopen()
  assert.deepEqual(causes, ['stream', 'user', 'stream', 'stream'])
  assert.equal(ui.setValue('missing', 1).cause, 'user')
})

test('an update made by the user while subscribers are told keeps its own cause', () => {
  const ui = createStreamUi()
  ui.subscribe((update) => {
    if (update.added.includes('s')) ui.setValue('s', 9)
  })
  const causes: string[] = []
  ui.subscribe((update) => causes.push(update.cause))
  ui.push(wire(add('s', 'slider')))
  assert.deepEqual(causes, ['stream', 'user'])
})

test('a change by the user is an interaction; a change by the stream is not', () => {
  const ui = createStreamUi()
  const events = heard(ui)
  ui.push(wire(screen('advisor'), add('s', 'slider', { value: 10 }), add('c', 'select', { options: ['red', 'blue'] })))
  ui.push(wire({ op: 'set', id: 's', props: { value: 20 } }))
  assert.deepEqual(events, [])

  ui.setValue('s', 500)
  ui.setValue('c', 'blue')
  assert.deepEqual(events, [
    // The value the control shows, so clamped.
    { type: 'change', screenId: 'advisor', nodeId: 's', value: 100 },
    { type: 'change', screenId: 'advisor', nodeId: 'c', value: 'blue' },
  ])

  // Nothing the user can see changes, so nothing is said.
  events.length = 0
  ui.setValue('s', 100)
  ui.setValue('c', 'nope')
  ui.setValue('missing', 1)
  assert.deepEqual(events, [])
})

test("pressing a button reports its action and every control's value", () => {
  const ui = createStreamUi()
  const events = heard(ui)
  ui.push(
    wire(
      add('box', 'layout'),
      add('s', 'slider', { value: 7 }, 'box'),
      add('buy', 'button', { action: 'add-bundle' }),
      add('p', 'product', { name: 'Desk' }),
      add('c', 'select', { options: ['a'], value: 'a' }),
    ),
  )
  const sent = ui.press('buy')
  assert.deepEqual(sent, { type: 'action', screenId: '', nodeId: 'buy', action: 'add-bundle', values: { s: 7, c: 'a' } })
  assert.equal(ui.press('p')?.type, 'action')
  assert.deepEqual(events.map((e) => e.nodeId), ['buy', 'p'])
  assert.deepEqual(events[0], sent)
})

test('there is nothing to press on a disabled button, a card with no button or any other node', () => {
  const ui = createStreamUi()
  const events = heard(ui)
  ui.push(wire(add('b', 'button', { disabled: true }), add('p', 'product', { buttonLabel: '' }), add('t', 'text')))
  const snapshot = ui.getSnapshot()
  for (const id of ['b', 'p', 't', 'root', 'missing']) assert.equal(ui.press(id), undefined, id)
  assert.deepEqual(events, [])
  assert.equal(ui.getSnapshot(), snapshot)
})

test('an interaction listener can unsubscribe, and one that throws harms no other', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const ui = createStreamUi()
  ui.push(wire(add('b', 'button')))
  let count = 0
  ui.onInteraction(() => {
    throw new Error('host bug')
  })
  const stop = ui.onInteraction(() => count++)
  assert.doesNotThrow(() => ui.press('b'))
  stop()
  ui.press('b')
  assert.equal(count, 1)
  assert.equal(logged.mock.callCount(), 2)
})
