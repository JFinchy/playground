// Turns one page's event trace into signals. Pure: same trace, same answer.
//
// A signal value is in [-1, 1]: positive means "wants detail", negative means "skimming".
// A signal that could not be observed is absent from the result. It is never zero.
import { DETAIL_KINDS, type TraceEvent, type ZoneKind, type ZoneView } from './types'

export type SignalName =
  | 'readingDepth'
  | 'scrollPace'
  | 'rereading'
  | 'selection'
  | 'expansion'
  | 'quickAction'
  | 'pointerPace'

export type Signal = { value: number; confidence: number; note: string }

export type FrictionName = 'rageClicks' | 'scrollThrash' | 'editChurn'

export type Friction = { name: FrictionName; note: string }

export type Extraction = {
  signals: Partial<Record<SignalName, Signal>>
  friction: Friction[]
  /** False only for an empty trace: there was no page to learn from. */
  observed: boolean
}

const WORDS_PER_SECOND = 4
const IDLE_MS = 30_000
const MIN_OBSERVED_MS = 1_500
const FULL_CONFIDENCE_WORDS = 80
const QUICK_ACTION_MS = 8_000
const BIN_MS = 500
/** Viewport heights per bin above which scrolling is skimming (1.2 per second). */
const FAST_PER_BIN = 0.6
const RAGE_COUNT = 4
const RAGE_MS = 1_000
const RAGE_RADIUS = 40
const THRASH_TURNS = 4
const THRASH_MS = 3_000

const clamp = (n: number) => Math.max(-1, Math.min(1, n))

type Scroll = Extract<TraceEvent, { type: 'scroll' }>
type Click = Extract<TraceEvent, { type: 'click' }>

export function extractSignals(trace: readonly TraceEvent[], end: number): Extraction {
  const events = [...trace].sort((a, b) => a.t - b.t)
  const signals: Extraction['signals'] = {}
  const friction: Friction[] = []
  if (events.length === 0) return { signals, friction, observed: false }

  const start = events[0].t
  const scrolls = events.filter((e): e is Scroll => e.type === 'scroll')
  const clicks = events.filter((e): e is Click => e.type === 'click')

  const depth = readingDepth(events, end)
  if (depth) signals.readingDepth = depth

  const { fastShare, distance, rereads, thrashed } = scrolling(scrolls)
  if (distance >= 0.5) {
    signals.scrollPace = {
      value: clamp((0.5 - fastShare) * 2),
      confidence: 1,
      note: `${Math.round(fastShare * 100)}% of ${distance.toFixed(1)} screens scrolled fast`,
    }
  }
  if (thrashed) {
    friction.push({ name: 'scrollThrash', note: 'scrolled up and down repeatedly' })
  } else if (rereads > 0) {
    signals.rereading = { value: Math.min(1, rereads / 2), confidence: 1, note: `went back up ${rereads}×` }
  }

  if (events.some((e) => e.type === 'select' && e.zone && DETAIL_KINDS.has(e.zone))) {
    signals.selection = { value: 1, confidence: 1, note: 'selected text in a detail zone' }
  }
  if (events.some((e) => e.type === 'expand' && e.zone && DETAIL_KINDS.has(e.zone))) {
    signals.expansion = { value: 1, confidence: 1, note: 'opened more detail' }
  }

  const primary = clicks.find((c) => c.primary)
  if (primary && primary.t - start <= QUICK_ACTION_MS) {
    signals.quickAction = {
      value: -1,
      confidence: 1,
      note: `used the main action after ${((primary.t - start) / 1000).toFixed(1)} s`,
    }
  }

  const speed = pointerSpeed(events)
  if (speed !== null) {
    signals.pointerPace = {
      value: clamp((600 - speed) / 400),
      confidence: 1,
      note: `median mouse speed ${Math.round(speed)} px/s`,
    }
  }

  if (raged(clicks)) friction.push({ name: 'rageClicks', note: `${RAGE_COUNT} quick clicks on one spot` })
  if (churned(events)) friction.push({ name: 'editChurn', note: 'retyped one field repeatedly' })

  return { signals, friction, observed: true }
}

/**
 * How much of the on-screen detail there was time to read. Reading time is split between
 * visible zones by their word counts, and compared with each zone's own length, so that
 * showing more text does not by itself count as reading more.
 */
function readingDepth(events: TraceEvent[], end: number): Signal | undefined {
  let zones: ZoneView[] = []
  let hidden = false
  let clock = events[0].t
  let active = clock
  let observedMs = 0
  const read = new Map<string, { kind: ZoneKind; words: number; ms: number; seen: boolean }>()

  const advance = (to: number) => {
    const ms = hidden ? 0 : Math.max(0, Math.min(to, active + IDLE_MS) - clock)
    clock = to
    const total = zones.reduce((sum, z) => sum + z.words * z.visible, 0)
    if (ms === 0 || total === 0) return
    observedMs += ms
    for (const z of zones) read.get(z.id)!.ms += (ms * z.words * z.visible) / total
  }

  for (const event of events) {
    advance(event.t)
    if (event.type === 'view') {
      zones = event.zones
      for (const z of zones) {
        const seen = read.get(z.id) ?? { kind: z.kind, words: 0, ms: 0, seen: false }
        seen.words = Math.max(seen.words, z.words)
        seen.seen ||= z.visible >= 0.5
        read.set(z.id, seen)
      }
    } else if (event.type === 'hidden') {
      hidden = true
    } else {
      // Anything else is the reader doing something, or coming back.
      hidden = false
      active = event.t
    }
  }
  advance(end)

  const details = [...read.values()].filter((z) => z.seen && z.words > 0 && DETAIL_KINDS.has(z.kind))
  if (details.length === 0 || observedMs < MIN_OBSERVED_MS) return undefined

  const words = details.reduce((sum, z) => sum + z.words, 0)
  const covered = details.reduce(
    (sum, z) => sum + z.words * Math.min(1, z.ms / 1000 / (z.words / WORDS_PER_SECOND)),
    0,
  )
  const coverage = covered / words
  return {
    value: clamp((coverage - 0.35) / 0.35),
    confidence: Math.min(1, words / FULL_CONFIDENCE_WORDS),
    note: `time to read ${Math.round(coverage * 100)}% of ${words} detail words`,
  }
}

/**
 * The trace without a final run back up to the top. That is how a reader reaches the
 * navigation to leave, and says nothing about how they read.
 */
function withoutExit(scrolls: Scroll[]): Scroll[] {
  let end = scrolls.length
  const last = scrolls[end - 1]
  if (!last || last.y > last.viewportHeight * 0.1) return scrolls
  while (end > 1 && scrolls[end - 2].y >= scrolls[end - 1].y) end--
  return scrolls.slice(0, end)
}

function scrolling(all: Scroll[]) {
  const scrolls = withoutExit(all)
  const bins = new Map<number, number>()
  let distance = 0
  let rereads = 0
  // A "leg" is movement in one direction; a turn is a leg reversing.
  let direction = 0
  let legStart = scrolls[0]?.y ?? 0
  let wentDown = false
  let wentBack = false
  const turns: number[] = []
  let thrashed = false

  for (let i = 1; i < scrolls.length; i++) {
    const { t, y, viewportHeight } = scrolls[i]
    const delta = (y - scrolls[i - 1].y) / viewportHeight
    if (delta === 0) continue
    distance += Math.abs(delta)
    const bin = Math.floor(t / BIN_MS)
    bins.set(bin, (bins.get(bin) ?? 0) + Math.abs(delta))

    const next = Math.sign(delta)
    if (next !== direction) {
      const leg = Math.abs(scrolls[i - 1].y - legStart) / viewportHeight
      if (direction !== 0 && leg >= 0.1) {
        turns.push(t)
        if (turns.length >= THRASH_TURNS && t - turns[turns.length - THRASH_TURNS] <= THRASH_MS) thrashed = true
      }
      if (direction > 0 && leg >= 0.25) wentDown = true
      if (next > 0 && wentBack) {
        rereads++
        wentBack = false
      }
      direction = next
      legStart = scrolls[i - 1].y
    }
    if (direction < 0 && wentDown && (legStart - y) / viewportHeight >= 0.25) {
      wentBack = true
      wentDown = false
    }
  }

  const fast = [...bins.values()].filter((d) => d > FAST_PER_BIN).reduce((a, b) => a + b, 0)
  return { fastShare: distance === 0 ? 0 : fast / distance, distance, rereads, thrashed }
}

/** Median mouse speed in px/s, or null without enough mouse movement (touch, keyboard). */
function pointerSpeed(events: TraceEvent[]): number | null {
  const moves = events.filter(
    (e): e is Extract<TraceEvent, { type: 'pointer' }> => e.type === 'pointer' && e.pointerType === 'mouse',
  )
  const speeds: number[] = []
  for (let i = 1; i < moves.length; i++) {
    const ms = moves[i].t - moves[i - 1].t
    // A longer gap is a pause, not a slow movement.
    if (ms <= 0 || ms > 100) continue
    speeds.push((Math.hypot(moves[i].x - moves[i - 1].x, moves[i].y - moves[i - 1].y) / ms) * 1000)
  }
  if (speeds.length < 10) return null
  return speeds.sort((a, b) => a - b)[Math.floor(speeds.length / 2)]
}

function raged(clicks: Click[]): boolean {
  const candidates = clicks.filter((c) => !c.repeatable)
  return candidates.some((first, i) => {
    const near = candidates
      .slice(i)
      .filter((c) => c.t - first.t <= RAGE_MS && Math.hypot(c.x - first.x, c.y - first.y) <= RAGE_RADIUS)
    return near.length >= RAGE_COUNT
  })
}

/** True when one field's text has been grown and then cut back three times. */
function churned(events: TraceEvent[]): boolean {
  const fields = new Map<string, { length: number; falling: boolean; cuts: number }>()
  for (const event of events) {
    if (event.type !== 'edit') continue
    const field = fields.get(event.field) ?? { length: 0, falling: false, cuts: 0 }
    if (event.length < field.length && !field.falling) field.cuts++
    if (event.length !== field.length) field.falling = event.length < field.length
    field.length = event.length
    fields.set(event.field, field)
    if (field.cuts >= 3) return true
  }
  return false
}
