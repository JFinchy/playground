/**
 * The renderer contract in a real browser, for renderers that need a compiler. The behaviour
 * that all renderers must share is also compared side by side in apps/gen-ui-lab; this covers
 * what the lab does not reach: mounting late, unmounting, two mounts, awkward update order and
 * how little an update may rewrite.
 *
 * A renderer's `test/kit.ts` exports `createStreamUi` and its `mountStreamUi`.
 */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from '@playwright/test'
import { build, type PluginOption } from 'vite'
import type { createStreamUi, StreamUi } from '../src/index'

declare global {
  var Kit: {
    createStreamUi: typeof createStreamUi
    mountStreamUi: (container: Element, ui: StreamUi) => () => void
  }
  /** Lets a renderer that batches its DOM writes finish them. */
  var settle: () => Promise<void>
}

export function testRendererContract({ root, plugins }: { root: string; plugins: () => PluginOption[] }): void {
  let browser: Browser
  let bundle: string
  let problems: string[] = []

  before(async () => {
    const out = await build({
      root,
      configFile: false,
      logLevel: 'warn',
      plugins: plugins(),
      define: { 'process.env.NODE_ENV': '"production"' },
      build: { write: false, minify: false, lib: { entry: 'test/kit.ts', formats: ['iife'], name: 'Kit' } },
    })
    const [{ output }] = out as { output: { code?: string }[] }[]
    bundle = output[0]!.code!
    browser = await chromium.launch()
  })
  after(() => browser?.close())

  async function fresh(): Promise<Page> {
    const page = await browser.newPage()
    problems = []
    page.on('pageerror', (error) => problems.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
    })
    await page.setContent('<div id="a"></div><div id="b"></div>')
    // tsx names functions with a helper that a function sent to the page does not carry with it.
    await page.addScriptTag({ content: 'globalThis.__name = (value) => value' })
    await page.addScriptTag({ content: 'globalThis.settle = () => new Promise((done) => setTimeout(done))' })
    await page.addScriptTag({ content: bundle })
    return page
  }

  /** Every test also fails on an uncaught error or a console warning. */
  const check = (name: string, body: (page: Page) => Promise<void>) =>
    test(name, async () => {
      const page = await fresh()
      await body(page)
      assert.deepEqual(problems, [])
      await page.close()
    })

  check('the status is on the root, and a screen that will not finish says so until it continues', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const stage = document.getElementById('a')!
      ui.push('{"op":"add","id":"t","type":"text","props":{"text":"Half"}}\n')
      ui.end('failed')
      // Mounted after the failure: the note is there from the start.
      Kit.mountStreamUi(stage, ui)
      const look = async () => {
        await settle()
        const root = stage.querySelector<HTMLElement>('.sui-root')!
        return [root.dataset.status, ...Array.from(root.children, (child) => `${child.className} ${child.textContent}`)]
      }
      const failed = await look()
      ui.reopen()
      ui.push('{"op":"add","id":"u","type":"text","props":{"text":"rest"}}\n')
      const resumed = await look()
      ui.end('cancelled')
      const cancelled = await look()
      ui.reopen()
      ui.end()
      return { failed, resumed, cancelled, done: await look() }
    })
    assert.deepEqual(seen, {
      failed: ['failed', 'sui-status This screen could not be completed.', 'sui-text Half'],
      resumed: ['streaming', 'sui-text Half', 'sui-text rest'],
      cancelled: ['cancelled', 'sui-status This screen was cancelled.', 'sui-text Half', 'sui-text rest'],
      done: ['done', 'sui-text Half', 'sui-text rest'],
    })
  })

  check('buttons and controls report to the store, which tells the host', async (page) => {
    await page.evaluate(() => {
      const ui = Kit.createStreamUi()
      ui.push(
        '{"op":"screen","v":1,"id":"s1"}\n' +
          '{"op":"add","id":"b","type":"button","props":{"label":"Go","action":"go"}}\n' +
          '{"op":"add","id":"c","type":"select","props":{"label":"Size","options":["S","L"]}}\n' +
          '{"op":"add","id":"p","type":"product","props":{"name":"Desk","action":"buy"}}\n',
      )
      ui.onInteraction((event) => (document.body.dataset.heard = (document.body.dataset.heard ?? '') + JSON.stringify(event)))
      Kit.mountStreamUi(document.getElementById('a')!, ui)
    })
    await page.getByRole('combobox', { name: 'Size' }).selectOption('L')
    await page.getByRole('button', { name: 'Go' }).click()
    await page.getByRole('button', { name: 'Add to cart' }).click()
    assert.equal(
      await page.evaluate(() => document.body.dataset.heard),
      '{"type":"change","screenId":"s1","nodeId":"c","value":"L"}' +
        '{"type":"action","screenId":"s1","nodeId":"b","action":"go","values":{"c":"L"}}' +
        '{"type":"action","screenId":"s1","nodeId":"p","action":"buy","values":{"c":"L"}}',
    )
  })

  check('mounting after content has arrived draws it, then follows the stream', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      ui.push('{"op":"add","id":"box","type":"layout"}\n{"op":"add","id":"t","type":"text","parent":"box","props":{"text":"early"}}\n')
      Kit.mountStreamUi(document.getElementById('a')!, ui)
      await settle()
      // Markup may hold collapsible white space between elements, which is never drawn.
      const read = () => document.getElementById('a')!.textContent!.trim()
      const before = read()
      ui.push('{"op":"append","id":"t","prop":"text","value":" and late"}\n')
      await settle()
      return [before, read()]
    })
    assert.deepEqual(seen, ['early', 'early and late'])
  })

  check('unmounting removes what was drawn and stops listening', async (page) => {
    const left = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const stage = document.getElementById('a')!
      const unmount = Kit.mountStreamUi(stage, ui)
      await settle()
      unmount()
      ui.push('{"op":"add","id":"t","type":"text","props":{"text":"unseen"}}\n')
      await settle()
      return [stage.childElementCount, stage.textContent]
    })
    assert.deepEqual(left, [0, ''])
  })

  check('a node replaced within one chunk is drawn anew at the end, a changed variant keeps its place', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const stage = document.getElementById('a')!
      Kit.mountStreamUi(stage, ui)
      const add = (id: string, type = 'text', props = `{"text":"${id}"}`) => `{"op":"add","id":"${id}","type":"${type}","props":${props}}\n`
      const look = () => Array.from(stage.querySelector('.sui-root')!.children, (child) => `${child.tagName} ${child.textContent}`)
      ui.push(add('one') + add('two') + add('three'))
      await settle()
      ui.push('{"op":"remove","id":"one"}\n' + add('one') + '{"op":"set","id":"two","props":{"variant":"heading"}}\n')
      await settle()
      const same = look()
      // The same id comes back as something else: nothing of the old view may be left.
      ui.push('{"op":"remove","id":"three"}\n' + add('three', 'button', '{"label":"3"}'))
      ui.push('{"op":"remove","id":"two"}\n' + add('two', 'table', '{"rows":[[2]]}'))
      await settle()
      return { same, other: look() }
    })
    assert.deepEqual(seen, {
      same: ['H2 two', 'P three', 'P one'],
      other: ['P one', 'BUTTON 3', 'DIV 2'],
    })
  })

  check('a subscriber that pushes while being told does not confuse the renderer', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const box = '{"op":"add","id":"box","type":"layout"}\n'
      const text = (id: string, words: string) => `{"op":"add","id":"${id}","type":"text","parent":"box","props":{"text":"${words}"}}\n`
      // Subscribed first, so it runs before the renderer and changes what the renderer is told of.
      ui.subscribe(({ added }) => {
        if (added.includes('gone')) ui.push('{"op":"remove","id":"gone"}\n' + text('kept', 'kept '))
        if (added.includes('new')) ui.push('{"op":"remove","id":"old"}\n' + text('old', 'again '))
      })
      const stage = document.getElementById('a')!
      Kit.mountStreamUi(stage, ui)
      ui.push(box + text('gone', 'gone '))
      await settle()
      const first = stage.textContent!.trim()
      ui.push(text('old', 'before '))
      await settle()
      ui.push(text('new', 'new '))
      await settle()
      return [first, stage.textContent!.trim()]
    })
    assert.deepEqual(seen, ['kept', 'kept new again'])
  })

  check('two mounts on one page give their controls different ids', async (page) => {
    const ids = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      ui.push('{"op":"add","id":"s","type":"slider","props":{"label":"Level"}}\n')
      Kit.mountStreamUi(document.getElementById('a')!, ui)
      Kit.mountStreamUi(document.getElementById('b')!, ui)
      await settle()
      return Array.from(document.querySelectorAll('input'), (input) => input.id)
    })
    assert.equal(new Set(ids).size, 2)
    assert.equal((await page.getByRole('slider', { name: 'Level' }).all()).length, 2)
  })

  check('a slider shows the store’s value through every change of its range and step', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const stage = document.getElementById('a')!
      Kit.mountStreamUi(stage, ui)
      const values: string[] = []
      const look = async (line: string) => {
        if (line) ui.push(line + '\n')
        await settle()
        values.push(stage.querySelector('input')!.value)
      }
      await look('{"op":"add","id":"s","type":"slider","props":{"max":2000,"value":650,"step":100}}')
      // Off the old step grid, on the new one: the thumb moves without the value changing.
      await look('{"op":"set","id":"s","props":{"step":1}}')
      ui.setValue('s', 900)
      await look('')
      await look('{"op":"set","id":"s","props":{"max":500}}')
      await look('{"op":"set","id":"s","props":{"max":3000,"min":100}}')
      return values
    })
    assert.deepEqual(seen, ['700', '650', '900', '500', '900'])
  })

  check('a select shows the store’s value whatever order its options and value arrive in', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const stage = document.getElementById('a')!
      Kit.mountStreamUi(stage, ui)
      const values: string[] = []
      const look = async (line: string) => {
        if (line) ui.push(line + '\n')
        await settle()
        values.push(stage.querySelector('select')!.value)
      }
      await look('{"op":"add","id":"c","type":"select","props":{"value":"b"}}')
      await look('{"op":"append","id":"c","prop":"options","value":["a","b"]}')
      ui.setValue('c', 'a')
      await look('')
      await look('{"op":"set","id":"c","props":{"options":["x","b"]}}')
      await look('{"op":"set","id":"c","props":{"options":["x"]}}')
      await look('{"op":"set","id":"c","props":{"options":["x","a"]}}')
      return values
    })
    // Without the user's option the stream's value shows again, and without either, the placeholder.
    assert.deepEqual(seen, ['', 'b', 'a', 'b', '', 'a'])
  })

  check('strings are text, and an image with no source has no src', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      ui.push('{"op":"add","id":"t","type":"text","props":{"text":"<img src=x onerror=alert(1)>"}}\n{"op":"add","id":"i","type":"image"}\n')
      const stage = document.getElementById('a')!
      Kit.mountStreamUi(stage, ui)
      await settle()
      return [stage.querySelectorAll('img').length, stage.querySelector('img')!.getAttribute('src'), stage.textContent]
    })
    assert.deepEqual(seen, [1, null, '<img src=x onerror=alert(1)>'])
  })

  check('an update rewrites only what changed, and leaves the store’s nodes as they were', async (page) => {
    const seen = await page.evaluate(async () => {
      const ui = Kit.createStreamUi()
      const stage = document.getElementById('a')!
      ui.push(
        '{"op":"add","id":"p","type":"product","props":{"name":"Desk"}}\n' +
          '{"op":"add","id":"t","type":"table","props":{"columns":["a","b"],"rows":[[1,2]]}}\n' +
          '{"op":"add","id":"l","type":"list","props":{"items":["one"]}}\n' +
          '{"op":"add","id":"x","type":"text","props":{"text":"same"}}\n',
      )
      Kit.mountStreamUi(stage, ui)
      await settle()
      const old = ui.getSnapshot().root
      const asItWas = JSON.stringify(old)
      // Records reach the callback whenever the page yields, so it has to keep them.
      const records: MutationRecord[] = []
      const observer = new MutationObserver((batch) => records.push(...batch))
      observer.observe(stage, { subtree: true, childList: true, attributes: true, characterData: true })
      const after = async (line: string) => {
        ui.push(line + '\n')
        await settle()
        // Comment and empty text nodes are a framework's bookmarks, not anything drawn.
        const drawn = (nodes: NodeList) => Array.from(nodes).filter((node) => node instanceof Element || node.textContent !== '')
        records.push(...observer.takeRecords())
        return records.splice(0).flatMap((record) => {
          if (record.type === 'attributes') return [`attribute ${record.attributeName}`]
          if (record.type === 'characterData') return [`text ${record.target.textContent}`]
          const added = drawn(record.addedNodes).map((node) => `add ${node.nodeName}`)
          return [...added, ...drawn(record.removedNodes).map((node) => `remove ${node.nodeName}`)]
        })
      }
      return {
        relabel: await after('{"op":"set","id":"p","props":{"buttonLabel":"Buy"}}'),
        row: await after('{"op":"append","id":"t","prop":"rows","value":[[3,4]]}'),
        item: await after('{"op":"append","id":"l","prop":"items","value":["two"]}'),
        untouched: JSON.stringify(old) === asItWas,
      }
    })
    assert.deepEqual(seen, { relabel: ['text Buy'], row: ['add TR'], item: ['add LI'], untouched: true })
  })
}
