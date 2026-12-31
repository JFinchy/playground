/**
 * Writes `fixtures/`. The stream content is written by hand below (the large catalogue by
 * loops); a seeded generator splits it into chunks and times them. No model is involved.
 *
 *   pnpm record
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { COMPONENTS, FORMAT_VERSION, LIMITS, createStreamUi, type EndStatus, type Interaction, type Prop, type Recording, type Snapshot } from '../src/index'

type Op = Record<string, unknown>

const add = (id: string, type: string, props: object = {}, parent?: string): Op => ({
  op: 'add',
  id,
  type,
  ...(parent && { parent }),
  props,
})
const screen = (id: string, v = FORMAT_VERSION): Op => ({ op: 'screen', v, id })
const set = (id: string, props: object): Op => ({ op: 'set', id, props })
const append = (id: string, prop: string, value: unknown): Op => ({ op: 'append', id, prop, value })
const remove = (id: string): Op => ({ op: 'remove', id })

const lines = (ops: (Op | string)[]) => ops.map((op) => (typeof op === 'string' ? op : JSON.stringify(op)) + '\n').join('')

/** A small seeded generator (mulberry32), so every run writes the same bytes. */
function random(seed: number) {
  return (min: number, max: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return min + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max - min + 1))
  }
}

interface Pace {
  seed: number
  /** Code points per chunk. */
  size: [number, number]
  /** Milliseconds between chunks. */
  delay: [number, number]
}

function record(name: string, description: string, text: string, pace: Pace): Recording {
  const next = random(pace.seed)
  const points = Array.from(text)
  const chunks: { at: number; data: string }[] = []
  let at = 0
  for (let i = 0; i < points.length; ) {
    const size = next(...pace.size)
    at += next(...pace.delay)
    chunks.push({ at, data: points.slice(i, i + size).join('') })
    i += size
  }
  return { name, description, chunks }
}

// 1x1 PNGs, so a replay never touches the network.
const swatch = {
  oak: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4sZ3hPwAGyAK3ysLYSgAAAABJRU5ErkJggg==',
  slate: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNQUrP5DwAChgGQjWMP0wAAAABJRU5ErkJggg==',
  sky: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNIO3HmPwAGPQLqtmMQ5wAAAABJRU5ErkJggg==',
}

const productAdvisor = lines([
  screen('product-advisor'),
  add('title', 'text', { text: 'Build your desk setup', variant: 'heading' }),
  add('intro', 'text', { text: '' }),
  append('intro', 'text', 'Tell me what you can spend '),
  append('intro', 'text', 'and where you work. '),
  append('intro', 'text', 'I will keep the picks under your budget ✨'),
  add('controls', 'layout', { direction: 'row', variant: 'panel', title: 'Your constraints' }),
  add('budget', 'slider', { label: 'Budget (USD)', min: 200, max: 2000, step: 50, value: 800 }, 'controls'),
  add('room', 'select', { label: 'Room', placeholder: 'Where is the desk?' }, 'controls'),
  append('room', 'options', ['Home office']),
  append('room', 'options', [{ value: 'bedroom', label: 'Bedroom corner' }, 'Kitchen table']),
  add('thinking', 'text', { text: 'Looking through the catalogue…', variant: 'caption', tone: 'muted' }),
  add('picks', 'layout', { direction: 'grid', columns: 3, gap: 'lg' }),
  add('desk', 'product', { name: 'Fold-flat oak desk', image: swatch.oak }, 'picks'),
  add('chair', 'product', { name: 'Mesh task chair', image: swatch.slate }, 'picks'),
  add('lamp', 'product', { name: 'Clamp lamp', image: swatch.sky }, 'picks'),
  set('desk', { price: 329, rating: 4.6, badge: 'Best fit', description: 'Folds to 12 cm when you need the floor back.' }),
  set('chair', { price: 249.5, rating: 4.2, description: 'Breathable back, height and tilt adjust.' }),
  set('lamp', { price: 45, rating: 4.8, description: 'Warm to cool, no desk space used.', action: 'add-to-cart' }),
  remove('thinking'),
  // The stream revises its suggestion after the user may already have moved the slider.
  set('budget', { value: 650, max: 3000 }),
  add('summary', 'layout', { variant: 'panel' }),
  add('total', 'metric', { label: 'Set total', value: 623.5, unit: 'USD', delta: '26.50 under budget', trend: 'down' }, 'summary'),
  add('why', 'list', { ordered: true }, 'summary'),
  append('why', 'items', ['The desk folds, so a small room still works.']),
  append('why', 'items', ['The chair is the piece you use longest.', 'The lamp clamps instead of standing.']),
  add('photo', 'image', { src: swatch.oak, alt: 'Oak swatch', aspect: 'wide' }, 'summary'),
  add('buy', 'button', { label: 'Add all three', action: 'add-bundle' }, 'summary'),
  add('later', 'button', { label: 'Save for later', action: 'save', variant: 'secondary' }, 'summary'),
])

const salesDashboard = lines([
  screen('sales-dashboard'),
  add('title', 'text', { text: 'Sales, last 30 days', variant: 'heading' }),
  add('period', 'select', { label: 'Period', options: ['7 days', '30 days', '90 days'], value: '30 days' }),
  add('kpis', 'layout', { direction: 'grid', columns: 4 }),
  add('revenue', 'metric', { label: 'Revenue' }, 'kpis'),
  add('orders', 'metric', { label: 'Orders' }, 'kpis'),
  add('aov', 'metric', { label: 'Average order' }, 'kpis'),
  add('returns', 'metric', { label: 'Return rate' }, 'kpis'),
  set('revenue', { value: 48210, unit: 'USD', delta: '+12.4%', trend: 'up' }),
  set('orders', { value: 612, delta: '+5.1%', trend: 'up' }),
  set('aov', { value: 78.77, unit: 'USD', delta: '+6.9%', trend: 'up' }),
  set('returns', { value: '3.2%', delta: '−0.4 pt', trend: 'down' }),
  add('top-title', 'text', { text: 'Top products', variant: 'subheading' }),
  add('top', 'table', { columns: ['Product', 'Units', 'Revenue', 'In stock'], caption: 'Ranked by revenue' }),
  ...[
    ['Fold-flat oak desk', 41, 13489, true],
    ['Mesh task chair', 38, 9481, true],
    ['4K monitor, 27"', 22, 7898, false],
    ['Mechanical keyboard', 67, 6633, true],
    ['Noise-cancelling headset', 29, 4350, true],
    ['Clamp lamp', 84, 3780, true],
    ['Laptop stand <aluminium>', 51, 1785, null],
    ['Cable tray', 63, 1134, true],
  ].map((row) => append('top', 'rows', [row])),
  add('notes-title', 'text', { text: 'What changed', variant: 'subheading' }),
  add('notes', 'list'),
  append('notes', 'items', ['Desk bundles drove most of the growth.']),
  append('notes', 'items', ['The monitor sold out on day 24.']),
  add('warning', 'text', { text: 'Restock the 27" monitor before the weekend.', tone: 'negative' }),
  add('restock', 'slider', { label: 'Units to reorder', min: 0, max: 100, step: 5, value: 25 }),
  add('order', 'button', { label: 'Draft purchase order', action: 'draft-po' }),
])

// Everything a confused model might send. The stream also stops in the middle of a line.
const messy =
  lines([
    screen('messy'),
    'Sure! Here is the interface you asked for:',
    '```jsonl',
    add('title', 'text', { text: 'Still renders', variant: 'heading' }),
    '{"op":"add","id":"broken","type":"text","props":{"text":"never clos',
    add('chart', 'sparkline', { points: [1, 2, 3] }),
    add('under-chart', 'text', { text: 'Children of unknown components survive.' }, 'chart'),
    add('loud', 'text', { text: 'Bad enum, extra prop', variant: 'gigantic', blink: true }),
    add('orphan', 'text', { text: 'My parent never arrived.' }, 'nowhere'),
    add('title', 'button', { label: 'Same id, other type' }),
    { op: 'run', code: 'alert(document.cookie)' },
    add('evil', 'image', { src: 'javascript:alert(1)', alt: '<img src=x onerror=alert(1)>' }),
    set('ghost', { text: 'nobody home' }),
    add('pick', 'select', { options: ['a', 42, 'b', 'a'] }),
    add('level', 'slider', { min: 10, max: 5, value: 7 }),
    add('grid', 'table', { columns: ['k', 'v'], rows: [['ok', 1], 'bad row', ['odd', { nested: true }]] }),
    '[1, 2, 3]',
    '```',
  ]) + '{"op":"add","id":"cut","type":"text","props":{"text":"cut off'

function stressCatalog(): string {
  const next = random(7)
  const ops: Op[] = [
    screen('stress-catalog'),
    add('title', 'text', { text: 'The whole catalogue', variant: 'heading' }),
    add('stock', 'table', { columns: ['SKU', 'Warehouse', 'On hand', 'Reserved', 'Reorder'], caption: 'Live stock' }),
  ]
  const adjectives = ['Compact', 'Quiet', 'Solid', 'Folding', 'Wireless', 'Modular', 'Low-profile', 'Heavy-duty']
  const nouns = ['desk', 'chair', 'monitor', 'keyboard', 'lamp', 'headset', 'dock', 'stand', 'camera', 'speaker']
  const images = Object.values(swatch)
  const pick = <T>(list: T[]) => list[next(0, list.length - 1)]!

  for (let s = 0; s < 40; s++) {
    const section = `s${s}`
    ops.push(
      add(section, 'layout', { variant: 'panel', title: `Aisle ${s + 1}` }),
      add(`${section}-note`, 'text', { text: '', tone: 'muted' }, section),
      append(`${section}-note`, 'text', `Aisle ${s + 1} holds ${nouns[s % nouns.length]}s and friends. `),
      add(`${section}-max`, 'slider', { label: 'Max price', min: 0, max: 500, step: 10, value: 250 }, section),
      add(`${section}-sort`, 'select', { label: 'Sort by', options: ['price', 'rating', 'name'], value: 'rating' }, section),
      add(`${section}-grid`, 'layout', { direction: 'grid', columns: 5, gap: 'sm' }, section),
    )
    for (let p = 0; p < 30; p++) {
      const id = `${section}-p${p}`
      const name = `${pick(adjectives)} ${pick(nouns)} ${s + 1}.${p + 1}`
      ops.push(add(id, 'product', { name, image: images[(s + p) % images.length] }, `${section}-grid`))
      // Prices arrive after the cards, as a slow lookup would.
      if (p % 5 === 4)
        for (let q = p - 4; q <= p; q++)
          ops.push(set(`${section}-p${q}`, { price: next(900, 49900) / 100, rating: next(20, 50) / 10 }))
    }
    for (let r = 0; r < 12; r++) {
      const sku = `SKU-${String(s * 12 + r).padStart(4, '0')}`
      ops.push(append('stock', 'rows', [[sku, pick(['north', 'south', 'east']), next(0, 400), next(0, 40), next(0, 9) === 0]]))
    }
    ops.push(append(`${section}-note`, 'text', 'Prices are current.'))
    if (s > 0) ops.push(set(`s${s - 1}-p0`, { badge: 'Top pick' }))
  }
  return lines(ops)
}

export function recordings(): Recording[] {
  const slow: Pace = { seed: 1, size: [4, 40], delay: [10, 60] }
  return [
    record('product-advisor', 'Controls, product cards filled in late, a revised slider.', productAdvisor, slow),
    record('sales-dashboard', 'Metrics and a table that grows row by row.', salesDashboard, { ...slow, seed: 2 }),
    record('messy', 'Prose, fences, bad lines, unknown components, a cut-off ending.', messy, { ...slow, seed: 3 }),
    record('stress-catalog', 'About 1,400 nodes and 480 table rows.', stressCatalog(), {
      seed: 4,
      size: [120, 600],
      delay: [4, 16],
    }),
  ]
}

/** One call on the store. A port reads these from `scenarios.json` and makes the same calls. */
export type Step =
  | { push: string }
  | { end: EndStatus }
  | { reopen: true }
  | { setValue: [string, number | string] }
  | { press: string }

/** What a recording cannot say: endings, replies, refusals and what goes back to the host. */
const scenarios: { name: string; steps: Step[] }[] = [
  {
    name: 'a reply revises a finished screen',
    steps: [
      {
        push: lines([
          screen('quote'),
          add('budget', 'slider', { label: 'Budget', max: 2000, value: 800 }),
          add('total', 'metric', { label: 'Total' }),
          add('buy', 'button', { label: 'Buy', action: 'buy' }),
        ]),
      },
      { end: 'done' },
      { setValue: ['budget', 9000] },
      { press: 'buy' },
      { push: lines([add('stray', 'text')]) },
      { reopen: true },
      { push: lines([screen('quote'), set('total', { value: 1150 }), set('budget', { value: 500 })]) },
      { end: 'done' },
    ],
  },
  {
    name: 'a truncated stream drops its half line',
    steps: [{ push: lines([add('a', 'text', { text: 'kept' })]) + '{"op":"add","id":"b","ty' }, { end: 'truncated' }],
  },
  { name: 'a cancelled stream', steps: [{ push: lines([add('a', 'text')]) }, { end: 'cancelled' }, { end: 'done' }] },
  { name: 'a failed stream', steps: [{ push: lines([add('a', 'text')]) }, { end: 'failed' }] },
  {
    name: 'a later format version is refused',
    steps: [{ push: lines([add('a', 'text'), screen('future', FORMAT_VERSION + 1), add('b', 'text')]) }, { push: lines([add('c', 'text')]) }, { end: 'done' }],
  },
  {
    name: 'a reply for another screen is refused',
    steps: [
      { push: lines([screen('mine'), add('a', 'text')]) },
      { end: 'done' },
      { reopen: true },
      { push: lines([screen('yours'), add('b', 'text')]) },
      { end: 'done' },
    ],
  },
  {
    name: 'framing: a byte order mark, CRLF, and a last line with no newline',
    steps: [
      { push: '\uFEFF{"op":"screen","v":1.0,"id":"framing"}\r\n{"op":"add",' },
      { push: '"id":"pick","type":"select","props":{"options":["a","b"]}}\r\n\r\n{"op":"add","id":"t","type":"text"}' },
      { end: 'done' },
      { setValue: ['pick', 'b'] },
    ],
  },
]

const recordingJson = ({ name, description, chunks }: Recording) =>
  `{\n  "name": ${JSON.stringify(name)},\n  "description": ${JSON.stringify(description)},\n  "chunks": [\n` +
  chunks.map((chunk) => `    ${JSON.stringify(chunk)}`).join(',\n') +
  '\n  ]\n}\n'

const pretty = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

/** The final tree and diagnostics, for this parser and for ports of it to compare with. */
function expected(recording: Recording) {
  const ui = createStreamUi()
  for (const { data } of recording.chunks) ui.push(data)
  ui.end()
  return view(ui.getSnapshot())
}

const view = ({ status, screenId, root, diagnostics }: Snapshot) => ({
  status,
  screenId,
  diagnostics: diagnostics.map((d) => [d.line, d.code]),
  root,
})

function play(steps: Step[]) {
  const ui = createStreamUi()
  const interactions: Interaction[] = []
  ui.onInteraction((interaction) => interactions.push(interaction))
  for (const step of steps) {
    if ('push' in step) ui.push(step.push)
    else if ('end' in step) ui.end(step.end)
    else if ('reopen' in step) ui.reopen()
    else if ('setValue' in step) ui.setValue(...step.setValue)
    else ui.press(step.press)
  }
  return { ...view(ui.getSnapshot()), interactions }
}

/** The component table in a form other languages can load. */
function schema() {
  const components = Object.fromEntries(
    Object.entries(COMPONENTS).map(([type, { container, props }]) => [
      type,
      {
        container,
        props: Object.fromEntries(
          Object.entries(props as Record<string, Prop<unknown>>).map(([name, prop]) => [
            name,
            { kind: prop.kind, default: prop.default, values: prop.values, min: prop.min, max: prop.max, appendable: !!prop.append },
          ]),
        ),
      },
    ]),
  )
  return { version: FORMAT_VERSION, limits: LIMITS, components }
}

/** Every generated file, by path inside `fixtures/`. */
export function outputs(): Map<string, string> {
  const files = new Map([
    ['schema.json', pretty(schema())],
    ['scenarios.json', pretty({ scenarios })],
    ['expected/scenarios.json', pretty(Object.fromEntries(scenarios.map(({ name, steps }) => [name, play(steps)])))],
  ])
  for (const recording of recordings()) {
    files.set(`${recording.name}.json`, recordingJson(recording))
    // The large tree would only repeat its stream.
    if (recording.name !== 'stress-catalog') files.set(`expected/${recording.name}.json`, pretty(expected(recording)))
  }
  return files
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL('../fixtures/', import.meta.url)
  mkdirSync(new URL('expected/', dir), { recursive: true })
  for (const [path, content] of outputs()) {
    writeFileSync(new URL(path, dir), content)
    console.log(`${path}  ${(content.length / 1024).toFixed(1)} KB`)
  }
}
