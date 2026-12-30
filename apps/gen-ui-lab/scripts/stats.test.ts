import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cls, order, percentile, range, verdict } from './stats'

test('CLS is the worst session window, not the sum of all shifts', () => {
  const shifts = [
    { startTime: 100, value: 0.1 },
    { startTime: 600, value: 0.05 }, // same window: within 1 s of the last
    { startTime: 2000, value: 0.02 }, // a new window
  ]
  assert.equal(cls(shifts).toFixed(3), '0.150')
  assert.equal(cls([]), 0)
})

test('a session window closes after 5 s even while shifts keep coming', () => {
  const shifts = Array.from({ length: 8 }, (_, i) => ({ startTime: i * 900, value: 0.01 }))
  // 0 to 4500 ms is six shifts; 5400 starts the next window.
  assert.equal(cls(shifts).toFixed(3), '0.060')
})

test('a range is the smallest, middle and largest of the rounds', () => {
  assert.deepEqual(range([5, 1, 3]), { min: 1, median: 3, max: 5 })
  assert.deepEqual(range([4, 1, 3, 2]), { min: 1, median: 2.5, max: 4 })
})

test('a percentile is taken by nearest rank', () => {
  assert.equal(percentile([10, 20, 30, 40], 0.5), 20)
  assert.equal(percentile([10, 20, 30, 40], 0.95), 40)
})

test('a renderer is called lower than another only when their ranges do not overlap', () => {
  assert.equal(verdict({ react: [10, 12], vanilla: [13, 15] }), 'react < vanilla')
  assert.equal(verdict({ react: [20, 22], vanilla: [13, 15], solid: [10, 12], svelte: [14, 21] }), 'vanilla < react; solid < react, vanilla, svelte')
  assert.equal(verdict({ react: [10, 13], vanilla: [13, 15] }), 'no difference shown (ranges overlap)')
  assert.equal(verdict({ react: [0, 0], vanilla: [0, 0] }), 'no difference shown (ranges overlap)')
  assert.equal(verdict({ react: [], vanilla: [1] }), 'not measured')
})

test('over as many rounds as renderers, each runs once in each place and once after each other one', () => {
  const names = ['a', 'b', 'c', 'd']
  const rounds = names.map((_, round) => order(names, round))
  for (const [place] of names.entries()) assert.deepEqual(rounds.map((round) => round[place]).sort(), names)
  const followed = rounds.flatMap((round) => round.slice(1).map((name, i) => `${round[i]}${name}`))
  assert.equal(new Set(followed).size, 12)
  // Two renderers simply take turns.
  assert.deepEqual([0, 1, 2].map((round) => order(['a', 'b'], round)), [['a', 'b'], ['b', 'a'], ['a', 'b']])
})
