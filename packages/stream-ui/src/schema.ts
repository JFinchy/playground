/**
 * The component set. Each prop declares its default and how a wire value is read, so the
 * same table drives validation, the TypeScript types and `fixtures/schema.json`.
 */

/** The version a `screen` line must name. It changes only when an older reader would draw wrongly. */
export const FORMAT_VERSION = 1

/** Safety caps. Strings and lines are measured in Unicode code points. */
export const LIMITS = {
  /** Characters in one wire line. */
  line: 1_000_000,
  /** Nodes in a tree, not counting the root. */
  nodes: 20_000,
  /** Levels below the root. */
  depth: 32,
  /** Characters in one string prop, cell or label. */
  string: 100_000,
  /** Entries in one array prop. */
  items: 10_000,
  /** Cells across a table: every row is drawn as wide as the header, so this bounds the padding. */
  columns: 50,
  /** Diagnostics kept; later ones are dropped. */
  diagnostics: 100,
} as const

/** Called when a value was usable only in part, or not at all. */
export type Note = (code: 'invalid-prop' | 'limit') => void

export interface Prop<T> {
  readonly kind: string
  readonly default: T
  /** The allowed values of an `enum`. */
  readonly values?: readonly string[]
  readonly min?: number
  readonly max?: number
  /** The value to store, or undefined if `raw` is unusable. */
  readonly read: (raw: unknown, note: Note) => T | undefined
  /** Present on props that `append` may grow. */
  // Method syntax, so that a `Prop<string>` is still a `Prop<unknown>`.
  append?(current: T, raw: unknown, note: Note): T | undefined
}

export type Cell = string | number | boolean | null
export interface Option {
  readonly value: string
  readonly label: string
}

/** True when `text` has more than `max` code points. */
export function exceeds(text: string, max: number): boolean {
  if (text.length <= max) return false
  if (text.length > max * 2) return true
  let count = 0
  for (let i = 0; i < text.length; count++) i += text.codePointAt(i)! > 0xffff ? 2 : 1
  return count > max
}

function clip(text: string, note: Note): string {
  if (!exceeds(text, LIMITS.string)) return text
  note('limit')
  return Array.from(text.slice(0, LIMITS.string * 2)).slice(0, LIMITS.string).join('')
}

function cap<T>(entries: T[], note: Note, max: number = LIMITS.items): T[] {
  if (entries.length <= max) return entries
  note('limit')
  return entries.slice(0, max)
}

function string(initial = ''): Prop<string> {
  const read = (raw: unknown, note: Note) => (typeof raw === 'string' ? clip(raw, note) : undefined)
  return {
    kind: 'string',
    default: initial,
    read,
    append: (current, raw, note) => (typeof raw === 'string' ? clip(current + raw, note) : undefined),
  }
}

function oneOf<const V extends string>(values: readonly V[], initial: NoInfer<V>): Prop<V> {
  return { kind: 'enum', default: initial, values, read: (raw) => values.find((value) => value === raw) }
}

function boolean(initial: boolean): Prop<boolean> {
  return { kind: 'boolean', default: initial, read: (raw) => (typeof raw === 'boolean' ? raw : undefined) }
}

const isNumber = (raw: unknown): raw is number => typeof raw === 'number' && Number.isFinite(raw)

function number(initial: number, range: { min?: number; max?: number; integer?: boolean; positive?: boolean } = {}): Prop<number> {
  const { min = -Infinity, max = Infinity, integer = false, positive = false } = range
  return {
    kind: integer ? 'integer' : positive ? 'positive-number' : 'number',
    default: initial,
    min: range.min,
    max: range.max,
    read: (raw) =>
      isNumber(raw) && raw >= min && raw <= max && (!integer || Number.isInteger(raw)) && (!positive || raw > 0) ? raw : undefined,
  }
}

/** A number that may be absent, so that a missing price never shows as zero. */
function optionalNumber(range: { min?: number; max?: number } = {}): Prop<number | null> {
  return { ...number(0, range), kind: 'optional-number', default: null }
}

function currency(): Prop<string> {
  return { kind: 'currency', default: 'USD', read: (raw) => (typeof raw === 'string' && /^[A-Z]{3}$/.test(raw) ? raw : undefined) }
}

// Printable ASCII without space or backslash, plus anything above ASCII. Browsers strip or
// rewrite the rest, which can turn a same-origin path into another host.
const UNSAFE_IN_URL = /[^!-~\u0080-\uFFFF]|\\/
const SAFE_URL = /^(https?:\/\/.|\/(?!\/))/
const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/

function imageUrl(): Prop<string> {
  return {
    kind: 'image-url',
    default: '',
    read: (raw) => {
      if (typeof raw !== 'string') return undefined
      const safe = raw === '' || DATA_IMAGE.test(raw) || (SAFE_URL.test(raw) && !UNSAFE_IN_URL.test(raw))
      return safe && !exceeds(raw, LIMITS.string) ? raw : undefined
    },
  }
}

function cellOrNull(): Prop<Cell> {
  return {
    kind: 'cell',
    default: null,
    read: (raw, note) => (typeof raw === 'string' ? clip(raw, note) : typeof raw === 'boolean' || isNumber(raw) ? raw : undefined),
  }
}

/** An array prop. `entry` returns undefined to drop a bad entry. */
function array<T>(
  kind: string,
  entry: (raw: unknown, note: Note) => T | undefined,
  unique: (entries: T[], note: Note) => T[] = (entries) => entries,
  /** A tighter bound than `LIMITS.items`. */
  max?: number,
): Prop<readonly T[]> {
  const readEntries = (raw: unknown, note: Note): T[] | undefined => {
    if (!Array.isArray(raw)) return undefined
    const entries: T[] = []
    for (const item of raw) {
      const value = entry(item, note)
      if (value === undefined) note('invalid-prop')
      else entries.push(value)
    }
    return entries
  }
  const finish = (entries: T[], note: Note) => cap(unique(entries, note), note, max)
  return {
    kind,
    default: [],
    max,
    read: (raw, note) => {
      const entries = readEntries(raw, note)
      return entries && finish(entries, note)
    },
    append: (current, raw, note) => {
      const entries = readEntries(raw, note)
      return entries && finish(current.concat(entries), note)
    },
  }
}

const strings = (max?: number) =>
  array<string>('strings', (raw, note) => (typeof raw === 'string' ? clip(raw, note) : undefined), undefined, max)

const rows = () =>
  array<readonly Cell[]>('rows', (raw, note) => {
    if (!Array.isArray(raw)) return undefined
    const cells = cellOrNull()
    return cap(raw, note, LIMITS.columns).map((item) => {
      if (item === null) return null
      const value = cells.read(item, note)
      if (value === undefined) note('invalid-prop')
      return value ?? null
    })
  })

const options = () =>
  array<Option>(
    'options',
    (raw, note) => {
      const { value, label } = (typeof raw === 'string' ? { value: raw } : (raw ?? {})) as { value?: unknown; label?: unknown }
      if (typeof value !== 'string' || value === '') return undefined
      return { value: clip(value, note), label: clip(typeof label === 'string' ? label : value, note) }
    },
    (entries, note) => {
      const seen = new Set<string>()
      return entries.filter((option) => {
        if (!seen.has(option.value)) return Boolean(seen.add(option.value))
        note('invalid-prop')
        return false
      })
    },
  )

const component = <P extends Record<string, Prop<unknown>>>(props: P) => ({ container: false, props })
const container = <P extends Record<string, Prop<unknown>>>(props: P) => ({ container: true, props })

export const COMPONENTS = {
  layout: container({
    direction: oneOf(['column', 'row', 'grid'], 'column'),
    gap: oneOf(['none', 'sm', 'md', 'lg'], 'md'),
    columns: number(2, { min: 1, max: 6, integer: true }),
    variant: oneOf(['plain', 'panel'], 'plain'),
    title: string(),
  }),
  text: component({
    text: string(),
    variant: oneOf(['body', 'heading', 'subheading', 'caption'], 'body'),
    tone: oneOf(['default', 'muted', 'positive', 'negative'], 'default'),
  }),
  list: component({
    items: strings(),
    ordered: boolean(false),
  }),
  table: component({
    columns: strings(LIMITS.columns),
    rows: rows(),
    caption: string(),
  }),
  metric: component({
    label: string(),
    value: cellOrNull(),
    unit: string(),
    delta: string(),
    trend: oneOf(['flat', 'up', 'down'], 'flat'),
  }),
  button: component({
    label: string('OK'),
    variant: oneOf(['primary', 'secondary'], 'primary'),
    action: string(),
    disabled: boolean(false),
  }),
  slider: component({
    label: string(),
    min: number(0),
    max: number(100),
    step: number(1, { positive: true }),
    value: number(0),
  }),
  select: component({
    label: string(),
    options: options(),
    value: string(),
    placeholder: string('Select…'),
  }),
  image: component({
    src: imageUrl(),
    alt: string(),
    aspect: oneOf(['video', 'square', 'wide', 'portrait'], 'video'),
  }),
  product: component({
    name: string(),
    price: optionalNumber({ min: 0 }),
    currency: currency(),
    image: imageUrl(),
    description: string(),
    rating: optionalNumber({ min: 0, max: 5 }),
    badge: string(),
    action: string('add-to-cart'),
    buttonLabel: string('Add to cart'),
  }),
}

export type ComponentType = keyof typeof COMPONENTS

export type PropsOf<K extends ComponentType> = {
  readonly [P in keyof (typeof COMPONENTS)[K]['props']]: (typeof COMPONENTS)[K]['props'][P] extends Prop<infer T> ? T : never
}
