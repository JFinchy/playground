import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStreamUi, LIMITS } from '../src/index'
import { add, nodeOf, walk, wire } from './helpers'

function codes(input: string): string[] {
  const ui = createStreamUi()
  ui.push(input)
  ui.end()
  return ui.getSnapshot().diagnostics.map((d) => d.code)
}

const good = wire(add('ok', 'text', { text: 'still here' }))

const lines: [string, string, string][] = [
  ['truncated JSON', '{"op":"add","id":"x"', 'invalid-json'],
  ['a code fence', '```jsonl', 'invalid-json'],
  ['prose', 'Here is your dashboard:', 'invalid-json'],
  ['markup', '<script>alert(1)</script>', 'invalid-json'],
  ['two objects on a line', '{"op":"remove","id":"a"}{"op":"remove","id":"b"}', 'invalid-json'],
  ['a number', '42', 'not-an-object'],
  ['null', 'null', 'not-an-object'],
  ['an array', '[1,2]', 'not-an-object'],
  ['no op', '{}', 'unknown-op'],
  ['an unknown op', '{"op":"eval","code":"alert(1)"}', 'unknown-op'],
  ['add without id', '{"op":"add","type":"text"}', 'invalid-id'],
  ['add with a bad id', '{"op":"add","id":"a b","type":"text"}', 'invalid-id'],
  ['add as root', '{"op":"add","id":"root","type":"text"}', 'invalid-id'],
  ['removing root', '{"op":"remove","id":"root"}', 'invalid-id'],
  ['add without type', '{"op":"add","id":"x"}', 'unknown-type'],
  ['set on a missing id', '{"op":"set","id":"ghost","props":{}}', 'unknown-id'],
  ['append on a missing id', '{"op":"append","id":"ghost","prop":"text","value":"x"}', 'unknown-id'],
  ['remove of a missing id', '{"op":"remove","id":"ghost"}', 'unknown-id'],
]

for (const [name, line, code] of lines) {
  test(`skips ${name} and carries on`, () => {
    const ui = createStreamUi()
    ui.push(line + '\n' + good)
    assert.equal(nodeOf(ui, 'ok', 'text').props.text, 'still here')
    assert.equal(ui.getSnapshot().diagnostics[0]?.code, code)
    assert.equal(ui.getSnapshot().diagnostics[0]?.line, 1)
  })
}

test('blank lines, CRLF and a byte order mark are not errors', () => {
  assert.deepEqual(codes('\uFEFF' + good.replace('\n', '\r\n') + '\n  \t\r\n'), [])
})

test('an unknown type becomes a container that remembers its name', () => {
  const ui = createStreamUi()
  ui.push(wire(add('h', 'hologram', { depth: 3 }), add('t', 'text', { text: 'inside' }, 'h')))
  const node = nodeOf(ui, 'h', 'unknown')
  assert.deepEqual(node.props, { sourceType: 'hologram' })
  assert.equal(node.children[0]?.id, 't')
  assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => d.code), ['unknown-type'])
})

test('a very long unknown type is shortened, and re-adding it is not a clash', () => {
  const ui = createStreamUi()
  const type = 'x'.repeat(10_000)
  ui.push(wire(add('a', type), add('a', type)))
  assert.equal(nodeOf(ui, 'a', 'unknown').props.sourceType.length, 64)
  assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => d.code), ['unknown-type'])
  assert.ok(ui.getSnapshot().diagnostics[0]!.message.length < 200)
})

test('object prototype names are ordinary ids, types and props', () => {
  const ui = createStreamUi()
  ui.push(
    '{"op":"add","id":"__proto__","type":"constructor","props":{}}\n' +
      '{"op":"add","id":"toString","type":"text","props":{"__proto__":{"text":"x"},"constructor":1}}\n' +
      '{"op":"append","id":"toString","prop":"valueOf","value":"x"}\n',
  )
  assert.equal(nodeOf(ui, '__proto__', 'unknown').props.sourceType, 'constructor')
  assert.equal(nodeOf(ui, 'toString', 'text').props.text, '')
  assert.equal(({} as Record<string, unknown>).text, undefined)
})

test('a missing or non-container parent puts the node under root', () => {
  const ui = createStreamUi()
  ui.push(wire(add('t', 'text'), add('a', 'text', {}, 't'), add('b', 'text', {}, 'nowhere')))
  assert.deepEqual(ui.getSnapshot().root.children.map((n) => n.id), ['t', 'a', 'b'])
  assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => d.code), ['unknown-parent', 'unknown-parent'])
})

test('re-adding an id with another type is refused', () => {
  const ui = createStreamUi()
  ui.push(wire(add('a', 'text', { text: 'first' }), add('a', 'button')))
  assert.equal(nodeOf(ui, 'a', 'text').props.text, 'first')
  assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => d.code), ['duplicate-id'])
})

test('an invalid value leaves the prop as it was', () => {
  const ui = createStreamUi()
  ui.push(
    wire(
      add('t', 'text', { text: 'kept', variant: 'huge' }),
      add('s', 'slider', { min: '0', step: -1 }),
      add('p', 'product', { price: -5, rating: 9, currency: 'dollars' }),
      { op: 'set', id: 't', props: { text: 7, colour: 'red' } },
    ),
  )
  assert.deepEqual(nodeOf(ui, 't', 'text').props, { text: 'kept', variant: 'body', tone: 'default' })
  assert.equal(nodeOf(ui, 's', 'slider').props.step, 1)
  assert.equal(nodeOf(ui, 'p', 'product').props.price, null)
  assert.equal(nodeOf(ui, 'p', 'product').props.currency, 'USD')
  assert.deepEqual(
    ui.getSnapshot().diagnostics.map((d) => d.code),
    ['invalid-prop', 'invalid-prop', 'invalid-prop', 'invalid-prop', 'invalid-prop', 'invalid-prop', 'invalid-prop', 'unknown-prop'],
  )
})

test('a number too large for a double is rejected', () => {
  const ui = createStreamUi()
  ui.push('{"op":"add","id":"s","type":"slider","props":{"max":1e999}}\n')
  assert.equal(nodeOf(ui, 's', 'slider').props.max, 100)
})

test('bad array entries are dropped or blanked, not fatal', () => {
  const ui = createStreamUi()
  ui.push(
    wire(
      add('l', 'list', { items: ['a', 2, null, 'b'] }),
      add('tb', 'table', { rows: [['x', { nested: 1 }], 'nope', [true, null, 3]] }),
      add('c', 'select', { options: ['a', 'a', '', { label: 'no value' }, { value: 'b' }, 5] }),
    ),
  )
  assert.deepEqual(nodeOf(ui, 'l', 'list').props.items, ['a', 'b'])
  assert.deepEqual(nodeOf(ui, 'tb', 'table').props.rows, [['x', null], [true, null, 3]])
  assert.deepEqual(nodeOf(ui, 'c', 'select').props.options, [{ value: 'a', label: 'a' }, { value: 'b', label: 'b' }])
})

test('append refuses props that cannot grow', () => {
  const ui = createStreamUi()
  ui.push(
    wire(
      add('i', 'image', { src: 'https://example.com/a' }),
      { op: 'append', id: 'i', prop: 'src', value: '.png' },
      { op: 'append', id: 'i', prop: 'alt', value: 5 },
      { op: 'append', id: 'i', prop: 'aspect', value: 'x' },
    ),
  )
  assert.equal(nodeOf(ui, 'i', 'image').props.src, 'https://example.com/a')
  assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => d.code), ['invalid-prop', 'invalid-prop', 'invalid-prop'])
})

test('image URLs are limited to http(s), root-relative and raster data URLs', () => {
  const allowed = ['https://example.com/a.png', 'http://localhost:3001/a.png', '/images/a.png', 'data:image/png;base64,iVBORw0KGgo=']
  const refused = [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>1</script>',
    'data:image/svg+xml;base64,PHN2Zz4=',
    '//evil.example/a.png',
    '/\\evil.example',
    '/\t/evil.example',
    ' https://example.com',
    'a.png',
  ]
  const ui = createStreamUi()
  for (const [i, src] of [...allowed, ...refused].entries()) ui.push(wire(add(`i${i}`, 'image', { src })))
  const srcs = ui.getSnapshot().root.children.map((n) => (n.type === 'image' ? n.props.src : null))
  assert.deepEqual(srcs, [...allowed, ...refused.map(() => '')])
})

test('nesting past the depth limit falls back to root', () => {
  const ui = createStreamUi()
  for (let i = 0; i < 100; i++) ui.push(wire(add(`n${i}`, 'layout', {}, i ? `n${i - 1}` : undefined)))
  let deepest = 0
  walk(ui.getSnapshot().root, (_, depth) => (deepest = Math.max(deepest, depth)))
  assert.equal(deepest, LIMITS.depth)
  assert.equal(ui.getNode('n99') !== undefined, true)
})

test('node, item, string and diagnostic counts are capped', () => {
  const ui = createStreamUi()
  ui.push(Array.from({ length: LIMITS.nodes + 5 }, (_, i) => wire(add(`n${i}`, 'text'))).join(''))
  assert.equal(ui.getSnapshot().root.children.length, LIMITS.nodes)
  assert.equal(ui.getSnapshot().diagnostics.length, 5)
  ui.push('nonsense\n'.repeat(LIMITS.diagnostics + 50))
  assert.equal(ui.getSnapshot().diagnostics.length, LIMITS.diagnostics)

  const other = createStreamUi()
  other.push(wire(add('l', 'list', { items: Array(LIMITS.items + 3).fill('x') }), add('t', 'text', { text: '😀'.repeat(LIMITS.string + 3) })))
  assert.equal(nodeOf(other, 'l', 'list').props.items.length, LIMITS.items)
  assert.equal([...nodeOf(other, 't', 'text').props.text].length, LIMITS.string)
})

test('an over-long line is discarded, however it is chunked', () => {
  const huge = wire(add('big', 'text', { text: 'x'.repeat(LIMITS.line + 1) }))
  for (const size of [huge.length + good.length, 1 << 20, 4096]) {
    const ui = createStreamUi()
    const input = huge + good
    for (let i = 0; i < input.length; i += size) ui.push(input.slice(i, i + size))
    assert.equal(ui.getNode('big'), undefined)
    assert.equal(nodeOf(ui, 'ok', 'text').props.text, 'still here')
    assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => [d.line, d.code]), [[1, 'limit']])
  }
})

test('input after end is ignored', () => {
  const ui = createStreamUi()
  ui.end()
  ui.push(good)
  assert.equal(ui.getNode('ok'), undefined)
  assert.equal(ui.getSnapshot().diagnostics[0]?.code, 'closed')
})

test('nothing throws on hostile input', () => {
  const ui = createStreamUi()
  const inputs: unknown[] = [undefined, null, 5, {}, '\n\n', '\u0000\n', '{"op":"add","id":"a","type":"text","props":null}\n', '{"op":"set","id":"a","props":[1]}\n', `${'['.repeat(100_000)}\n`, `{"op":"add","id":"d","type":"table","props":{"rows":${'['.repeat(5000)}${']'.repeat(5000)}}}\n`]
  for (const input of inputs) assert.doesNotThrow(() => ui.push(input as string))
  assert.doesNotThrow(() => ui.end())
})

test('a subscriber that throws does not break the stream or its neighbours', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const ui = createStreamUi()
  let heard = 0
  ui.subscribe(() => {
    throw new Error('renderer bug')
  })
  ui.subscribe(() => heard++)
  assert.doesNotThrow(() => ui.push(good))
  assert.equal(heard, 1)
  assert.equal(logged.mock.callCount(), 1)
})

test('an object where a name belongs does not throw while being reported', () => {
  const ui = createStreamUi()
  ui.push(wire(add('t', 'text')))
  const hostile = '{"toString":1,"valueOf":2}'
  const lines = [`{"op":${hostile}}`, `{"op":"set","id":${hostile}}`, `{"op":"remove","id":${hostile}}`, `{"op":"append","id":"t","prop":${hostile}}`]
  assert.doesNotThrow(() => ui.push(lines.join('\n') + '\n'))
  assert.deepEqual(ui.getSnapshot().diagnostics.map((d) => d.code), ['unknown-op', 'unknown-id', 'unknown-id', 'unknown-prop'])
})

test('a table is at most 50 columns wide, so empty rows cannot be padded into millions of cells', () => {
  const ui = createStreamUi()
  const many = Array.from({ length: 60 }, (_, i) => `c${i}`)
  ui.push(wire(add('t', 'table', { columns: many, rows: [many, []] })))
  ui.push(wire({ op: 'append', id: 't', prop: 'columns', value: many }, { op: 'append', id: 't', prop: 'rows', value: [many] }))
  const { columns, rows } = nodeOf(ui, 't', 'table').props
  assert.deepEqual(columns, many.slice(0, 50))
  assert.deepEqual(rows.map((row) => row.length), [50, 0, 50])
  assert.ok(ui.getSnapshot().diagnostics.some((d) => d.code === 'limit'))
})
