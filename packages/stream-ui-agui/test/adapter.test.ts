import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventType, type AGUIEvent } from '@ag-ui/core'
import { EventSchemas } from '@ag-ui/core/schemas'
import { LIMITS } from '@techstore/stream-ui'
import { ACTIVITY_TYPE, createEncoder, createReceiver, toWire, type Entry } from '../src/index'
import { FIXTURE_NAMES, direct, fixture, textOf, view } from './helpers'

function encode(chunks: string[]): AGUIEvent[] {
  const encoder = createEncoder('surface-1')
  return [encoder.open(), ...chunks.flatMap((chunk) => encoder.push(chunk)), ...encoder.end()]
}

/** A whole run as a consumer receives it: through JSON, as on any transport. */
function receive(events: AGUIEvent[]) {
  const receiver = createReceiver()
  const run = receiver.openRun()
  const wrapped: AGUIEvent[] = [
    { type: EventType.RUN_STARTED, threadId: 't', runId: 'r' },
    ...events,
    { type: EventType.RUN_FINISHED, threadId: 't', runId: 'r' },
  ]
  for (const event of wrapped) {
    EventSchemas.parse(event)
    run.handle(JSON.parse(JSON.stringify(event)) as AGUIEvent)
  }
  const ui = receiver.surfaces.get('surface-1')
  assert.ok(ui, 'no surface was created')
  return { receiver, ui }
}

/** The operations carried by the events, as wire text. */
const wireOf = (events: AGUIEvent[]) =>
  events
    .flatMap((event) => (event.type === EventType.ACTIVITY_DELTA ? event.patch : []))
    .map((patch) => toWire([(patch as { value: Entry }).value]))
    .join('')

for (const name of FIXTURE_NAMES) {
  const recording = fixture(name)
  const chunks = recording.chunks.map((chunk) => chunk.data)

  test(`${name}: stream-ui to AG-UI and back gives the same tree as direct parsing`, () => {
    assert.deepEqual(view(receive(encode(chunks)).ui), view(direct(...chunks)))
  })

  test(`${name}: the operations read back out of the events parse to the same tree`, () => {
    assert.deepEqual(view(direct(wireOf(encode(chunks)))), view(direct(...chunks)))
  })

  test(`${name}: how the text was chunked does not matter`, () => {
    assert.deepEqual(view(receive(encode([textOf(recording)])).ui), view(direct(...chunks)))
  })
}

test('text split at every position still round-trips', () => {
  const text = textOf(fixture('messy'))
  for (let split = 0; split <= text.length; split++) {
    const chunks = [text.slice(0, split), text.slice(split)]
    assert.deepEqual(view(receive(encode(chunks)).ui), view(direct(...chunks)), `split at ${split}`)
  }
})

test('operations travel as JSON objects, one activity delta per chunk that completes a line', () => {
  const encoder = createEncoder('surface-1')
  assert.deepEqual(encoder.open(), {
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: 'surface-1',
    activityType: ACTIVITY_TYPE,
    content: { ops: [] },
  })
  assert.deepEqual(encoder.push('{"op":"add","id":"a",'), [])
  assert.deepEqual(encoder.push('"type":"text"}\n{"op":"remove","id":"a"}\n{"op"'), [
    {
      type: EventType.ACTIVITY_DELTA,
      messageId: 'surface-1',
      activityType: ACTIVITY_TYPE,
      patch: [
        { op: 'add', path: '/ops/-', value: { op: 'add', id: 'a', type: 'text' } },
        { op: 'add', path: '/ops/-', value: { op: 'remove', id: 'a' } },
      ],
    },
  ])
})

test('lines that JSON cannot carry faithfully keep their diagnostics', () => {
  const add = '{"op":"add","id":"a","type":"slider","props":{"value":5}}'
  const lines = [
    `\uFEFF${add}`,
    '',
    '  \r',
    '[1,2]',
    '"just a string"',
    'null',
    '{"op":"set","id":"a","props":{"value":1e999}}',
    '{"op":"add","id":"zero","type":"metric","props":{"value":-0}}',
    '{"op":"set","id":"a","props":{"__proto__":{"value":9}}}',
    '{"op":"set","id":"a","props":{"value":7}}\r',
    'x'.repeat(LIMITS.line + 1),
    `{"op":"add","id":"b","type":"text","props":{"text":"${'y'.repeat(LIMITS.line)}"}}`,
    '{"op":"add","id":"deep","type":"table","props":{"rows":' + '['.repeat(20_000) + ']'.repeat(20_000) + '}}',
    '{"op":"add","id":"c","type":"text","props":{"text":"lone \\ud800"}}',
    'cut off {"op":',
  ]
  const text = lines.join('\n')
  const expected = view(direct(text))
  assert.ok(expected.diagnostics.length >= 8)
  assert.deepEqual(view(receive(encode([text])).ui), expected)
  // A line far over the cap arriving in pieces is not held in memory, and is still counted.
  const endless = ['z'.repeat(LIMITS.line), 'z'.repeat(LIMITS.line), 'z'.repeat(LIMITS.line), `\n${add}\n`]
  assert.deepEqual(view(receive(encode(endless)).ui), view(direct(...endless)))
})

test('only one byte order mark is forgiven, as in direct parsing', () => {
  const text = '\uFEFF\uFEFF{"op":"add","id":"a","type":"text"}\n'
  assert.deepEqual(view(receive(encode([text])).ui), view(direct(text)))
})

test('a large chunk is split into several deltas', () => {
  const line = `{"op":"add","id":"a","type":"text","props":{"text":"${'y'.repeat(90_000)}"}}\n`
  const deltas = createEncoder('s').push(line.repeat(30))
  assert.ok(deltas.length > 1)
  assert.ok(deltas.every((delta) => JSON.stringify(delta).length < 2_000_000))
})

test('a snapshot restating the surface is applied once; replace: false leaves it alone', () => {
  const ops: Entry[] = [{ op: 'add', id: 'note', type: 'text', props: { text: 'a' } }, { op: 'append', id: 'note', prop: 'text', value: 'b' }]
  const snapshot = (entries: Entry[], extra: object = {}): AGUIEvent => ({
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: 's',
    activityType: ACTIVITY_TYPE,
    content: { ops: entries },
    ...extra,
  })
  const receiver = createReceiver()
  const run = receiver.openRun()
  const text = () => {
    const node = receiver.surfaces.get('s')?.getNode('note')
    return node?.type === 'text' ? node.props.text : undefined
  }
  run.handle(snapshot(ops.slice(0, 1)))
  const first = receiver.surfaces.get('s')
  run.handle(snapshot(ops))
  run.handle(snapshot(ops))
  assert.equal(text(), 'ab')
  assert.equal(receiver.surfaces.get('s'), first, 'an extending snapshot keeps the store')
  run.handle(snapshot([], { replace: false }))
  assert.equal(text(), 'ab')
  run.handle(snapshot(ops.slice(0, 1)))
  assert.equal(text(), 'a')
  assert.notEqual(receiver.surfaces.get('s'), first, 'a diverging snapshot replaces the store')
})

test('a snapshot that changes nothing does not let its run end the screen', () => {
  const receiver = createReceiver()
  for (const event of encode(['{"op":"add","id":"a","type":"text"}\n'])) receiver.openRun().handle(event)
  const other = receiver.openRun()
  other.handle({ type: EventType.ACTIVITY_SNAPSHOT, messageId: 'surface-1', activityType: ACTIVITY_TYPE, content: { ops: [] }, replace: false })
  other.handle({ type: EventType.RUN_FINISHED, threadId: 't', runId: 'r' })
  assert.equal(receiver.surfaces.get('surface-1')!.getSnapshot().status, 'streaming')
  assert.deepEqual([...other.surfaceIds], [])
})

test('events that are not ours are ignored, and a delta with no snapshot is warned about', () => {
  const receiver = createReceiver()
  const run = receiver.openRun()
  run.handle({ type: EventType.ACTIVITY_SNAPSHOT, messageId: 'o', activityType: 'web_search', content: { ops: [] } })
  run.handle({ type: EventType.CUSTOM, name: 'com.example.other', value: 1 })
  assert.equal(receiver.surfaces.size, 0)
  run.handle({ type: EventType.ACTIVITY_DELTA, messageId: 'nope', activityType: ACTIVITY_TYPE, patch: [] })
  assert.equal(receiver.warnings.length, 1)
})

for (const [label, terminal, status] of [
  ['success', { type: EventType.RUN_FINISHED, threadId: 't', runId: 'r', outcome: { type: 'success' } }, 'done'],
  ['an interrupt', { type: EventType.RUN_FINISHED, threadId: 't', runId: 'r', outcome: { type: 'interrupt', interrupts: [] } }, 'done'],
  ['cancelled', { type: EventType.RUN_FINISHED, threadId: 't', runId: 'r', outcome: { type: 'cancelled' } }, 'cancelled'],
  ['an error', { type: EventType.RUN_ERROR, message: 'boom' }, 'failed'],
] as const) {
  test(`a run ending in ${label} leaves the surface ${status}`, () => {
    const receiver = createReceiver()
    const run = receiver.openRun()
    for (const event of encode(['{"op":"add","id":"a","type":"text"}\n'])) run.handle(event)
    run.handle(terminal as AGUIEvent)
    assert.equal(receiver.surfaces.get('surface-1')?.getSnapshot().status, status)
  })
}

const finished: AGUIEvent = { type: EventType.RUN_FINISHED, threadId: 't', runId: 'r' }
const delta = (...ops: Entry[]): AGUIEvent => ({
  type: EventType.ACTIVITY_DELTA,
  messageId: 's',
  activityType: ACTIVITY_TYPE,
  patch: ops.map((value) => ({ op: 'add', path: '/ops/-', value })),
})
const text = (id: string) => ({ op: 'add', id, type: 'text' })

/** A receiver holding one finished screen, "s", with one node. */
function finishedScreen() {
  const receiver = createReceiver()
  const run = receiver.openRun()
  run.handle({ type: EventType.ACTIVITY_SNAPSHOT, messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [text('a')] } })
  run.handle(finished)
  const ui = receiver.surfaces.get('s')!
  const ids = () => ui.getSnapshot().root.children.map((node) => node.id)
  return { receiver, ui, ids, status: () => ui.getSnapshot().status }
}

test('a later run continues a finished screen, keeping its store', () => {
  const { receiver, ui, ids, status } = finishedScreen()
  const reply = receiver.openRun()
  reply.handle(delta(text('b')))
  assert.deepEqual([status(), ids()], ['streaming', ['a', 'b']])
  reply.handle(finished)
  assert.deepEqual([status(), ui.getSnapshot().diagnostics, receiver.surfaces.get('s') === ui], ['done', [], true])
  assert.deepEqual([...reply.surfaceIds], ['s'])
})

test('a transport that stops with no terminal event closes the run itself', () => {
  const { receiver, status } = finishedScreen()
  const reply = receiver.openRun()
  reply.handle(delta(text('b')))
  reply.close('truncated')
  assert.equal(status(), 'truncated')
  // Closing again, or after a terminal event, changes nothing.
  reply.close('failed')
  assert.equal(status(), 'truncated')
})

test('a run that writes nothing to a screen leaves its status alone', () => {
  const { receiver, ui, status } = finishedScreen()
  const snapshot = ui.getSnapshot()
  const other = receiver.openRun()
  other.handle({ type: EventType.ACTIVITY_SNAPSHOT, messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [] }, replace: false })
  other.handle({ type: EventType.RUN_ERROR, message: 'boom' })
  // Restating what a finished screen already holds is not writing to it either.
  const restated = receiver.openRun()
  restated.handle({ type: EventType.ACTIVITY_SNAPSHOT, messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [text('a')] } })
  restated.close('failed')
  assert.equal(ui.getSnapshot(), snapshot)
  assert.equal(status(), 'done')
})

for (const [first, second, status] of [
  ['done', 'done', 'done'],
  ['failed', 'done', 'failed'],
  ['done', 'cancelled', 'cancelled'],
  ['truncated', 'failed', 'truncated'],
] as const) {
  test(`overlapping runs ending ${first} then ${second}: the screen ends ${status}, once both have`, () => {
    const receiver = createReceiver()
    const one = receiver.openRun()
    const two = receiver.openRun()
    one.handle({ type: EventType.ACTIVITY_SNAPSHOT, messageId: 's', activityType: ACTIVITY_TYPE, content: { ops: [text('a')] } })
    two.handle(delta(text('b')))
    const ui = receiver.surfaces.get('s')!
    one.close(first)
    assert.equal(ui.getSnapshot().status, 'streaming')
    two.close(second)
    assert.equal(ui.getSnapshot().status, status)
  })
}
