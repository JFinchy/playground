/** The framing rules that a transport adapter shares with the store. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLineSplitter, exceeds, LIMITS } from '../src/index'

function split(chunks: string[]) {
  const splitter = createLineSplitter()
  return [...chunks.flatMap((chunk) => splitter.push(chunk)), ...splitter.end()]
}

test('lines are split on \\n only, however the text is chunked', () => {
  const text = 'a\nb\r\n\nc'
  const expected = ['a', 'b\r', '', 'c']
  assert.deepEqual(split([text]), expected)
  assert.deepEqual(split([...text]), expected)
  assert.deepEqual(split(['a\n']), ['a'])
  assert.deepEqual(split([]), [])
})

test('a byte order mark is removed from the first line only', () => {
  assert.deepEqual(split(['\uFEFF', 'a\n\uFEFFb\n']), ['a', '\uFEFFb'])
})

test('the cap counts code points, and a byte order mark does not count', () => {
  assert.equal(exceeds('😀'.repeat(3), 3), false)
  assert.equal(exceeds('😀'.repeat(4), 3), true)
  const full = '😀'.repeat(LIMITS.line)
  assert.deepEqual(split(['\uFEFF' + full + '\n']), [full])
  assert.deepEqual(split([full + 'x\nok\n']), [null, 'ok'])
})

test('a line far over the cap arriving in pieces is given as null', () => {
  const piece = 'z'.repeat(LIMITS.line)
  assert.deepEqual(split([piece, piece, piece, '\nok']), [null, 'ok'])
  assert.deepEqual(split([piece, piece, piece]), [null])
})
