// Turns DOM events into trace events. Listens only, and never changes the page.
// Records no text: zone word counts, selection and typing are kept as numbers and kinds.
import type { TraceEvent, ZoneKind, ZoneView } from './types'

const KINDS: ReadonlySet<string> = new Set<ZoneKind>([
  'summary',
  'media',
  'specs',
  'price-breakdown',
  'fine-print',
])
const SAMPLE_MS = 500
const POINTER_MS = 50
/** A page left open cannot grow the trace without limit. */
const MAX_EVENTS = 20_000

export type Collector = {
  /** The trace so far, including what is on screen right now. */
  trace(): readonly TraceEvent[]
  /** Forgets the trace and starts again for a new page. */
  reset(): void
  stop(): void
}

export function collect(root: Element): Collector {
  const doc = root.ownerDocument
  const win = doc.defaultView!
  const now = () => win.performance.now()
  const ids = new WeakMap<Element, string>()
  let nextId = 0
  let events: TraceEvent[] = []
  let lastView = ''
  let lastPointer = 0
  let selected = new Set<ZoneKind>()
  let started = false
  let pending = 0

  const push = (event: TraceEvent) => {
    if (events.length < MAX_EVENTS) events.push(event)
  }

  /** The element an event is about, or null for the readout and other ignored parts. */
  const element = (target: EventTarget | Node | null): Element | null => {
    const node = target as Node | null
    const el = node && node.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null)
    return el && !el.closest('[data-aui-ignore]') ? el : null
  }

  const zoneOf = (el: Element): ZoneKind | null => {
    const kind = el.closest('[data-aui-zone]')?.getAttribute('data-aui-zone')
    return kind && KINDS.has(kind) ? (kind as ZoneKind) : null
  }

  const scrolled = () => push({ type: 'scroll', t: now(), y: win.scrollY, viewportHeight: win.innerHeight })

  const sample = () => {
    const zones: ZoneView[] = []
    for (const el of root.querySelectorAll<HTMLElement>('[data-aui-zone]')) {
      const kind = el.getAttribute('data-aui-zone')!
      if (!KINDS.has(kind)) continue
      let id = ids.get(el)
      if (!id) ids.set(el, (id = `${kind}-${++nextId}`))
      const box = el.getBoundingClientRect()
      const onScreen = Math.min(box.bottom, win.innerHeight) - Math.max(box.top, 0)
      const visible = box.height > 0 ? onScreen / Math.min(box.height, win.innerHeight) : 0
      zones.push({
        id,
        kind: kind as ZoneKind,
        words: el.innerText.split(/\s+/).filter(Boolean).length,
        visible: Math.round(Math.max(0, Math.min(1, visible)) * 10) / 10,
      })
    }
    if (!started) {
      started = true
      scrolled()
      if (doc.visibilityState === 'hidden') push({ type: 'hidden', t: now() })
    }
    const key = JSON.stringify(zones)
    if (key === lastView) return
    lastView = key
    push({ type: 'view', t: now(), zones })
  }

  const listeners: [EventTarget, string, (event: Event) => void][] = [
    [win, 'scroll', scrolled],
    [
      doc,
      'pointermove',
      (event) => {
        const e = event as PointerEvent
        const t = now()
        if (t - lastPointer < POINTER_MS || !element(e.target)) return
        lastPointer = t
        push({ type: 'pointer', t, x: e.clientX, y: e.clientY, pointerType: e.pointerType })
      },
    ],
    [
      doc,
      'click',
      (event) => {
        const e = event as MouseEvent
        const el = element(e.target)
        if (!el) return
        push({
          type: 'click',
          t: now(),
          x: e.clientX,
          y: e.clientY,
          primary: el.closest('[data-aui-action="primary"]') !== null,
          // detail is 0 for keyboard activation, which has no position to repeat on.
          repeatable: e.detail === 0 || el.closest('[data-aui-repeatable]') !== null,
        })
        // Read before the default action runs: a closed disclosure is about to open.
        const summary = el.closest('summary')
        const opening = summary
          ? !(summary.parentElement as HTMLDetailsElement).open
          : el.closest('[aria-expanded="false"]') !== null
        if (opening) push({ type: 'expand', t: now(), zone: zoneOf(el) })
      },
    ],
    [doc, 'keydown', (event) => void (element(event.target) && push({ type: 'key', t: now() }))],
    [
      doc,
      'selectionchange',
      () => {
        const selection = doc.getSelection()
        if (!selection || selection.isCollapsed) return
        const el = element(selection.anchorNode)
        const zone = el && zoneOf(el)
        if (!zone || selected.has(zone)) return
        selected.add(zone)
        push({ type: 'select', t: now(), zone })
      },
    ],
    [
      doc,
      'input',
      (event) => {
        const el = element(event.target) as HTMLInputElement | null
        if (!el || el.type === 'password' || typeof el.value !== 'string') return
        push({ type: 'edit', t: now(), field: el.id || el.name || el.tagName, length: el.value.length })
      },
    ],
    [doc, 'visibilitychange', () => push({ type: doc.visibilityState === 'hidden' ? 'hidden' : 'visible', t: now() })],
  ]
  // Capture, so a page that stops propagation does not hide what the reader did.
  for (const [target, type, listener] of listeners) {
    target.addEventListener(type, listener, { capture: target === doc, passive: true })
  }

  // The first sample waits a turn, so the host has rendered and scrolled the new page.
  const schedule = () => {
    win.clearTimeout(pending)
    pending = win.setTimeout(sample, 0)
  }
  schedule()
  const interval = win.setInterval(sample, SAMPLE_MS)

  return {
    trace: () => {
      if (started) sample()
      return events
    },
    reset: () => {
      events = []
      lastView = ''
      selected = new Set()
      started = false
      schedule()
    },
    stop: () => {
      win.clearTimeout(pending)
      win.clearInterval(interval)
      for (const [target, type, listener] of listeners) {
        target.removeEventListener(type, listener, { capture: target === doc })
      }
      events = []
    },
  }
}
