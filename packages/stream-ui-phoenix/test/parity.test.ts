/**
 * The Elixir store against the TypeScript one: the same calls on both, then every update, every
 * interaction, the whole snapshot and every diagnostic message must be equal.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createStreamUi, formatCell, formatPrice, type Interaction } from '@techstore/stream-ui'
// The fixtures, the hostile lines, every cap and the seeded nonsense that the Rust port is held
// to. Shared rather than copied, so that the two ports cannot drift apart.
import { cases, numbers, type Case } from '../../stream-ui-leptos/test/cases'
import { elixirCases } from './cases'

/** An Elixir string here holds no lone surrogate: the port reads one as U+FFFD. */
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

const all = [...cases(), ...elixirCases()]
const input = { cases: all, numbers: numbers().map(String) }

const run = spawnSync('mix', ['run', '--no-start', '--no-compile', 'test_support/replay.exs'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  env: { ...process.env, MIX_ENV: 'test' },
  input: JSON.stringify(input),
  encoding: 'utf8',
  maxBuffer: 1 << 30,
})
if (run.status !== 0) throw new Error(`the Elixir replay failed:\n${run.stderr || run.error}`)
const elixir = JSON.parse(run.stdout) as { cases: unknown[]; numbers: unknown[] }

test(`${all.length} cases: both stores say and hold the same`, () => {
  assert.equal(elixir.cases.length, all.length)
  for (const [i, one] of all.entries()) assert.deepStrictEqual(elixir.cases[i], typescript(one), one.name)
})

test('the cases reach every diagnostic and status', () => {
  const seen = new Set<string>()
  for (const result of elixir.cases as { snapshot: { status: string; diagnostics: { code: string }[] } }[]) {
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
  assert.deepStrictEqual(elixir.numbers, expected)
})
