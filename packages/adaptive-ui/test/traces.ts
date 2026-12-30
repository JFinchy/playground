// Synthetic event traces. Times are milliseconds from page load.
import type { TraceEvent, ZoneView } from '../src/types'

export const VIEWPORT = 800

export const zone = (
  kind: ZoneView['kind'],
  words: number,
  visible = 1,
  id: string = kind,
): ZoneView => ({ id, kind, words, visible })

/** What the compact rendering shows: short detail zones. */
export const COMPACT = [zone('summary', 30), zone('specs', 12), zone('price-breakdown', 8)]

/** The same content fully expanded. */
export const DETAILED = [
  zone('summary', 30),
  zone('specs', 90),
  zone('price-breakdown', 60),
  zone('fine-print', 120),
]

export const view = (t: number, zones: ZoneView[]): TraceEvent => ({ type: 'view', t, zones })

export const scroll = (t: number, y: number): TraceEvent => ({
  type: 'scroll',
  t,
  y,
  viewportHeight: VIEWPORT,
})

/** Scrolls from `from` to `to` in `steps` samples, `every` ms apart. */
export const glide = (
  start: number,
  from: number,
  to: number,
  steps: number,
  every: number,
): TraceEvent[] =>
  Array.from({ length: steps + 1 }, (_, i) => scroll(start + i * every, from + ((to - from) * i) / steps))

export const click = (t: number, extra: { primary?: boolean; repeatable?: boolean; x?: number; y?: number } = {}): TraceEvent => ({
  type: 'click',
  t,
  x: extra.x ?? 100,
  y: extra.y ?? 100,
  primary: extra.primary,
  repeatable: extra.repeatable,
})

/** Someone who reads: `seconds` on the page, scrolling gently now and then. */
export function carefulRead(zones: ZoneView[], seconds: number): TraceEvent[] {
  const events: TraceEvent[] = [view(0, zones), scroll(0, 0)]
  for (let s = 5, y = 0; s < seconds; s += 5) {
    events.push(scroll(s * 1000, y), scroll(s * 1000 + 400, (y += 200)))
  }
  return events
}

/** Someone who flicks to the bottom and leaves after about two seconds. */
export function skim(zones: ZoneView[]): TraceEvent[] {
  return [view(0, zones), ...glide(200, 0, 2400, 12, 100)]
}
