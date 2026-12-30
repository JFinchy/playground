import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cls, percentile, range, verdict } from './stats'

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

test('a difference is called only when the ranges do not overlap', () => {
  assert.equal(verdict({ react: [10, 12], vanilla: [13, 15] }), 'react lower')
  assert.equal(verdict({ react: [13, 15], vanilla: [10, 12] }), 'vanilla lower')
  assert.equal(verdict({ react: [10, 13], vanilla: [13, 15] }), 'no difference shown (ranges overlap)')
  assert.equal(verdict({ react: [0, 0], vanilla: [0, 0] }), 'no difference shown (ranges overlap)')
  assert.equal(verdict({ react: [], vanilla: [1] }), 'not measured')
})
