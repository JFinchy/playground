/**
 * Input for comparing the two stores: the shared fixtures, the hostile lines of the TypeScript
 * tests, the caps, and seeded nonsense built from `fixtures/schema.json`.
 */
import { readFileSync } from 'node:fs'
import { LIMITS, type EndStatus, type Recording } from '@techstore/stream-ui'

export type Step =
  | { push: string }
  | { end: EndStatus }
  | { reopen: true }
  | { setValue: [string, number | string] }
  | { press: string }

export interface Case {
  name: string
  steps: Step[]
}

const fixture = <T>(path: string) =>
  JSON.parse(readFileSync(new URL(`../../stream-ui/fixtures/${path}`, import.meta.url), 'utf8')) as T

const line = (op: object) => JSON.stringify(op) + '\n'
const add = (id: string, type: string, props: object = {}, parent?: string) => line({ op: 'add', id, type, parent, props })

/** A small seeded generator, so a failure can be run again. */
function random(seed: number) {
  const next = (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below) | 0
  }
  const pick = <T>(list: readonly T[]): T => list[next(list.length)]!
  return { next, pick }
}

/** Cut at code points, which is as finely as a Rust string can be cut. */
function chunked(text: string, size: () => number): Step[] {
  const points = [...text]
  const steps: Step[] = []
  for (let at = 0; at < points.length; ) {
    const end = at + size()
    steps.push({ push: points.slice(at, end).join('') })
    at = end
  }
  return steps
}

function recordings(): Case[] {
  return ['product-advisor', 'sales-dashboard', 'messy', 'stress-catalog'].flatMap((name) => {
    const { chunks } = fixture<Recording>(`${name}.json`)
    const text = chunks.map((chunk) => chunk.data).join('')
    const { next } = random(text.length)
    const cases: Case[] = [
      { name: `${name}, as recorded`, steps: [...chunks.map(({ data }) => ({ push: data })), { end: 'done' }] },
      { name: `${name}, rechunked`, steps: [...chunked(text, () => 1 + next(text.length > 20_000 ? 4000 : 40)), { end: 'done' }] },
    ]
    if (text.length < 20_000) cases.push({ name: `${name}, one code point at a time`, steps: [...chunked(text, () => 1), { end: 'truncated' }] })
    return cases
  })
}

/** Every line that the TypeScript tests and the lab call hostile. */
const HOSTILE = [
  '{"op":"add","id":"x"',
  '```jsonl',
  'Here is your dashboard:',
  '<script>alert(1)</script>',
  '{"op":"remove","id":"a"}{"op":"remove","id":"b"}',
  '42',
  'null',
  '"str"',
  '[1,2]',
  '{}',
  '{"op":"eval","code":"alert(1)"}',
  '{"op":"add","type":"text"}',
  '{"op":"add","id":"a b","type":"text"}',
  '{"op":"add","id":"root","type":"text"}',
  '{"op":"remove","id":"root"}',
  '{"op":"add","id":"x0"}',
  '{"op":"add","id":"x1","type":""}',
  '{"op":"set","id":"ghost","props":{}}',
  '{"op":"append","id":"ghost","prop":"text","value":"x"}',
  '{"op":"remove","id":"ghost"}',
  '{"op":{"toString":1,"valueOf":2}}',
  '{"op":"set","id":{"toString":1}}',
  '{"op":"remove","id":[1]}',
  '{"op":"add","id":"t","type":"text"}',
  '{"op":"append","id":"t","prop":{"toString":1}}',
  '{"op":"append","id":"t","value":"x"}',
  '{"op":"append","id":"t","prop":"text"}',
  '{"op":"add","id":"__proto__","type":"constructor","props":{}}',
  '{"op":"add","id":"toString","type":"text","props":{"__proto__":{"text":"x"},"constructor":1}}',
  '{"op":"append","id":"toString","prop":"valueOf","value":"x"}',
  '{"op":"add","id":"s","type":"slider","props":{"max":1e999,"min":-1e999}}',
  '{"op":"add","id":"s2","type":"slider","props":{"max":1E+2,"min":-0,"step":0,"value":-0.0}}',
  '{"op":"add","id":"n1","type":"metric","props":{"value":01}}',
  '{"op":"add","id":"n2","type":"metric","props":{"value":1.}}',
  '{"op":"add","id":"n3","type":"metric","props":{"value":.5}}',
  '{"op":"add","id":"n4","type":"metric","props":{"value":+5}}',
  '{"op":"add","id":"n5","type":"metric","props":{"value":-}}',
  '{"op":"add","id":"n6","type":"metric","props":{"value":1e}}',
  '{"op":"add","id":"n7","type":"metric","props":{"value":NaN}}',
  '{"op":"add","id":"n8","type":"metric","props":{"value":123456789012345678901234567890}}',
  '{"op":"add","id":"e1","type":"text","props":{"text":"\\u0041\\n\\t\\"\\\\\\/\\b\\f\\r"}}',
  '{"op":"add","id":"e2","type":"text","props":{"text":"\\x41"}}',
  '{"op":"add","id":"e3","type":"text","props":{"text":"\\u12"}}',
  '{"op":"add","id":"e4","type":"text","props":{"text":"tab\there"}}',
  '{"op":"add","id":"e5","type":"text","props":{"text":"\\ud83d\\ude00 \\ud800 x \\udc00 \\ud800\\n"}}',
  '{"op":"add","id":"e6","type":"text","props":{"text":"\u2028\u2029\u007f"}}',
  '{"op":"add","id":"d","type":"text","props":{"text":"a","text":"b"}}',
  '{"op":"add","id":"d2","type":"text","props":{"zz":1,"10":1,"2":1,"01":1,"tone":"x"}}',
  '{"op":"add","id":"t2","type":"text",}',
  '{"op":"add","id":"t3","type":"text"} trailing',
  '  {"op" : "add" , "id" : "sp" , "type" : "text"}  \r',
  '\u00a0{"op":"add","id":"nb","type":"text"}',
  '\u000b',
  '\uFEFF\u0000 garbage \u2028',
  '{"op":"add","id":"p1","type":"text","props":null}',
  '{"op":"set","id":"p1","props":[1]}',
  '{"op":"set","id":"p1"}',
  '{"op":"add","id":"h","type":"hologram","props":{"depth":3}}',
  '{"op":"add","id":"h","type":"hologram"}',
  '{"op":"add","id":"h","type":"unknown"}',
  '{"op":"add","id":"u","type":"unknown"}',
  '{"op":"add","id":"u","type":"unknown"}',
  '{"op":"set","id":"h","props":{"sourceType":"x"}}',
  '{"op":"append","id":"h","prop":"sourceType","value":"x"}',
  '{"op":"add","id":"long","type":"' + 'x'.repeat(100) + '"}',
  '{"op":"add","id":"split","type":"' + 'x'.repeat(63) + '😀tail"}',
  '{"op":"add","id":"inside","type":"text","parent":"h"}',
  '{"op":"add","id":"lost","type":"text","parent":"t"}',
  '{"op":"add","id":"lost2","type":"text","parent":7}',
  '{"op":"add","id":"lost3","type":"text","parent":null}',
  '{"op":"screen","v":1,"id":"not an id"}',
  '{"op":"screen","v":1,"id":7}',
  '{"op":"screen","v":1,"id":null}',
  '{"op":"screen","v":1.0}',
]

const IMAGE_URLS = [
  '', 'https://example.com/a.png', 'http://localhost:3001/a.png', '/images/a.png', 'data:image/png;base64,iVBORw0KGgo=',
  'data:image/webp;base64,AA==', 'data:image/gif;base64,AAA===', 'data:image/jpeg;base64,', 'data:image/jpeg;base64,=',
  'data:image/png;base64,a=b', 'javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<script>1</script>',
  'data:image/svg+xml;base64,PHN2Zz4=', '//evil.example/a.png', '/\\evil.example', '/\t/evil.example', ' https://example.com',
  'a.png', 'http://', 'https://\u2028', '/', '/é/😀.png', '/a\u007f', '/a b', 'https:/x', 'HTTPS://x',
]

function fixed(): Case[] {
  const hostile = HOSTILE.map((text) => text + '\n').join('')
  return [
    ...fixture<{ scenarios: Case[] }>('scenarios.json').scenarios,
    { name: 'hostile lines, whole', steps: [{ push: hostile }, { end: 'done' }] },
    { name: 'hostile lines, by code point', steps: [...chunked(hostile, () => 1), { end: 'done' }] },
    ...HOSTILE.map((text, i): Case => ({ name: `hostile line ${i}`, steps: [{ push: text }, { end: 'done' }] })),
    { name: 'image urls', steps: [{ push: IMAGE_URLS.map((src, i) => add(`i${i}`, 'image', { src })).join('') }] },
    {
      name: 'currencies and ratings',
      steps: [{ push: ['USD', 'EUR', 'usd', 'US', 'USDD', 'US1', 'ÜSD'].map((currency, i) => add(`p${i}`, 'product', { currency, price: i, rating: i })).join('') }],
    },
  ]
}

function caps(): Case[] {
  const huge = add('big', 'text', { text: 'x'.repeat(LIMITS.line + 1) })
  const exact = (length: number) => {
    const empty = add('e', 'text', { text: '' }).length - 1
    return add('e', 'text', { text: 'x'.repeat(length - empty) })
  }
  const emoji = '😀'
  const nest = (depth: number) => '['.repeat(depth) + ']'.repeat(depth)
  return [
    { name: 'a line over the cap', steps: chunked(huge + add('ok', 'text'), () => 70_000) },
    { name: 'a line at the cap and one over', steps: [{ push: exact(LIMITS.line) + exact(LIMITS.line + 1) }] },
    { name: 'a byte order mark does not count', steps: [{ push: '\uFEFF' + exact(LIMITS.line) }] },
    { name: 'an endless line', steps: [...Array.from({ length: 4 }, () => ({ push: 'z'.repeat(LIMITS.line) })), { push: '\nnope\n' }, { end: 'done' }] },
    { name: 'an endless astral line', steps: [{ push: emoji.repeat(LIMITS.line + 1) }, { push: emoji }, { end: 'done' }] },
    { name: 'the node cap', steps: [{ push: Array.from({ length: LIMITS.nodes + 5 }, (_, i) => add(`n${i}`, 'text')).join('') }, { push: line({ op: 'remove', id: 'n3' }) + add('again', 'text') + add('over', 'text') }] },
    { name: 'the depth cap', steps: [{ push: Array.from({ length: 60 }, (_, i) => add(`n${i}`, 'layout', {}, i ? `n${i - 1}` : undefined)).join('') }, { push: line({ op: 'remove', id: 'n1' }) }] },
    {
      name: 'the string and item caps',
      steps: [
        {
          push:
            add('l', 'list', { items: Array(LIMITS.items + 3).fill('x') }) +
            add('t', 'text', { text: emoji.repeat(LIMITS.string + 3) }) +
            add('u', 'text', { text: 'x'.repeat(LIMITS.string) }) +
            line({ op: 'append', id: 'u', prop: 'text', value: 'y' }) +
            line({ op: 'append', id: 'l', prop: 'items', value: ['y', 3] }) +
            add('tb', 'table', { rows: [Array(LIMITS.items + 1).fill(emoji)], columns: ['x'.repeat(LIMITS.string + 1)] }) +
            add('s', 'select', { options: [{ value: 'v'.repeat(LIMITS.string + 1) }] }) +
            add('img', 'image', { src: '/' + 'a'.repeat(LIMITS.string) }) +
            add('m', 'metric', { value: 'm'.repeat(LIMITS.string + 1) }),
        },
      ],
    },
    { name: 'the diagnostic cap', steps: [{ push: 'nonsense\n'.repeat(LIMITS.diagnostics - 1) + add('a', 'text', { variant: 'x', zz: 1, '3': 1 }) + 'more\n' }, { end: 'done' }] },
    {
      name: 'very deep nesting',
      steps: [
        { push: '['.repeat(100_000) + '\n' },
        { push: add('a', 'table').replace('"props":{}', `"props":{"rows":${nest(5000)}}`) },
        { push: add('b', 'table').replace('"props":{}', `"props":{"rows":[[${nest(30)},1]],"columns":${nest(30)}}`) },
        { push: add('c', 'select').replace('"props":{}', `"props":{"options":[{"value":${nest(20)}},{"value":"v","label":{"a":{"b":{"c":{"d":{}}}}}}]}`) },
        { push: '{"op":' + nest(100_000) + '}\n' },
        { push: '{"x":' + '{"y":'.repeat(20) + '1' + '}'.repeat(20) + ',"op":"add","id":"d","type":"text"}\n' },
        { push: '{"x":' + '{"y":'.repeat(20) + '1' + '}'.repeat(19) + ',"op":"add","id":"e","type":"text"}\n' },
      ],
    },
  ]
}

interface Schema {
  components: Record<string, { props: Record<string, { kind: string; values?: string[] }> }>
}

const WORDS = ['', 'a', 'b', 'desk', 'Ünï 😀', '<b>x</b>', '  spaced  ', 'USD', 'EUR', '/a.png', 'javascript:1', 'root', '__proto__']
const NUMBERS = [0, -0, 1, 2, 3, 6, 7, -1, 5, 10, 50, 99.5, 0.1, 0.125, 1e21, 1e-7, 100, 200, 1e308, -1e308]

/** Valid and nearly valid operations in senseless orders, with the user interfering. */
function churn(seed: number): Case {
  const { next, pick } = random(seed)
  const { components } = fixture<Schema>('schema.json')
  const types = [...Object.keys(components), 'mystery']

  const scalar = () => pick<unknown>([pick(WORDS), pick(NUMBERS), true, false, null])
  const junk = () => pick<unknown>([scalar(), [], {}, [scalar(), scalar()], { value: pick(WORDS), label: scalar() }, [[scalar()]]])
  const valueFor = (kind: string, values: string[] = []): unknown => {
    if (next(5) === 0) return junk()
    switch (kind) {
      case 'enum':
        return pick(values)
      case 'boolean':
        return next(2) === 0
      case 'strings':
        return Array.from({ length: next(4) }, () => (next(5) ? pick(WORDS) : junk()))
      case 'rows':
        return Array.from({ length: next(4) }, () => (next(6) ? Array.from({ length: next(4) }, () => (next(5) ? scalar() : junk())) : junk()))
      case 'options':
        return Array.from({ length: next(5) }, () => (next(2) ? pick(WORDS) : junk()))
      case 'number':
      case 'integer':
      case 'positive-number':
      case 'optional-number':
        return pick(NUMBERS)
      default:
        return pick(WORDS)
    }
  }
  const id = () => (next(20) ? `n${next(10)}` : pick(['root', 'a b', '__proto__', 'constructor', 'x'.repeat(65)]))
  const propsFor = (type: string) => {
    const specs = components[type]?.props ?? {}
    const entries = Object.entries(specs)
      .filter(() => next(2) === 0)
      .map(([name, spec]) => [name, next(10) ? valueFor(spec.kind, spec.values) : null])
    if (next(10) === 0) entries.push([pick(['extra', '1', 'sourceType']), scalar()])
    return Object.fromEntries(entries)
  }
  /** Ids are reused across types, so remember what each was added as to aim `set` well. */
  const added = new Map<string, string>()
  const operation = () => {
    const roll = next(20)
    const target = id()
    if (roll < 8) {
      const type = next(3) === 0 ? (added.get(target) ?? pick(types)) : pick(types)
      added.set(target, type)
      return { op: 'add', id: target, type, parent: next(3) === 0 ? undefined : id(), props: next(8) ? propsFor(type) : junk() }
    }
    const type = added.get(target) ?? pick(types)
    if (roll < 12) return { op: 'set', id: target, props: next(8) ? propsFor(type) : junk() }
    if (roll < 16) {
      const [prop, spec] = pick(Object.entries(components[type]?.props ?? components.text!.props))
      return { op: 'append', id: target, prop: next(6) ? prop : scalar(), value: next(8) ? valueFor(spec.kind, spec.values) : junk() }
    }
    if (roll < 19) return { op: 'remove', id: target }
    return { op: 'screen', v: next(12) ? 1 : pick([2, '1', undefined]), id: pick([undefined, 's', 's', 's', 't']) }
  }
  const mangle = (text: string) => {
    if (next(12)) return text
    const at = next(text.length)
    return text.slice(0, at) + pick([...'{}[]",:\\0123456789.eE+-tfnu \t', '', '\u0001']) + text.slice(at + next(2))
  }

  const steps: Step[] = []
  let buffer = ''
  for (let i = 0; i < 120; i++) {
    const roll = next(20)
    if (roll < 2) steps.push({ setValue: [id(), next(3) ? pick(NUMBERS) : pick(WORDS)] })
    else if (roll < 3) steps.push({ press: id() })
    else if (roll < 4 && next(4) === 0) steps.push({ end: pick(['done', 'failed', 'cancelled', 'truncated'] as const) }, ...(next(3) ? [{ reopen: true as const }] : []))
    else {
      // Several lines at once, cut anywhere, so that one update holds removes and re-adds.
      for (let lines = 1 + next(6); lines > 0; lines--) buffer += mangle(JSON.stringify(operation())) + pick(['\n', '\n', '\n', '\r\n'])
      const cut = next(4) ? buffer.length : next(buffer.length)
      steps.push({ push: buffer.slice(0, cut).toWellFormed() })
      buffer = buffer.slice(cut).toWellFormed()
    }
  }
  steps.push({ end: pick(['done', 'truncated'] as const) })
  return { name: `churn, seed ${seed}`, steps }
}

export const cases = (): Case[] => [...recordings(), ...fixed(), ...caps(), ...Array.from({ length: 1500 }, (_, i) => churn(i + 1))]

/** Numbers across every magnitude, for the formats. Exact halves included. */
export function numbers(): number[] {
  const { next } = random(7)
  const spread = Array.from({ length: 4000 }, () => (next(2) ? 1 : -1) * (next(1_000_000) / 997) * 10 ** (next(50) - 20))
  const halves = Array.from({ length: 400 }, (_, i) => i / 8)
  const prices = Array.from({ length: 2000 }, (_, i) => i / 1000)
  return [...NUMBERS, ...spread, ...halves, ...prices, 1.005, 2.675, 1e15 + 0.125, 2 ** 53, Number.MIN_VALUE, Number.MAX_VALUE]
}
