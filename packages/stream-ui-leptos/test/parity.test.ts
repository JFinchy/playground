/**
 * The Rust store against the TypeScript one: the same calls on both, then every update, every
 * interaction, the whole snapshot and every diagnostic message must be equal.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createStreamUi, formatCell, formatPrice, type Interaction } from '@techstore/stream-ui'
import { cases, numbers, type Case } from './cases'

/** A Rust string holds no lone surrogate: the port reads one as U+FFFD. Its only difference. */
const wellFormed = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_, v: unknown) => (typeof v === 'string' ? v.toWellFormed() : v)))

function typescript({ steps }: Case) {
  const ui = createStreamUi()
  const heard: Interaction[] = []
  ui.onInteraction((interaction) => heard.push(interaction))
  const log = steps.map((step) => {
    if ('push' in step) return ui.push(step.push)
    if ('end' in step) return ui.end(step.end)
    if ('reopen' in step) return ui.reopen()
    if ('setValue' in step) return ui.setValue(...step.setValue)
    return ui.press(step.press) ?? null
  })
  return wellFormed({ log, heard, snapshot: ui.getSnapshot() })
}

const input = { cases: cases(), numbers: numbers().map(String) }

const run = spawnSync('cargo', ['run', '--quiet', '--locked', '--example', 'replay'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  input: JSON.stringify(input),
  encoding: 'utf8',
  maxBuffer: 1 << 30,
})
if (run.status !== 0) throw new Error(`the Rust replay failed:\n${run.stderr ?? run.error}`)
const rust = JSON.parse(run.stdout) as { cases: unknown[]; numbers: unknown[] }

test(`${input.cases.length} cases: both stores say and hold the same`, () => {
  assert.equal(rust.cases.length, input.cases.length)
  for (const [i, one] of input.cases.entries()) assert.deepStrictEqual(rust.cases[i], typescript(one), one.name)
})

test('the cases reach every diagnostic and status', () => {
  const seen = new Set<string>()
  for (const result of rust.cases as { snapshot: { status: string; diagnostics: { code: string }[] } }[]) {
    seen.add(result.snapshot.status)
    for (const { code } of result.snapshot.diagnostics) seen.add(code)
  }
  const wanted = [
    'streaming', 'done', 'failed', 'cancelled', 'truncated', 'invalid-json', 'not-an-object', 'unknown-op', 'invalid-id', 'unknown-id',
    'duplicate-id', 'unknown-parent', 'unknown-type', 'unknown-prop', 'invalid-prop', 'limit', 'closed', 'unsupported-version', 'screen-mismatch',
  ]
  assert.deepEqual(wanted.filter((code) => !seen.has(code)), [])
})

test(`${input.numbers.length} numbers are formatted alike`, () => {
  const expected = numbers().map((n) => [formatCell(n), formatPrice(n, 'USD'), formatPrice(n, 'EUR')])
  assert.deepStrictEqual(rust.numbers, expected)
})
