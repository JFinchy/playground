import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { createStreamUi, type Recording, type StreamUi, type UiNode, type Update } from '../src/index'
import { outputs } from '../scripts/record'
import { walk } from './helpers'

const dir = new URL('../fixtures/', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, dir), 'utf8')
const recordings = (existsSync(dir) ? readdirSync(dir) : [])
  .filter((file) => file.endsWith('.json') && file !== 'schema.json' && file !== 'scenarios.json')
  .sort()
  .map((file) => JSON.parse(read(file)) as Recording)

const textOf = (recording: Recording) => recording.chunks.map((chunk) => chunk.data).join('')
/** Small enough to parse again from scratch at every position. */
const small = (recording: Recording) => textOf(recording).length < 20_000

function parse(...chunks: string[]): StreamUi {
  const ui = createStreamUi()
  for (const chunk of chunks) ui.push(chunk)
  ui.end()
  return ui
}

const nodes = (ui: StreamUi) => {
  const all: UiNode[] = []
  walk(ui.getSnapshot().root, (node) => all.push(node))
  return all
}

/** What any renderer relies on. */
function assertRenderable(ui: StreamUi): void {
  const ids = new Set<string>()
  walk(ui.getSnapshot().root, (node) => {
    assert.ok(!ids.has(node.id), `${node.id} appears twice`)
    ids.add(node.id)
    assert.equal(ui.getNode(node.id), node)
    if (node.type === 'slider') assert.ok(Number.isFinite(node.value))
    if (node.type === 'select') assert.ok(node.value === '' || node.props.options.some((o) => o.value === node.value))
    if (node.type === 'table') assert.ok(node.props.rows.every(Array.isArray))
  })
}

test('there are recordings, one of them large', () => {
  assert.deepEqual(recordings.map((r) => r.name), ['messy', 'product-advisor', 'sales-dashboard', 'stress-catalog'])
  const stress = parse(textOf(recordings[3]!))
  assert.ok(nodes(stress).length > 1000, `only ${nodes(stress).length} nodes`)
  const rows = nodes(stress).reduce((sum, node) => sum + (node.type === 'table' ? node.props.rows.length : 0), 0)
  assert.ok(rows > 300, `only ${rows} table rows`)
})

test('the committed files are what scripts/record.ts produces', () => {
  for (const [path, content] of outputs()) assert.ok(read(path) === content, `${path} is stale: pnpm record`)
})

for (const recording of recordings) {
  const { name, chunks } = recording
  const text = textOf(recording)

  test(`${name}: timing is whole milliseconds that never go backwards`, () => {
    let last = 0
    for (const { at, data } of chunks) {
      assert.ok(Number.isInteger(at) && at >= last && data.length > 0)
      assert.ok(data.isWellFormed(), 'a chunk splits a code point')
      last = at
    }
  })

  test(`${name}: ${name === 'messy' ? 'degrades' : 'parses cleanly'}`, () => {
    const { diagnostics } = parse(text).getSnapshot()
    if (name === 'messy') assert.ok(new Set(diagnostics.map((d) => d.code)).size >= 8)
    else assert.deepEqual(diagnostics, [])
  })

  if (name !== 'stress-catalog') {
    test(`${name}: final tree matches fixtures/expected`, () => {
      const { status, screenId, root, diagnostics } = parse(text).getSnapshot()
      assert.equal(screenId, name)
      const actual = { status, screenId, diagnostics: diagnostics.map((d) => [d.line, d.code]), root }
      assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(read(`expected/${name}.json`)))
    })
  }

  // Fed one code unit at a time, the parser has seen every prefix of the stream.
  test(`${name}: every prefix is renderable, fed one code unit at a time`, () => {
    const ui = createStreamUi()
    let revision = 0
    for (let i = 0; i < text.length; i++) {
      const update = ui.push(text[i]!)
      if (update.revision === revision) continue
      revision = update.revision
      assert.equal(text[i], '\n', 'the tree changed in the middle of a line')
      assertRenderable(ui)
    }
    ui.end()
    assert.deepEqual(ui.getSnapshot().root, parse(text).getSnapshot().root)
    assert.deepEqual(ui.getSnapshot().diagnostics, parse(text).getSnapshot().diagnostics)
  })

  if (small(recording)) {
    test(`${name}: every prefix parses from scratch`, () => {
      for (let end = 0; end <= text.length; end++) assertRenderable(parse(text.slice(0, end)))
    })

    test(`${name}: identity and state survive a break at every position`, () => {
      for (let split = 0; split <= text.length; split++) {
        survives([text.slice(0, split), text.slice(split)])
      }
    })
  }

  test(`${name}: identity and state survive every recorded chunk boundary`, () => {
    survives(chunks.map((chunk) => chunk.data))
  })

  test(`${name}: a renderer that only follows updates stays equal to the snapshot`, () => {
    const ui = createStreamUi()
    const mirror = mirrorOf(ui)
    ui.subscribe((update) => mirror.apply(update))
    for (const [i, { data }] of chunks.entries()) {
      ui.push(data)
      touchControls(ui, new Map())
      // Comparing the whole tree is slow on the large recording.
      if (small(recording) || i % 25 === 0) assert.deepEqual(mirror.tree(), ui.getSnapshot().root)
    }
    ui.end()
    assert.deepEqual(mirror.tree(), ui.getSnapshot().root)
  })
}

/** Use each control not used yet, as a person would, and remember what was chosen. */
function touchControls(ui: StreamUi, chosen: Map<string, number | string>): void {
  walk(ui.getSnapshot().root, (node) => {
    if (chosen.has(node.id)) return
    if (node.type === 'slider') chosen.set(node.id, node.props.max)
    else if (node.type === 'select' && node.props.options.length) chosen.set(node.id, node.props.options.at(-1)!.value)
    else return
    ui.setValue(node.id, chosen.get(node.id)!)
  })
}

/** Push the chunks, using every control as soon as it appears, and check nothing is lost. */
function survives(chunks: string[]): void {
  const ui = createStreamUi()
  const chosen = new Map<string, number | string>()
  let before = new Map<string, UiNode>()

  for (const chunk of chunks) {
    const update = ui.push(chunk)
    for (const id of update.removed) chosen.delete(id)

    // A node is a new object only if it, or something below it, was reported.
    const replaced = new Set<string>()
    const reported = new Set([...update.added, ...update.updated])
    const visit = (node: UiNode): boolean => {
      let changed = reported.has(node.id)
      for (const child of node.children) changed = visit(child) || changed
      if (changed) replaced.add(node.id)
      return changed
    }
    visit(ui.getSnapshot().root)

    for (const [id, old] of before) {
      const now = ui.getNode(id)
      if (!now || update.removed.includes(id)) continue
      assert.equal(now.type, old.type, `${id} changed type`)
      if (!replaced.has(id)) assert.ok(now === old, `${id} was replaced without cause`)
    }

    for (const [id, value] of chosen) {
      const node = ui.getNode(id)!
      if (node.type === 'slider') assert.equal(node.value, Math.max(node.props.min, Math.min(value as number, node.props.max)), id)
      if (node.type === 'select' && node.props.options.some((o) => o.value === value)) assert.equal(node.value, value, id)
    }

    touchControls(ui, chosen)
    before = new Map(nodes(ui).map((node) => [node.id, node]))
  }
}

interface Copy {
  id: string
  type: string
  props: unknown
  value?: unknown
  children: Copy[]
}

/** A retained renderer written from the README's update contract. */
function mirrorOf(ui: StreamUi) {
  const root: Copy = { id: 'root', type: 'root', props: {}, children: [] }
  const copies = new Map<string, Copy>([['root', root]])
  const parents = new Map<Copy, Copy>()
  return {
    tree: () => root,
    apply({ added, updated, removed }: Update) {
      for (const id of removed) {
        const gone = copies.get(id)!
        const siblings = parents.get(gone)!.children
        siblings.splice(siblings.indexOf(gone), 1)
        copies.delete(id)
      }
      for (const id of added) copies.set(id, { id, type: ui.getNode(id)!.type, props: {}, children: [] })
      for (const id of [...added, ...updated]) {
        const node = ui.getNode(id)!
        const copy = copies.get(id)!
        copy.props = node.props
        if ('value' in node) copy.value = node.value
        for (const { id: childId } of node.children) {
          const child = copies.get(childId)!
          if (parents.get(child) === copy) continue
          parents.set(child, copy)
          copy.children.push(child)
        }
      }
    },
  }
}
