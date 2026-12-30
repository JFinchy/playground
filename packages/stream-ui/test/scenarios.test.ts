/** `fixtures/scenarios.json`: what a port replays to check all that a recording cannot say. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createStreamUi, type EndStatus, type Interaction } from '../src/index'

type Step =
  | { push: string }
  | { end: EndStatus }
  | { reopen: true }
  | { setValue: [string, number | string] }
  | { press: string }

const read = <T>(path: string) => JSON.parse(readFileSync(new URL(`../fixtures/${path}`, import.meta.url), 'utf8')) as T
const { scenarios } = read<{ scenarios: { name: string; steps: Step[] }[] }>('scenarios.json')
const expected = read<Record<string, { status: string; diagnostics: [number, string][]; interactions: Interaction[] }>>('expected/scenarios.json')

for (const { name, steps } of scenarios) {
  test(`scenario: ${name}`, () => {
    const ui = createStreamUi()
    const interactions: Interaction[] = []
    ui.onInteraction((interaction) => interactions.push(interaction))
    for (const step of steps) {
      if ('push' in step) ui.push(step.push)
      else if ('end' in step) ui.end(step.end)
      else if ('reopen' in step) ui.reopen()
      else if ('setValue' in step) ui.setValue(...step.setValue)
      else ui.press(step.press)
    }
    const { status, screenId, diagnostics, root } = ui.getSnapshot()
    const actual = { status, screenId, diagnostics: diagnostics.map((d) => [d.line, d.code]), root, interactions }
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected[name])
  })
}

test('the scenarios reach every ended status, every new diagnostic and both interactions', () => {
  const all = Object.values(expected)
  assert.equal(all.length, scenarios.length)
  const seen = new Set(all.flatMap((e) => [e.status, ...e.diagnostics.map(([, code]) => code), ...e.interactions.map((i) => i.type)]))
  for (const wanted of ['done', 'failed', 'cancelled', 'truncated', 'closed', 'unsupported-version', 'screen-mismatch', 'change', 'action']) {
    assert.ok(seen.has(wanted), wanted)
  }
})
