import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStreamUi } from '../src/index'
import { add, nodeOf, wire } from './helpers'

test('a line is applied only once its newline arrives', () => {
  const ui = createStreamUi()
  const line = wire(add('t', 'text', { text: 'Hello' }))
  const before = ui.getSnapshot()

  ui.push(line.slice(0, -1))
  assert.equal(ui.getSnapshot(), before)
  assert.equal(ui.getNode('t'), undefined)

  const update = ui.push('\n')
  assert.deepEqual(update.added, ['t'])
  assert.deepEqual(update.updated, ['root'])
  assert.equal(nodeOf(ui, 't', 'text').props.text, 'Hello')
  assert.equal(ui.getSnapshot().root.children[0], ui.getNode('t'))
})

test('a new node has every prop, filled from the schema defaults', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider'), add('p', 'product', { name: 'Desk' })))
  assert.deepEqual(nodeOf(ui, 's', 'slider').props, { label: '', min: 0, max: 100, step: 1, value: 0 })
  const product = nodeOf(ui, 'p', 'product').props
  assert.equal(product.price, null)
  assert.equal(product.currency, 'USD')
  assert.equal(product.buttonLabel, 'Add to cart')
})

test('prop types come from the schema', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider'), add('c', 'select')))
  // Each line stops compiling if the schema's types widen to `unknown`.
  const max: number = nodeOf(ui, 's', 'slider').props.max
  const options: readonly { value: string }[] = nodeOf(ui, 'c', 'select').props.options
  assert.deepEqual([max, options], [100, []])
})

test('set merges props, null restores the default, append grows strings and arrays', () => {
  const ui = createStreamUi()
  ui.push(
    wire(
      add('t', 'text', { text: 'Hel', variant: 'heading' }),
      add('tb', 'table', { columns: ['Name', 'Qty'] }),
      { op: 'append', id: 't', prop: 'text', value: 'lo' },
      { op: 'append', id: 'tb', prop: 'rows', value: [['Desk', 2]] },
      { op: 'append', id: 'tb', prop: 'rows', value: [['Lamp', 5]] },
      { op: 'set', id: 't', props: { variant: null, tone: 'muted' } },
    ),
  )
  assert.deepEqual(nodeOf(ui, 't', 'text').props, { text: 'Hello', variant: 'body', tone: 'muted' })
  assert.deepEqual(nodeOf(ui, 'tb', 'table').props.rows, [['Desk', 2], ['Lamp', 5]])
})

test('unchanged nodes keep their object; a change replaces the node and its ancestors', () => {
  const ui = createStreamUi()
  ui.push(wire(add('box', 'layout'), add('a', 'text', { text: 'a' }, 'box'), add('b', 'text', { text: 'b' }, 'box'), add('other', 'text')))
  const before = { root: ui.getSnapshot().root, box: ui.getNode('box'), a: ui.getNode('a'), b: ui.getNode('b'), other: ui.getNode('other') }

  const update = ui.push(wire({ op: 'set', id: 'a', props: { text: 'A' } }))

  assert.deepEqual(update.updated, ['a'])
  assert.notEqual(ui.getSnapshot().root, before.root)
  assert.notEqual(ui.getNode('box'), before.box)
  assert.notEqual(ui.getNode('a'), before.a)
  assert.equal(ui.getNode('b'), before.b)
  assert.equal(ui.getNode('other'), before.other)
})

test('setting a prop to the value it already has changes nothing', () => {
  const ui = createStreamUi()
  ui.push(wire(add('t', 'text', { text: 'same' })))
  const snapshot = ui.getSnapshot()
  const update = ui.push(wire({ op: 'set', id: 't', props: { text: 'same' } }))
  assert.deepEqual([update.added, update.updated, update.removed], [[], [], []])
  assert.equal(ui.getSnapshot(), snapshot)
})

test('adding an existing id with the same type merges props and keeps position and state', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider', { label: 'Budget' }), add('t', 'text')))
  ui.setValue('s', 30)
  ui.push(wire(add('s', 'slider', { max: 500 })))
  assert.deepEqual(ui.getSnapshot().root.children.map((n) => n.id), ['s', 't'])
  const slider = nodeOf(ui, 's', 'slider')
  assert.equal(slider.props.label, 'Budget')
  assert.equal(slider.props.max, 500)
  assert.equal(slider.value, 30)
})

test('remove drops the subtree; a re-added id starts fresh', () => {
  const ui = createStreamUi()
  ui.push(wire(add('box', 'layout'), add('s', 'slider', { value: 5 }, 'box')))
  ui.setValue('s', 80)

  const update = ui.push(wire({ op: 'remove', id: 'box' }))
  assert.deepEqual(update.removed, ['box', 's'])
  assert.deepEqual(update.updated, ['root'])
  assert.equal(ui.getNode('s'), undefined)

  ui.push(wire(add('s', 'slider', { value: 5 })))
  assert.equal(nodeOf(ui, 's', 'slider').value, 5)
})

test('a node added and removed within one chunk is reported in neither list', () => {
  const ui = createStreamUi()
  const update = ui.push(wire(add('t', 'text'), { op: 'remove', id: 't' }))
  assert.deepEqual([update.added, update.removed], [[], []])
})

test('an id removed and added again within one chunk is reported as both', () => {
  const ui = createStreamUi()
  ui.push(wire(add('t', 'text', { text: 'old' })))
  const update = ui.push(wire({ op: 'remove', id: 't' }, add('t', 'button')))
  assert.deepEqual([update.removed, update.added], [['t'], ['t']])
  assert.equal(ui.getNode('t')?.type, 'button')
})

test('the slider follows the stream until the user moves it, then the user wins', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider', { value: 10 })))
  ui.push(wire({ op: 'set', id: 's', props: { value: 20 } }))
  assert.equal(nodeOf(ui, 's', 'slider').value, 20)

  const update = ui.setValue('s', 70)
  assert.deepEqual(update.updated, ['s'])
  ui.push(wire({ op: 'set', id: 's', props: { value: 1, label: 'Price' } }))
  assert.equal(nodeOf(ui, 's', 'slider').value, 70)
})

test('a slider value is clamped to the current range and comes back when the range widens', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider', { max: 100 })))
  ui.setValue('s', 900)
  assert.equal(nodeOf(ui, 's', 'slider').value, 100)
  ui.setValue('s', 90)
  ui.push(wire({ op: 'set', id: 's', props: { max: 50 } }))
  assert.equal(nodeOf(ui, 's', 'slider').value, 50)
  ui.push(wire({ op: 'set', id: 's', props: { max: 200 } }))
  assert.equal(nodeOf(ui, 's', 'slider').value, 90)
})

test('a range with max below min collapses to min', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider', { min: 10, max: 5, value: 7 })))
  assert.equal(nodeOf(ui, 's', 'slider').value, 10)
  ui.setValue('s', 2)
  assert.equal(nodeOf(ui, 's', 'slider').value, 10)
})

test('a selection survives options arriving, leaving and returning', () => {
  const ui = createStreamUi()
  ui.push(wire(add('c', 'select', { options: ['red', { value: 'blue', label: 'Navy' }] })))
  assert.equal(nodeOf(ui, 'c', 'select').value, '')
  ui.setValue('c', 'blue')
  ui.push(wire({ op: 'append', id: 'c', prop: 'options', value: ['green'] }))
  assert.equal(nodeOf(ui, 'c', 'select').value, 'blue')

  ui.push(wire({ op: 'set', id: 'c', props: { options: ['red'] } }))
  assert.equal(nodeOf(ui, 'c', 'select').value, '')
  ui.push(wire({ op: 'set', id: 'c', props: { options: ['red', 'blue'] } }))
  assert.equal(nodeOf(ui, 'c', 'select').value, 'blue')
})

test('while the chosen option is not offered, a select shows the stream’s value if that one is', () => {
  const ui = createStreamUi()
  ui.push(wire(add('c', 'select', { options: ['a', 'b'], value: 'b' })))
  ui.setValue('c', 'a')
  ui.push(wire({ op: 'set', id: 'c', props: { options: ['b'] } }))
  assert.equal(nodeOf(ui, 'c', 'select').value, 'b')
  ui.setValue('c', '')
  ui.push(wire({ op: 'set', id: 'c', props: { options: ['a', 'b'] } }))
  assert.equal(nodeOf(ui, 'c', 'select').value, '')
})

test('setValue ignores values the control cannot hold and nodes without state', () => {
  const ui = createStreamUi()
  ui.push(wire(add('s', 'slider', { value: 4 }), add('c', 'select', { options: ['a'] }), add('t', 'text')))
  const snapshot = ui.getSnapshot()
  ui.setValue('s', Number.NaN)
  ui.setValue('s', 'ten')
  ui.setValue('c', 'zzz')
  ui.setValue('t', 'x')
  ui.setValue('missing', 1)
  assert.equal(ui.getSnapshot(), snapshot)
})

test('subscribers hear about visible changes only, and can unsubscribe', () => {
  const ui = createStreamUi()
  const revisions: number[] = []
  const stop = ui.subscribe((update) => revisions.push(update.revision))
  ui.push('{"op":"add",')
  ui.push('"id":"t","type":"text"}\n')
  ui.end()
  ui.end()
  stop()
  ui.setValue('t', 1)
  assert.deepEqual(revisions, [1, 2])
})

test('every subscriber hears updates in order, even if one calls setValue while being told', () => {
  const ui = createStreamUi()
  const heard: number[] = []
  ui.subscribe((update) => {
    if (update.added.includes('s')) ui.setValue('s', 9)
  })
  ui.subscribe((update) => heard.push(update.revision))
  ui.push(wire(add('s', 'slider')))
  assert.deepEqual(heard, [1, 2])
  assert.equal(nodeOf(ui, 's', 'slider').value, 9)
})

test('end applies a final line that has no newline and marks the stream done', () => {
  const ui = createStreamUi()
  ui.push(JSON.stringify(add('t', 'text', { text: 'last' })))
  assert.equal(ui.getSnapshot().status, 'streaming')
  ui.end()
  assert.equal(ui.getSnapshot().status, 'done')
  assert.equal(nodeOf(ui, 't', 'text').props.text, 'last')
})
