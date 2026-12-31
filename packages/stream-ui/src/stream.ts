import { createLineSplitter, type Line } from './lines'
import { COMPONENTS, FORMAT_VERSION, LIMITS, type ComponentType, type Note, type Prop, type PropsOf } from './schema'

interface BaseNode<T extends string, P> {
  readonly id: string
  readonly type: T
  readonly props: P
  readonly children: readonly UiNode[]
}

/** What the user can change; `value` is the one to draw. */
interface StateOf {
  slider: { readonly value: number }
  select: { readonly value: string }
}

export type ComponentNode = {
  [K in ComponentType]: BaseNode<K, PropsOf<K>> & (K extends keyof StateOf ? StateOf[K] : unknown)
}[ComponentType]
export type RootNode = BaseNode<'root', Readonly<Record<string, never>>>
export type UnknownNode = BaseNode<'unknown', { readonly sourceType: string }>
export type UiNode = ComponentNode | RootNode | UnknownNode

export type DiagnosticCode =
  | 'invalid-json'
  | 'not-an-object'
  | 'unknown-op'
  | 'invalid-id'
  | 'unknown-id'
  | 'duplicate-id'
  | 'unknown-parent'
  | 'unknown-type'
  | 'unknown-prop'
  | 'invalid-prop'
  | 'limit'
  | 'closed'
  | 'unsupported-version'
  | 'screen-mismatch'

export interface Diagnostic {
  /** 1-based line of the stream. */
  readonly line: number
  readonly code: DiagnosticCode
  readonly message: string
}

/** How a stream stopped. Only `done` means that the screen is complete. */
export type EndStatus = 'done' | 'failed' | 'cancelled' | 'truncated'
export type Status = 'streaming' | EndStatus

export type ControlValue = number | string

/** What the user did on a screen, for the host to send on. */
export type Interaction =
  /** A slider or select was changed. `value` is what the control now shows. */
  | { readonly type: 'change'; readonly screenId: string; readonly nodeId: string; readonly value: ControlValue }
  /** A button or a product's button was pressed. `values` holds every control on the screen. */
  | {
      readonly type: 'action'
      readonly screenId: string
      readonly nodeId: string
      readonly action: string
      readonly values: Readonly<Record<string, ControlValue>>
    }

export interface Snapshot {
  readonly revision: number
  readonly status: Status
  /** What the stream's `screen` line called it, or ''. */
  readonly screenId: string
  readonly root: RootNode
  readonly diagnostics: readonly Diagnostic[]
}

/** The ids that changed in one commit. Apply `removed` first, then `added`, then `updated`. */
export interface Update {
  readonly revision: number
  /** `user` for a change made through `setValue`, `stream` for everything else. */
  readonly cause: 'stream' | 'user'
  /** New nodes, parents before their children. */
  readonly added: readonly string[]
  /** Nodes whose props, value or list of children changed. */
  readonly updated: readonly string[]
  /** Nodes that are gone, including descendants. */
  readonly removed: readonly string[]
}

export interface StreamUi {
  /** Feed the next piece of the stream, split anywhere. */
  push(chunk: string): Update
  /** The stream stopped. Only `done`, the default, applies an unterminated last line. */
  end(status?: EndStatus): Update
  /** Read more into an ended screen, as when a reply revises it. */
  reopen(): Update
  /** Record what the user chose in a slider or select. */
  setValue(id: string, value: ControlValue): Update
  /** The user pressed a button or a product's button. Undefined if there is none to press. */
  press(id: string): Interaction | undefined
  /** Hear what the user does. Returns the unsubscribe function. */
  onInteraction(listener: (interaction: Interaction) => void): () => void
  /** The same object until something changes. */
  getSnapshot(): Snapshot
  getNode(id: string): UiNode | undefined
  subscribe(listener: (update: Update) => void): () => void
}

type Props = Record<string, unknown>

interface Entry {
  readonly id: string
  readonly type: ComponentType | 'root' | 'unknown'
  readonly parent: Entry | null
  readonly depth: number
  readonly children: Entry[]
  props: Props
  /** Set once the user has touched the control. */
  chosen?: number | string
  /** Cached public node; cleared when this entry or a descendant changes. */
  node?: UiNode
}

const ID = /^[A-Za-z0-9_-]{1,64}$/
const BLANK = /^[ \t\r]*$/

const specsOf = (type: Entry['type']): Record<string, Prop<unknown>> | undefined =>
  type === 'root' || type === 'unknown' ? undefined : COMPONENTS[type].props

const isContainer = (entry: Entry) => entry.type === 'root' || entry.type === 'unknown' || COMPONENTS[entry.type].container

const isComponent = (type: string): type is ComponentType => Object.hasOwn(COMPONENTS, type)

const isObject = (value: unknown): value is Props => typeof value === 'object' && value !== null && !Array.isArray(value)

const shorten = (text: string) => text.slice(0, 64)

/** Tell every listener; one that throws does not stop the rest. */
function tell<T>(listeners: ReadonlySet<(message: T) => void>, message: T): void {
  for (const listener of [...listeners]) {
    try {
      listener(message)
    } catch (error) {
      console.error('stream-ui: a subscriber threw', error)
    }
  }
}

/** A wire value quoted in a message. `String()` throws on an object like `{"toString":1}`. */
const quote = (value: unknown) => (typeof value === 'string' ? `"${shorten(value)}"` : `(${typeof value})`)

/** The value a control shows: the user's choice if it is still possible, else the stream's. */
function valueOf(entry: Entry): number | string | undefined {
  if (entry.type === 'slider') {
    const { min, max, value } = entry.props as PropsOf<'slider'>
    return clamp((entry.chosen as number | undefined) ?? value, min, max)
  }
  if (entry.type === 'select') {
    const { options, value } = entry.props as PropsOf<'select'>
    const offered = (candidate: unknown) => options.some((option) => option.value === candidate)
    if (entry.chosen === '' || offered(entry.chosen)) return entry.chosen
    return offered(value) ? value : ''
  }
  return undefined
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)))

export function createStreamUi(): StreamUi {
  const root: Entry = { id: 'root', type: 'root', parent: null, depth: 0, children: [], props: {} }
  const entries = new Map<string, Entry>([[root.id, root]])
  const listeners = new Set<(update: Update) => void>()
  const hosts = new Set<(interaction: Interaction) => void>()

  const diagnostics: Diagnostic[] = []
  const added = new Set<string>()
  const updated = new Set<string>()
  const removed = new Set<string>()
  /** Status or diagnostics changed. */
  let dirty = false
  /** Updates not yet delivered: one committed by a subscriber waits its turn. */
  const pending: Update[] = []
  let notifying = false

  let lines = createLineSplitter()
  let line = 0
  let status: Status = 'streaming'
  let screenId = ''
  /** A `screen` line was refused, so what follows it is ignored without further complaint. */
  let refused = false
  let snapshot: Snapshot = { revision: 0, status, screenId, root: build(root) as RootNode, diagnostics: [] }

  function build(entry: Entry): UiNode {
    if (entry.node) return entry.node
    const { id, type, props } = entry
    const node: Record<string, unknown> = { id, type, props, children: entry.children.map(build) }
    const value = valueOf(entry)
    if (value !== undefined) node.value = value
    return (entry.node = node as unknown as UiNode)
  }

  function invalidate(entry: Entry): void {
    for (let at: Entry | null = entry; at; at = at.parent) at.node = undefined
  }

  function touch(entry: Entry): void {
    invalidate(entry)
    if (!added.has(entry.id)) updated.add(entry.id)
  }

  function report(code: DiagnosticCode, message: string): void {
    if (diagnostics.length >= LIMITS.diagnostics) return
    diagnostics.push({ line, code, message })
    dirty = true
  }

  function commit(cause: Update['cause'] = 'stream'): Update {
    const update: Update = {
      revision: snapshot.revision,
      cause,
      added: [...added],
      updated: [...updated],
      removed: [...removed],
    }
    if (!dirty && !added.size && !updated.size && !removed.size) return update
    added.clear()
    updated.clear()
    removed.clear()
    dirty = false

    const committed = { ...update, revision: snapshot.revision + 1 }
    snapshot = { revision: committed.revision, status, screenId, root: build(root) as RootNode, diagnostics: diagnostics.slice() }
    pending.push(committed)
    if (!notifying) notify()
    return committed
  }

  function notify(): void {
    notifying = true
    for (let next = pending.shift(); next; next = pending.shift()) tell(listeners, next)
    notifying = false
  }

  /** Store the props of an `add` or `set`. Returns whether anything changed. */
  function merge(entry: Entry, raw: unknown): boolean {
    const specs = specsOf(entry.type)
    if (raw === undefined || !specs) return false
    if (!isObject(raw)) {
      report('invalid-prop', `"props" of "${entry.id}" is not an object`)
      return false
    }
    let next: Props | undefined
    for (const key of Object.keys(raw)) {
      const spec = Object.hasOwn(specs, key) ? specs[key] : undefined
      if (!spec) {
        report('unknown-prop', `${entry.type} has no prop "${key}"`)
        continue
      }
      const note: Note = (code) => report(code, `${entry.type} "${entry.id}": bad value for "${key}"`)
      const value = raw[key] === null ? spec.default : spec.read(raw[key], note)
      if (value === undefined) note('invalid-prop')
      else if (value !== entry.props[key]) (next ??= { ...entry.props })[key] = value
    }
    if (next) entry.props = next
    return next !== undefined
  }

  function add(op: Props): void {
    const { id, type } = op
    if (typeof id !== 'string' || !ID.test(id) || id === root.id) return report('invalid-id', '"add" needs a new, valid "id"')
    if (typeof type !== 'string' || type === '') return report('unknown-type', `"add" of "${id}" has no "type"`)

    const existing = entries.get(id)
    if (existing) {
      const same = existing.type === 'unknown' ? existing.props.sourceType === shorten(type) : existing.type === type
      if (!same) return report('duplicate-id', `"${id}" is already a ${existing.type}`)
      if (merge(existing, op.props)) touch(existing)
      return
    }
    if (entries.size > LIMITS.nodes) return report('limit', `more than ${LIMITS.nodes} nodes`)

    let parent = root
    if (op.parent !== undefined) {
      const wanted = typeof op.parent === 'string' ? entries.get(op.parent) : undefined
      if (!wanted || !isContainer(wanted)) report('unknown-parent', `"${id}" has no usable parent; placed under root`)
      else if (wanted.depth >= LIMITS.depth) report('limit', `"${id}" is nested too deeply; placed under root`)
      else parent = wanted
    }

    const known = isComponent(type)
    if (!known) report('unknown-type', `unknown component ${quote(type)}`)
    const entry: Entry = {
      id,
      type: known ? type : 'unknown',
      parent,
      depth: parent.depth + 1,
      children: [],
      props: known
        ? Object.fromEntries(Object.entries(COMPONENTS[type].props as Record<string, Prop<unknown>>).map(([key, spec]) => [key, spec.default]))
        : { sourceType: shorten(type) },
    }
    merge(entry, op.props)
    entries.set(id, entry)
    parent.children.push(entry)
    added.add(id)
    touch(parent)
  }

  function find(op: Props): Entry | undefined {
    const { id } = op
    if (id === root.id) return void report('invalid-id', 'the root cannot be changed')
    const entry = typeof id === 'string' ? entries.get(id) : undefined
    if (!entry) report('unknown-id', `no node ${quote(id)}`)
    return entry
  }

  function append(op: Props): void {
    const entry = find(op)
    const specs = entry && specsOf(entry.type)
    if (!entry || !specs) return
    const { prop } = op
    const spec = typeof prop === 'string' && Object.hasOwn(specs, prop) ? specs[prop] : undefined
    if (!spec) return report('unknown-prop', `${entry.type} has no prop ${quote(prop)}`)

    const key = prop as string
    const note: Note = (code) => report(code, `${entry.type} "${entry.id}": bad value appended to "${key}"`)
    const value = spec.append?.(entry.props[key], op.value, note)
    if (value === undefined) return note('invalid-prop')
    if (value === entry.props[key]) return
    entry.props = { ...entry.props, [key]: value }
    touch(entry)
  }

  function remove(op: Props): void {
    const entry = find(op)
    if (!entry?.parent) return
    const siblings = entry.parent.children
    siblings.splice(siblings.indexOf(entry), 1)
    touch(entry.parent)

    const doomed = [entry]
    // Grows while it is walked: a breadth-first list of the subtree.
    for (const gone of doomed) {
      doomed.push(...gone.children)
      entries.delete(gone.id)
      updated.delete(gone.id)
      // A node the renderer never saw is not reported as removed.
      if (!added.delete(gone.id)) removed.add(gone.id)
    }
  }

  /** A stream we must not draw from: keep what there is and stop reading. */
  function refuse(code: DiagnosticCode, message: string): void {
    report(code, message)
    status = 'failed'
    refused = true
    dirty = true
  }

  function screen({ v, id }: Props): void {
    if (v !== FORMAT_VERSION) return refuse('unsupported-version', `this reader knows format version ${FORMAT_VERSION} only`)
    if (id === undefined) return
    if (typeof id !== 'string' || !ID.test(id)) return report('invalid-id', '"screen" has a bad "id"')
    if (id === screenId) return
    if (screenId) return refuse('screen-mismatch', `this is screen "${screenId}", not "${id}"`)
    screenId = id
    dirty = true
  }

  const operations = new Map<unknown, (op: Props) => void>([
    ['screen', screen],
    ['add', add],
    ['set', (op) => {
      const entry = find(op)
      if (entry && merge(entry, op.props)) touch(entry)
    }],
    ['append', append],
    ['remove', remove],
  ])

  /** One complete line of the stream. */
  function take(text: Line): void {
    line++
    if (text === null) return report('limit', 'line is too long')
    if (BLANK.test(text)) return
    let op: unknown
    try {
      op = JSON.parse(text)
    } catch {
      return report('invalid-json', 'line is not JSON')
    }
    if (!isObject(op)) return report('not-an-object', 'line is not a JSON object')
    const run = operations.get(op.op)
    if (run) run(op)
    else report('unknown-op', `unknown op ${quote(op.op)}`)
  }

  function read(complete: Line[]): void {
    for (const text of complete) {
      // A refused `screen` line ends the reading part-way through a chunk.
      if (status !== 'streaming') return
      take(text)
    }
  }

  /** Every slider and select, in document order. */
  function values(node: UiNode, into: [string, ControlValue][] = []): [string, ControlValue][] {
    if (node.type === 'slider' || node.type === 'select') into.push([node.id, node.value])
    for (const child of node.children) values(child, into)
    return into
  }

  return {
    push(chunk) {
      if (typeof chunk !== 'string' || chunk === '') return commit()
      if (status === 'streaming') read(lines.push(chunk))
      else if (!refused) report('closed', 'input after end() is ignored')
      return commit()
    },

    end(how = 'done') {
      if (status === 'streaming') {
        // Half a line from a stream that did not finish is no mistake of the producer's.
        if (how === 'done') read(lines.end())
        // The last line may itself have failed the screen.
        if (!refused) status = how
        dirty = true
      }
      return commit()
    },

    reopen() {
      if (status !== 'streaming') {
        status = 'streaming'
        refused = false
        lines = createLineSplitter()
        dirty = true
      }
      return commit()
    },

    setValue(id, value) {
      const entry = entries.get(id)
      const before = entry && valueOf(entry)
      if (entry?.type === 'slider' && typeof value === 'number' && Number.isFinite(value)) {
        const { min, max } = entry.props as PropsOf<'slider'>
        entry.chosen = clamp(value, min, max)
      } else if (
        entry?.type === 'select' &&
        (value === '' || (entry.props as PropsOf<'select'>).options.some((option) => option.value === value))
      ) {
        entry.chosen = value
      }
      const shown = entry && valueOf(entry)
      if (!entry || shown === before) return commit('user')
      touch(entry)
      const update = commit('user')
      tell(hosts, { type: 'change', screenId, nodeId: id, value: shown! })
      return update
    },

    press(id) {
      const entry = entries.get(id)
      const pressable =
        (entry?.type === 'button' && !(entry.props as PropsOf<'button'>).disabled) ||
        (entry?.type === 'product' && (entry.props as PropsOf<'product'>).buttonLabel !== '')
      if (!pressable) return undefined
      const { action } = entry.props as PropsOf<'button'>
      const interaction: Interaction = {
        type: 'action',
        screenId,
        nodeId: id,
        action,
        values: Object.fromEntries(values(snapshot.root)),
      }
      tell(hosts, interaction)
      return interaction
    },

    onInteraction(listener) {
      hosts.add(listener)
      return () => void hosts.delete(listener)
    },

    getSnapshot: () => snapshot,

    getNode: (id) => entries.get(id)?.node,

    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
