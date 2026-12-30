/** What the lab does not reach: mounting late, unmounting, two mounts, and awkward update order. */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from '@playwright/test'
import { build } from 'esbuild'
import type { createStreamUi } from '@techstore/stream-ui'
import type { mountStreamUi } from '../src/index'

declare global {
  var Kit: { createStreamUi: typeof createStreamUi; mountStreamUi: typeof mountStreamUi }
}

let browser: Browser
let bundle: string

before(async () => {
  const out = await build({
    stdin: {
      contents: "export { createStreamUi } from '@techstore/stream-ui'\nexport { mountStreamUi } from './src/index'",
      resolveDir: fileURLToPath(new URL('..', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    globalName: 'Kit',
    write: false,
  })
  bundle = out.outputFiles[0]!.text
  browser = await chromium.launch()
})
after(() => browser?.close())

async function fresh(): Promise<Page> {
  const page = await browser.newPage()
  await page.setContent('<div id="a"></div><div id="b"></div>')
  // tsx names functions with a helper that a function sent to the page does not carry with it.
  await page.addScriptTag({ content: 'globalThis.__name = (value) => value' })
  await page.addScriptTag({ content: bundle })
  return page
}

test('the status is on the root, and a screen that will not finish says so until it continues', async () => {
  const page = await fresh()
  const seen = await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    const stage = document.getElementById('a')!
    ui.push('{"op":"add","id":"t","type":"text","props":{"text":"Half"}}\n')
    ui.end('failed')
    // Mounted after the failure: the note is there from the start.
    Kit.mountStreamUi(stage, ui)
    const root = stage.firstElementChild as HTMLElement
    const look = () => [root.dataset.status, ...[...root.children].map((child) => `${child.className} ${child.textContent}`)]
    const failed = look()
    ui.reopen()
    ui.push('{"op":"add","id":"u","type":"text","props":{"text":"rest"}}\n')
    const resumed = look()
    ui.end('cancelled')
    const cancelled = look()
    ui.reopen()
    ui.end()
    return { failed, resumed, cancelled, done: look() }
  })
  assert.deepEqual(seen, {
    failed: ['failed', 'sui-status This screen could not be completed.', 'sui-text Half'],
    resumed: ['streaming', 'sui-text Half', 'sui-text rest'],
    cancelled: ['cancelled', 'sui-status This screen was cancelled.', 'sui-text Half', 'sui-text rest'],
    done: ['done', 'sui-text Half', 'sui-text rest'],
  })
})

test('buttons and controls report to the store, which tells the host', async () => {
  const page = await fresh()
  await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    ui.push(
      '{"op":"screen","v":1,"id":"s1"}\n' +
        '{"op":"add","id":"b","type":"button","props":{"label":"Go","action":"go"}}\n' +
        '{"op":"add","id":"c","type":"select","props":{"label":"Size","options":["S","L"]}}\n',
    )
    ui.onInteraction((event) => (document.body.dataset.heard = (document.body.dataset.heard ?? '') + JSON.stringify(event)))
    Kit.mountStreamUi(document.getElementById('a')!, ui)
  })
  await page.getByRole('combobox', { name: 'Size' }).selectOption('L')
  await page.getByRole('button', { name: 'Go' }).click()
  assert.equal(
    await page.evaluate(() => document.body.dataset.heard),
    '{"type":"change","screenId":"s1","nodeId":"c","value":"L"}{"type":"action","screenId":"s1","nodeId":"b","action":"go","values":{"c":"L"}}',
  )
})

test('mounting after content has arrived draws it, then follows the stream', async () => {
  const page = await fresh()
  const seen = await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    ui.push('{"op":"add","id":"box","type":"layout"}\n{"op":"add","id":"t","type":"text","parent":"box","props":{"text":"early"}}\n')
    Kit.mountStreamUi(document.getElementById('a')!, ui)
    const before = document.getElementById('a')!.textContent
    ui.push('{"op":"append","id":"t","prop":"text","value":" and late"}\n')
    return [before, document.getElementById('a')!.textContent]
  })
  assert.deepEqual(seen, ['early', 'early and late'])
})

test('unmounting removes what was drawn and stops listening', async () => {
  const page = await fresh()
  const html = await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    const unmount = Kit.mountStreamUi(document.getElementById('a')!, ui)
    unmount()
    ui.push('{"op":"add","id":"t","type":"text","props":{"text":"unseen"}}\n')
    return document.getElementById('a')!.innerHTML
  })
  assert.equal(html, '')
})

test('a node replaced within one chunk gets a new element at the end, a changed variant keeps its place', async () => {
  const page = await fresh()
  const seen = await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    const stage = document.getElementById('a')!
    Kit.mountStreamUi(stage, ui)
    const add = (id: string) => `{"op":"add","id":"${id}","type":"text","props":{"text":"${id}"}}\n`
    ui.push(add('one') + add('two') + add('three'))
    ui.push('{"op":"remove","id":"one"}\n' + add('one') + '{"op":"set","id":"two","props":{"variant":"heading"}}\n')
    return [...stage.firstElementChild!.children].map((child) => `${child.tagName} ${child.textContent}`)
  })
  assert.deepEqual(seen, ['H2 two', 'P three', 'P one'])
})

test('two mounts on one page give their controls different ids', async () => {
  const page = await fresh()
  const ids = await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    ui.push('{"op":"add","id":"s","type":"slider","props":{"label":"Level"}}\n')
    Kit.mountStreamUi(document.getElementById('a')!, ui)
    Kit.mountStreamUi(document.getElementById('b')!, ui)
    return [...document.querySelectorAll('input')].map((input) => input.id)
  })
  assert.equal(new Set(ids).size, 2)
  for (const id of await page.getByRole('slider', { name: 'Level' }).all()) assert.ok(await id.isVisible())
})

test('a subscriber that pushes while being told does not confuse the renderer', async () => {
  const page = await fresh()
  const text = await page.evaluate(() => {
    const ui = Kit.createStreamUi()
    // Subscribed first, so it runs before the renderer and removes what the renderer is about to add.
    ui.subscribe((update) => {
      if (update.added.includes('gone')) ui.push('{"op":"remove","id":"gone"}\n{"op":"add","id":"kept","type":"text","props":{"text":"kept"}}\n')
    })
    const stage = document.getElementById('a')!
    Kit.mountStreamUi(stage, ui)
    ui.push('{"op":"add","id":"gone","type":"text","props":{"text":"gone"}}\n')
    return stage.textContent
  })
  assert.equal(text, 'kept')
})

test('an update writes only what changed, and a new row arrives already filled in', async () => {
  const page = await fresh()
  const seen = await page.evaluate(async () => {
    const ui = Kit.createStreamUi()
    const stage = document.getElementById('a')!
    ui.push(
      '{"op":"add","id":"p","type":"product","props":{"name":"Desk"}}\n' +
        '{"op":"add","id":"t","type":"table","props":{"columns":["a","b"],"rows":[[1,2]]}}\n' +
        '{"op":"add","id":"l","type":"list","props":{"items":["one"]}}\n',
    )
    Kit.mountStreamUi(stage, ui)
    const observer = new MutationObserver(() => {})
    observer.observe(stage, { subtree: true, childList: true, attributes: true, characterData: true })
    const after = (line: string) => {
      ui.push(line + '\n')
      return observer.takeRecords().map((r) => `${r.type} ${r.attributeName ?? (r.addedNodes[0] as Element)?.nodeName ?? ''}`)
    }
    return {
      // Nothing about the card's empty parts changes when its button label does.
      relabel: after('{"op":"set","id":"p","props":{"buttonLabel":"Buy"}}'),
      row: after('{"op":"append","id":"t","prop":"rows","value":[[3,4]]}'),
      item: after('{"op":"append","id":"l","prop":"items","value":["two"]}'),
    }
  })
  assert.deepEqual(seen, { relabel: ['characterData '], row: ['childList TR'], item: ['childList LI'] })
})
