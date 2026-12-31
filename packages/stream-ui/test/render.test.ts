/** The parts of the renderer contract that are shared by implementations: formatting and styling. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { COMPONENTS, createStreamUi, formatCell, formatPrice, formatStatus, type Update } from '../src/index'
import { add, wire } from './helpers'

test('cells print whole numbers without a decimal point, booleans as words, null as nothing', () => {
  assert.deepEqual([3, 3.0, 26.5, -0.4, true, false, null, '', '3.2%'].map(formatCell), ['3', '3', '26.5', '-0.4', 'Yes', 'No', '', '', '3.2%'])
})

test('a price has two decimals, a dollar sign for USD and the code otherwise', () => {
  assert.equal(formatPrice(12.5, 'USD'), '$12.50')
  assert.equal(formatPrice(45, 'USD'), '$45.00')
  assert.equal(formatPrice(12.5, 'EUR'), 'EUR 12.50')
})

test('only a screen that will not finish has a note', () => {
  assert.deepEqual((['streaming', 'done', 'failed', 'cancelled', 'truncated'] as const).map(formatStatus), [
    '',
    '',
    'This screen could not be completed.',
    'This screen was cancelled.',
    'This screen was cut off before it finished.',
  ])
})

test('the shared stylesheet styles every component, so no renderer draws one unstyled', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  for (const type of [...Object.keys(COMPONENTS), 'status']) assert.match(css, new RegExp(`\\.sui-${type}\\b`), `no rule for ${type}`)
})

test('an update can name a node that an earlier subscriber has already had removed', () => {
  const ui = createStreamUi()
  ui.subscribe((update) => {
    if (update.added.includes('a')) ui.push(wire({ op: 'remove', id: 'a' }))
  })
  const seen: [Update, boolean][] = []
  ui.subscribe((update) => seen.push([update, ui.getNode('a') !== undefined]))
  ui.push(wire(add('a', 'text')))
  assert.deepEqual(seen.map(([update, present]) => [update.added, update.removed, present]), [
    [['a'], [], false],
    [[], ['a'], false],
  ])
})
