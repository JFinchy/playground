import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { turboRuns } from '../../../e2e/test-groups'
import { refusal } from '../src/harnesses'

test('the bench refuses a renderer it cannot measure as it measures the others', () => {
  assert.equal(refusal(['react', 'vanilla', 'solid', 'svelte']), undefined)
  for (const name of ['leptos', 'phoenix']) assert.match(refusal(['react', name]) ?? '', new RegExp(`${name}.*not comparable`, 'is'))
})

test('the bench script stops before building anything for such a renderer', async () => {
  const source = await readFile(fileURLToPath(new URL('./bench.ts', import.meta.url)), 'utf8')
  assert.ok(source.indexOf('refusal(') > 0 && source.indexOf('refusal(') < source.indexOf('await build('))
})

test("this lab's tests against the real harnesses run with the other toolchain tests, and only there", async () => {
  const lab = (runs: Awaited<ReturnType<typeof turboRuns>>) =>
    runs.filter((run) => run.names.includes('gen-ui-lab')).map((run) => run.task)
  assert.deepEqual(lab(await turboRuns(['node', 'browser'])), ['test'])
  assert.deepEqual(lab(await turboRuns(['native'])), ['test:native'])
  assert.deepEqual(lab(await turboRuns(['node', 'browser', 'native'])), ['test', 'test:native'])
})
