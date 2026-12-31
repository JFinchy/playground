import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractSignals } from '../src/signals'
import type { TraceEvent } from '../src/types'
import { COMPACT, DETAILED, carefulRead, click, glide, scroll, skim, view, zone } from './traces'

test('an empty trace has no signals: every one is missing, none is zero', () => {
  const { signals, friction, observed } = extractSignals([], 0)
  assert.deepEqual(signals, {})
  assert.deepEqual(friction, [])
  assert.equal(observed, false)
})

test('a careful read of expanded detail scores high reading depth', () => {
  const { signals } = extractSignals(carefulRead(DETAILED, 90), 90_000)
  assert.equal(signals.readingDepth?.value, 1)
  assert.equal(signals.readingDepth?.confidence, 1)
})

test('flicking past expanded detail scores low reading depth and fast scrolling', () => {
  const { signals } = extractSignals(skim(DETAILED), 2_000)
  assert.ok(signals.readingDepth!.value < -0.8)
  assert.ok(signals.scrollPace!.value < -0.5)
})

test('a short glance is not depth just because the rendering was expanded', () => {
  // Feedback-loop guard: the same ten seconds must not read as "detailed"
  // evidence only because more text was on screen.
  const { signals } = extractSignals([view(0, DETAILED), scroll(5_000, 0)], 10_000)
  assert.ok(signals.readingDepth!.value < 0)
})

test('tiny compact summaries carry little weight', () => {
  const { signals } = extractSignals([view(0, COMPACT), scroll(5_000, 0)], 10_000)
  assert.ok(signals.readingDepth!.confidence <= 0.25)
})

test('detail zones that never came on screen leave reading depth missing', () => {
  const { signals } = extractSignals([view(0, [zone('summary', 30), zone('specs', 90, 0)])], 10_000)
  assert.equal(signals.readingDepth, undefined)
})

test('time with the tab hidden does not count as reading', () => {
  const events: TraceEvent[] = [view(0, DETAILED), { type: 'hidden', t: 2_000 }, { type: 'visible', t: 200_000 }]
  assert.ok(extractSignals(events, 201_000).signals.readingDepth!.value < -0.8)
})

test('time after thirty idle seconds does not count as reading', () => {
  const { signals } = extractSignals([view(0, DETAILED)], 600_000)
  assert.ok(signals.readingDepth!.value < 1)
})

test('slow scrolling reads as a slow pace, too little scrolling is missing', () => {
  assert.equal(extractSignals([view(0, DETAILED), ...glide(0, 0, 1600, 20, 500)], 11_000).signals.scrollPace?.value, 1)
  assert.equal(extractSignals([view(0, DETAILED), ...glide(0, 0, 100, 4, 500)], 11_000).signals.scrollPace, undefined)
})

test('going back up to read again counts, never going back is neutral', () => {
  const back = [view(0, DETAILED), scroll(0, 0), scroll(4_000, 800), scroll(9_000, 300), scroll(14_000, 900), scroll(19_000, 500)]
  assert.ok(extractSignals(back, 20_000).signals.rereading!.value > 0)
  assert.equal(extractSignals([view(0, DETAILED), ...glide(0, 0, 1600, 8, 1000)], 9_000).signals.rereading, undefined)
})

test('scroll thrashing is friction, not rereading', () => {
  const events: TraceEvent[] = [view(0, DETAILED)]
  for (let i = 0; i < 10; i++) events.push(scroll(i * 200, i % 2 ? 600 : 0))
  const { signals, friction } = extractSignals(events, 3_000)
  assert.deepEqual(friction.map((f) => f.name), ['scrollThrash'])
  assert.equal(signals.rereading, undefined)
})

test('four quick clicks on one spot are rage clicks, but not on a stepper', () => {
  const four = (repeatable: boolean) => [0, 150, 300, 450].map((t) => click(t, { repeatable }))
  assert.deepEqual(extractSignals(four(false), 1_000).friction.map((f) => f.name), ['rageClicks'])
  assert.deepEqual(extractSignals(four(true), 1_000).friction, [])
  // Three is a triple click, which selects a paragraph.
  assert.deepEqual(extractSignals(four(false).slice(1), 1_000).friction, [])
})

test('retyping one field over and over is friction', () => {
  const lengths = [4, 0, 5, 1, 4, 0, 3]
  const events: TraceEvent[] = lengths.map((length, i) => ({ type: 'edit', t: i * 500, field: 'promo', length }))
  assert.deepEqual(extractSignals(events, 5_000).friction.map((f) => f.name), ['editChurn'])
})

test('selecting or expanding detail counts, doing so in the summary does not', () => {
  const select = (z: 'specs' | 'summary'): TraceEvent => ({ type: 'select', t: 100, zone: z })
  const expand: TraceEvent = { type: 'expand', t: 100, zone: 'fine-print' }
  assert.equal(extractSignals([select('specs')], 200).signals.selection?.value, 1)
  assert.equal(extractSignals([select('summary')], 200).signals.selection, undefined)
  assert.equal(extractSignals([expand], 200).signals.expansion?.value, 1)
})

test('buying straight away is a skim signal, buying later is neutral', () => {
  assert.equal(extractSignals([view(0, COMPACT), click(3_000, { primary: true })], 4_000).signals.quickAction?.value, -1)
  assert.equal(extractSignals([view(0, COMPACT), click(20_000, { primary: true })], 21_000).signals.quickAction, undefined)
})

test('pointer pace needs enough mouse samples; touch leaves it missing', () => {
  const move = (pointerType: string, count: number): TraceEvent[] =>
    Array.from({ length: count }, (_, i) => ({ type: 'pointer', t: i * 50, x: i * 100, y: 0, pointerType }))
  assert.equal(extractSignals(move('mouse', 20), 2_000).signals.pointerPace?.value, -1)
  assert.equal(extractSignals(move('mouse', 5), 2_000).signals.pointerPace, undefined)
  assert.equal(extractSignals(move('touch', 20), 2_000).signals.pointerPace, undefined)
})

test('scrolling back to the top to leave is neither skimming nor rereading', () => {
  const events = [view(0, DETAILED), ...glide(0, 0, 1600, 20, 500), scroll(11_000, 900), scroll(11_100, 0)]
  const { signals } = extractSignals(events, 12_000)
  assert.equal(signals.scrollPace?.value, 1)
  assert.equal(signals.rereading, undefined)
})
