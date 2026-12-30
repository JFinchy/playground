/** What two renderers showing the same thing does not prove: state, focus, safety, mounting, and
 * what only a renderer whose store is across a socket can get wrong. */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { chunksOf, end, heard, open, push, reopen, watch, wire } from './helpers'

const add = (id: string, type: string, props: object = {}, parent?: string) => ({ op: 'add', id, type, parent, props })

/** The recording, delivered as far as the test asks. */
function stream(page: Page, name: string) {
  const chunks = chunksOf(name)
  let next = 0
  const feed = async (count: number) => {
    await push(page, chunks.slice(next, next + count).join(''))
    next += count
  }
  return {
    feed,
    async finish() {
      await feed(chunks.length - next)
      await end(page)
    },
    async until(selector: string) {
      while ((await page.locator(selector).count()) === 0) {
        expect(next, `${selector} never appeared`).toBeLessThan(chunks.length)
        await feed(1)
      }
      expect(next, `${selector} only appeared at the very end`).toBeLessThan(chunks.length)
    },
  }
}

const mark = (locator: Locator) => locator.evaluate((element) => Object.assign(element, { marked: true }))
const focusedIsMarked = (page: Page) => page.evaluate(() => (document.activeElement as Element & { marked?: boolean })?.marked === true)

test('a slider moved mid-stream keeps its value when the stream revises it', async ({ page }) => {
  const problems = watch(page)
  await open(page)
  const recording = stream(page, 'product-advisor')
  const slider = page.getByRole('slider', { name: 'Budget (USD)' })
  await recording.until('#stage input[type=range]')
  await expect(slider).toHaveValue('800')
  await slider.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect(slider).toHaveValue('1000')
  await recording.finish()
  // The stream set value 650 and max 3000 after the user moved it.
  await expect(slider).toHaveAttribute('max', '3000')
  await expect(slider).toHaveValue('1000')
  await expect(page.locator('.sui-slider .sui-output')).toHaveText('1000')
  expect(problems).toEqual([])
})

test('a focused control the user has not touched still follows the stream', async ({ page }) => {
  await open(page)
  await push(page, wire(add('s', 'slider', { label: 'Level', value: 20 }), add('c', 'select', { label: 'Size', options: ['S', 'L'], value: 'S' })))
  const slider = page.getByRole('slider', { name: 'Level' })
  await slider.focus()
  await push(page, wire({ op: 'set', id: 's', props: { value: 70 } }))
  await expect(slider).toHaveValue('70')
  // A range that widens after the value: the browser must not be left holding a clamped one.
  await push(page, wire({ op: 'set', id: 's', props: { value: 500 } }))
  await expect(slider).toHaveValue('100')
  await push(page, wire({ op: 'set', id: 's', props: { max: 1000 } }))
  await expect(slider).toHaveValue('500')

  const select = page.getByRole('combobox', { name: 'Size' })
  await select.focus()
  await push(page, wire({ op: 'set', id: 'c', props: { value: 'L' } }))
  await expect(select).toHaveValue('L')
  await expect(select).toBeFocused()
})

test('a slow connection never snaps a slider the user is moving back', async ({ page }) => {
  await open(page)
  await push(page, wire(add('s', 'slider', { label: 'Level', value: 10 }), add('t', 'text')))
  const slider = page.getByRole('slider', { name: 'Level' })
  await slider.focus()
  await page.evaluate(() => window.liveSocket.enableLatencySim(200))
  // Record every value the thumb takes.
  await slider.evaluate((input) => {
    const seen: number[] = []
    Object.assign(window, { seen })
    const tick = () => {
      seen.push(Number((input as HTMLInputElement).value))
      requestAnimationFrame(tick)
    }
    tick()
  })
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(60)
  }
  await expect.poll(async () => ((await heard(page)) as unknown[]).length, { timeout: 15_000 }).toBe(8)
  await page.evaluate(() => window.liveSocket.disableLatencySim())
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
  expect(seen, 'the thumb went backwards').toEqual([...seen].sort((a, b) => a - b))
  await expect(slider).toHaveValue('18')
  await expect(page.locator('.sui-output')).toHaveText('18')
})

test('a choice made mid-stream survives more options arriving', async ({ page }) => {
  await open(page)
  const recording = stream(page, 'product-advisor')
  const room = page.getByRole('combobox', { name: 'Room' })
  await recording.until('#stage option[value="Home office"]')
  await expect(room.locator('option')).toHaveCount(2)
  await room.selectOption('Home office')
  await recording.finish()
  await expect(room.locator('option')).toHaveCount(4)
  await expect(room).toHaveValue('Home office')
})

for (const [what, selector] of [
  ['slider', '#stage input[type=range]'],
  ['select', '#stage select'],
  ['product button', '#stage .sui-product button'],
] as const) {
  test(`a focused ${what} keeps focus while later chunks arrive`, async ({ page }) => {
    await open(page)
    const recording = stream(page, 'product-advisor')
    await recording.until(selector)
    const control = page.locator(selector).first()
    await control.focus()
    await mark(control)
    // One at a time: a renderer that rebuilt on any chunk would lose it.
    for (let i = 0; i < 40; i++) {
      await recording.feed(1)
      expect(await focusedIsMarked(page)).toBe(true)
    }
    await recording.finish()
    expect(await focusedIsMarked(page)).toBe(true)
  })
}

test('focus survives a thousand nodes arriving around it', async ({ page }) => {
  await open(page)
  const recording = stream(page, 'stress-catalog')
  await recording.until('#stage .sui-product button')
  const button = page.locator('#stage .sui-product button').first()
  await button.focus()
  await mark(button)
  await recording.finish()
  expect(await focusedIsMarked(page)).toBe(true)
})

test('removing and adding siblings in one update never moves the ones that stay', async ({ page }) => {
  await open(page)
  const button = (id: string) => add(id, 'button', { label: id })
  await push(page, wire(button('first'), button('gone'), button('kept'), button('last')))
  const kept = page.getByRole('button', { name: 'kept' })
  await kept.focus()
  await mark(kept)
  await push(page, wire({ op: 'remove', id: 'gone' }, button('new'), { op: 'remove', id: 'first' }, button('first'), button('newer')))
  await expect(page.locator('#stage button')).toHaveText(['kept', 'last', 'new', 'first', 'newer'])
  expect(await focusedIsMarked(page)).toBe(true)
})

test('buttons and controls report to the store, which tells the host', async ({ page }) => {
  await open(page)
  await push(
    page,
    wire(
      { op: 'screen', v: 1, id: 's1' },
      add('b', 'button', { label: 'Go', action: 'go' }),
      add('c', 'select', { label: 'Size', options: ['S', 'L'] }),
      add('p', 'product', { name: 'Desk' }),
    ),
  )
  await page.getByRole('combobox', { name: 'Size' }).selectOption('L')
  await page.getByRole('button', { name: 'Go' }).click()
  await page.getByRole('button', { name: 'Add to cart' }).press('Enter')
  await expect.poll(() => heard(page)).toEqual([
    { type: 'change', screenId: 's1', nodeId: 'c', value: 'L' },
    { type: 'action', screenId: 's1', nodeId: 'b', action: 'go', values: { c: 'L' } },
    { type: 'action', screenId: 's1', nodeId: 'p', action: 'add-to-cart', values: { c: 'L' } },
  ])
  await expect(page.locator('#action')).toHaveText('Action: add-to-cart from p')
})

test('an option whose value holds a line break can still be chosen', async ({ page }) => {
  await open(page)
  await push(page, wire(add('c', 'select', { label: 'Pick', options: [{ value: 'a\r\nb', label: 'two lines' }] })))
  await page.getByRole('combobox', { name: 'Pick' }).selectOption({ label: 'two lines' })
  await expect.poll(() => heard(page)).toEqual([{ type: 'change', screenId: '', nodeId: 'c', value: 'a\r\nb' }])
  await expect(page.getByRole('combobox', { name: 'Pick' }).locator('option:checked')).toHaveText('two lines')
})

const NOTES = {
  failed: 'This screen could not be completed.',
  cancelled: 'This screen was cancelled.',
  truncated: 'This screen was cut off before it finished.',
} as const

for (const status of ['failed', 'cancelled', 'truncated'] as const) {
  test(`a ${status} screen says so first, until a reply continues it`, async ({ page }) => {
    const problems = watch(page)
    await open(page)
    await push(page, wire(add('t', 'text', { text: 'Half a screen' })))
    await end(page, status)
    const root = page.locator('#stage .sui-root')
    await expect(root).toHaveAttribute('data-status', status)
    await expect(root.locator('> :first-child')).toHaveText(NOTES[status])
    await expect(root.locator('.sui-status')).toHaveAttribute('role', 'status')
    await reopen(page)
    await push(page, wire(add('u', 'text', { text: 'and the rest' })))
    await expect(root).toHaveAttribute('data-status', 'streaming')
    await expect(root.locator('.sui-status')).toBeHidden()
    await expect(root.locator('.sui-text')).toHaveText(['Half a screen', 'and the rest'])
    expect(problems).toEqual([])
  })
}

test('hostile input draws as text, runs nothing and leaves the page working', async ({ page }) => {
  const problems = watch(page)
  await open(page)
  const hostile = [
    'not json at all\n',
    '[1,2]\n5\nnull\n"str"\n',
    wire(add('__proto__', 'layout', { title: '<script>window.pwned=1</script>' })),
    wire(add('constructor', 'constructor', {}, '__proto__')),
    wire(add('toString', 'text', { text: '<img src=x onerror=alert(1)>' }, 'constructor')),
    wire(add('b', 'button', { label: '', action: 'javascript:alert(1)' })),
    wire(add('i', 'image', { src: 'javascript:alert(1)', alt: '"><script>alert(1)</script>' })),
    wire(add('s', 'slider', { label: '', min: 1e308, max: -1e308, step: 1e-300, value: 1e308 })),
    wire(add('sel', 'select', { options: [{}, null, 3, 'a', 'a'], value: 'zzz', placeholder: '' })),
    wire(add('t', 'table', { columns: [], rows: [[], [null], [{}, [1]]] })),
    wire(add('m', 'metric', { value: {}, trend: 'sideways' })),
    wire(add('p', 'product', { price: -1, rating: 99, currency: 'dollars', buttonLabel: '' })),
    '{"op":"add","id":"z","type":"text","props":{"text":"\\u0000 \\ud800 \\u2028"}}\n',
    '\uFEFF\u0000 garbage \u2028\n',
    wire(add('deep0', 'layout'), ...Array.from({ length: 40 }, (_, i) => add(`deep${i + 1}`, 'layout', {}, `deep${i}`))),
    '['.repeat(100_000) + '\n',
  ]
  for (const chunk of hostile) await push(page, chunk)
  await push(page, wire(add('after', 'text', { text: 'Still alive' })))
  await expect(page.locator('#stage')).toContainText('Still alive')
  await expect(page.locator('#stage')).toContainText('<img src=x onerror=alert(1)>')
  await expect(page.locator('#stage :is(script, iframe, b, [onerror], [onclick])')).toHaveCount(0)
  for (const image of await page.locator('#stage img[src]').all()) await expect(image).not.toHaveAttribute('src', /javascript/i)
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false)
  for (const control of await page.locator('#stage :is(button, input, select):visible').all()) await expect(control).toHaveAccessibleName(/\S/)
  expect(problems).toEqual([])
})

test('mounting late draws what is there and follows; unmounting removes it', async ({ page }) => {
  const problems = watch(page)
  await open(page, '&mount=0')
  await push(page, wire(add('box', 'layout'), add('t', 'text', { text: 'early' }, 'box')))
  await page.evaluate(() => window.lab!.mount('stage'))
  await expect(page.locator('#stage')).toHaveText('early')
  await push(page, wire({ op: 'append', id: 't', prop: 'text', value: ' and late' }))
  await expect(page.locator('#stage')).toHaveText('early and late')
  await page.evaluate(() => window.lab!.unmount('stage'))
  await push(page, wire(add('u', 'text', { text: 'unseen' })))
  await expect(page.locator('#stage *')).toHaveCount(0)
  await expect(page.locator('#stage')).toHaveText('')
  expect(problems).toEqual([])
})

test('two mounts of one screen give their controls different ids, and both work', async ({ page }) => {
  await open(page)
  await push(page, wire(add('s', 'slider', { label: 'Level' })))
  await page.evaluate(() => window.lab!.mount('second'))
  const ids = await page.locator('input[type=range]').evaluateAll((inputs) => inputs.map((input) => input.id))
  expect(new Set(ids).size).toBe(2)
  await expect(page.getByRole('slider', { name: 'Level' })).toHaveCount(2)
  await page.locator('#second input[type=range]').press('ArrowRight')
  await expect(page.locator('#stage input[type=range]')).toHaveValue('1')
})

test('a node replaced within one chunk moves to the end, a changed variant keeps its place', async ({ page }) => {
  await open(page)
  const text = (id: string) => add(id, 'text', { text: id })
  await push(page, wire(text('one'), text('two'), text('three')))
  await push(page, wire({ op: 'remove', id: 'one' }, text('one'), { op: 'set', id: 'two', props: { variant: 'heading' } }))
  const tags = await page.locator('#stage .sui-root > :not([hidden])').evaluateAll((all) => all.map((el) => `${el.tagName} ${el.textContent}`))
  expect(tags).toEqual(['H2 two', 'P three', 'P one'])
})

/** The bytes the server sends over the socket while `act` runs. */
async function sentWhile(page: Page, frames: string[], act: () => Promise<unknown>): Promise<number> {
  const before = frames.length
  await act()
  await page.waitForTimeout(100)
  return frames.slice(before).reduce((total, frame) => total + frame.length, 0)
}

test('a small change to a large screen sends a small diff', async ({ page }) => {
  const frames: string[] = []
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => void frames.push(String(payload))))
  await open(page)
  const chunks = chunksOf('stress-catalog')
  const whole = await sentWhile(page, frames, () => push(page, chunks.join('')))
  // Nothing in the harness replies with the screen itself, so these frames are LiveView's diffs.
  expect(whole).toBeGreaterThan(200_000)
  const add1 = await sentWhile(page, frames, () => push(page, wire(add('one-more', 'text', { text: 'one more' }))))
  expect(add1).toBeLessThan(40_000)
  await expect(page.locator('#stage')).toContainText('one more')
  const card = await page.locator('#stage .sui-product').first().getAttribute('id')
  const id = card!.replace(/^.*-n-/, '')
  const set1 = await sentWhile(page, frames, () => push(page, wire({ op: 'set', id, props: { badge: 'Just now' } })))
  expect(set1).toBeLessThan(5_000)
  await expect(page.locator('#stage .sui-product').first()).toContainText('Just now')
})

test('an update writes only inside what changed, and a new row arrives already filled in', async ({ page }) => {
  await open(page)
  await push(
    page,
    wire(
      add('p', 'product', { name: 'Desk' }),
      add('t', 'table', { columns: ['a', 'b'], rows: [[1, 2]] }),
      add('l', 'list', { items: ['one'] }),
      add('x', 'text', { text: 'still' }),
    ),
  )
  const records = await page.evaluate(
    async (lines) => {
      const stage = document.getElementById('stage')!
      // Collected as they come: while a call is on its way, the observer is told of them.
      const records: MutationRecord[] = []
      const observer = new MutationObserver((some) => void records.push(...some))
      observer.observe(stage, { subtree: true, childList: true })
      const results: string[][] = []
      for (const line of lines) {
        await window.lab!.push(line)
        results.push(
          [...records.splice(0), ...observer.takeRecords()].flatMap((record) =>
            [...record.addedNodes, ...record.removedNodes].filter((node) => node instanceof Element).map((node) => (node as Element).tagName),
          ),
        )
      }
      return results
    },
    [
      wire({ op: 'set', id: 'p', props: { buttonLabel: 'Buy' } }),
      wire({ op: 'append', id: 't', prop: 'rows', value: [[3, 4]] }),
      wire({ op: 'append', id: 'l', prop: 'items', value: ['two'] }),
    ],
  )
  expect(records).toEqual([[], ['TR'], ['LI']])
})

test('a LiveComponent can hold the store: target sends the events to it', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/?autoplay=0&mount=0&component=1')
  const holder = page.locator('#holder')
  await holder.getByRole('slider', { name: 'Level' }).press('ArrowRight')
  await expect(holder.locator('output')).toHaveText('change s 1')
  await holder.getByRole('button', { name: 'Go' }).click()
  await expect(holder.locator('output')).toHaveText('action b 1')
  expect(problems).toEqual([])
})

test('the harness replays a recording by itself and again', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/?fixture=sales-dashboard&speed=max')
  await expect(page.locator('#status')).toContainText('done · 129/129 chunks · 0 diagnostics')
  await expect(page.locator('#stage tbody tr')).toHaveCount(8)
  await page.getByRole('button', { name: 'Replay' }).click()
  await expect(page.locator('#status')).toContainText('done · 129/129 chunks · 0 diagnostics')
  await expect(page.locator('#stage .sui-root')).toHaveCount(1)
  await expect(page.locator('#stage tbody tr')).toHaveCount(8)
  expect(problems).toEqual([])
})
