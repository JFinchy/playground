import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INITIAL, classify, type ClassifierState } from '../src/classifier'
import { extractSignals, type Extraction } from '../src/signals'
import type { TraceEvent } from '../src/types'
import { COMPACT, DETAILED, carefulRead, click, scroll, skim, view } from './traces'

const page = (events: TraceEvent[], end: number) => extractSignals(events, end)
const careful = () => page(carefulRead(DETAILED, 90), 90_000)
const skimmed = () => page(skim(DETAILED), 2_000)

/** An extraction with one hand-set signal, for exact hysteresis arithmetic. */
const evidence = (value: number): Extraction => ({
  signals: { readingDepth: { value: value / 1.2, confidence: 1, note: 'synthetic' } },
  friction: [],
  observed: true,
})

const run = (pages: Extraction[], from: ClassifierState = INITIAL) => {
  const states: string[] = []
  let current = from
  for (const extraction of pages) {
    current = classify(current, extraction).next
    states.push(current.state)
  }
  return { states, last: current }
}

test('starts balanced with no belief', () => {
  assert.deepEqual(INITIAL, { state: 'balanced', belief: 0, friction: 0, struggling: false })
})

test('a careful read leads to detailed, a skim to compact', () => {
  assert.equal(run([careful()]).last.state, 'detailed')
  assert.equal(run([skimmed()]).last.state, 'compact')
})

test('moves one state per navigation, never jumping from compact to detailed', () => {
  const { states } = run([skimmed(), skimmed(), careful(), careful(), careful()])
  assert.deepEqual(states.slice(0, 2), ['compact', 'compact'])
  assert.equal(states[2], 'balanced')
  assert.equal(states[4], 'detailed')
})

test('a page with no signals changes nothing', () => {
  const before = run([careful()]).last
  assert.deepEqual(classify(before, page([], 0)).next, before)
})

test('missing signals add neither evidence nor weight', () => {
  const only = page([view(0, DETAILED), { type: 'select', t: 100, zone: 'specs' }], 200)
  const { evidence: total, contributions } = classify(INITIAL, only)
  const present = contributions.filter((c) => c.value !== null)
  assert.equal(total, present.reduce((sum, c) => sum + c.contribution, 0))
  for (const missing of contributions.filter((c) => c.value === null)) assert.equal(missing.contribution, 0)
})

test('hysteresis: entering needs more than staying', () => {
  // 1.2 enters detailed; belief then halves to 0.6, still above the exit line.
  assert.deepEqual(run([evidence(1.2), evidence(0)]).states, ['detailed', 'detailed'])
  assert.deepEqual(run([evidence(1.2), evidence(0), evidence(0)]).states, ['detailed', 'detailed', 'balanced'])
  // The same 0.6 is not enough to get in.
  assert.equal(run([evidence(0.6)]).last.state, 'balanced')
})

test('alternating weak evidence does not flap', () => {
  const pages = Array.from({ length: 12 }, (_, i) => evidence(i % 2 ? -0.4 : 0.7))
  assert.deepEqual(new Set(run(pages).states), new Set(['balanced']))
  const detailed = run([evidence(1.2)]).last
  const held = Array.from({ length: 12 }, (_, i) => evidence(i % 2 ? 0.1 : 0.8))
  assert.deepEqual(new Set(run(held, detailed).states), new Set(['detailed']))
})

test('the same reading pace gives the same decision in either rendering', () => {
  // 40 words at 4 words/s is 10 s; 300 words is 75 s. Both are "read it all".
  const compact = run([page(carefulRead(COMPACT, 14), 14_000)])
  const detailed = run([page(carefulRead(DETAILED, 100), 100_000)])
  assert.notEqual(compact.last.state, 'compact')
  assert.notEqual(detailed.last.state, 'compact')
  // And a few seconds on the compact page is not enough to flip to detailed.
  assert.equal(run([page(carefulRead(COMPACT, 14), 14_000)]).last.state, 'balanced')
})

test('friction never escalates to detailed, and steps detailed down', () => {
  const rage = [0, 150, 300, 450].map((t) => click(t))
  const stuck = page([...carefulRead(DETAILED, 90), ...rage.map((e) => ({ ...e, t: e.t + 80_000 }))], 90_000)
  const first = classify(INITIAL, stuck).next
  assert.equal(first.struggling, true)
  assert.equal(first.state, 'balanced')

  const detailed = run([careful()]).last
  assert.equal(classify(detailed, stuck).next.state, 'balanced')
})

test('friction has its own hysteresis and fades', () => {
  const stuck = page([0, 150, 300, 450].map((t) => click(t)), 1_000)
  const calm = page([view(0, COMPACT), scroll(100, 0)], 1_000)
  let state = classify(INITIAL, stuck).next
  assert.equal(state.struggling, true)
  state = classify(state, calm).next
  assert.equal(state.struggling, true, 'one calm page is not enough')
  state = classify(state, calm).next
  assert.equal(state.struggling, false)
})

test('one weak friction signal is not struggling', () => {
  const events: TraceEvent[] = [view(0, DETAILED)]
  for (let i = 0; i < 10; i++) events.push(scroll(i * 200, i % 2 ? 600 : 0))
  assert.equal(classify(INITIAL, page(events, 3_000)).next.struggling, false)
})

test('the decision explains itself', () => {
  const { reason, contributions } = classify(INITIAL, careful())
  assert.match(reason, /balanced → detailed/)
  assert.ok(contributions.some((c) => c.name === 'readingDepth' && c.contribution > 0 && c.note))
})
