/** The React renderer's markup, without a browser. Its behaviour is tested in apps/gen-ui-lab. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStreamUi } from '@techstore/stream-ui'
import { renderToStaticMarkup } from 'react-dom/server'
import { StreamUiView } from '../src/index'

const markup = (...ops: object[]) => {
  const ui = createStreamUi()
  for (const op of ops) ui.push(JSON.stringify(op) + '\n')
  return renderToStaticMarkup(<StreamUiView ui={ui} />)
}

test('renders on the server what the stream has said so far', () => {
  const html = markup({ op: 'add', id: 't', type: 'text', props: { text: 'Hello', variant: 'heading' } })
  assert.equal(html, '<div class="sui sui-root"><h2 class="sui-text" data-variant="heading" data-tone="default">Hello</h2></div>')
})

test('strings are text, never markup', () => {
  const html = markup({ op: 'add', id: 't', type: 'text', props: { text: '<img src=x onerror=alert(1)>' } })
  assert.ok(!html.includes('<img'), html)
})

test('a control is labelled even when the stream gives it no label', () => {
  const html = markup({ op: 'add', id: 's', type: 'slider' }, { op: 'add', id: 'c', type: 'select' })
  assert.match(html, /<input[^>]*aria-label="Value"/)
  assert.match(html, /<select[^>]*aria-label="Select…"/)
})
