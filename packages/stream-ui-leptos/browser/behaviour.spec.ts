/** What two renderers showing the same thing does not prove: state, focus, safety and mounting. */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { chunksOf, end, open, push, reopen, watch, wire } from './helpers'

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
const heard = async (page: Page) => JSON.parse(await page.evaluate(() => window.lab!.heard())) as unknown[]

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
  expect(await heard(page)).toEqual([
    { type: 'change', screenId: 's1', nodeId: 'c', value: 'L' },
    { type: 'action', screenId: 's1', nodeId: 'b', action: 'go', values: { c: 'L' } },
    { type: 'action', screenId: 's1', nodeId: 'p', action: 'add-to-cart', values: { c: 'L' } },
  ])
  await expect(page.locator('#action')).toHaveText('Action: add-to-cart from p')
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
    await expect(root.locator('.sui-status')).toHaveCount(0)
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

test('mounting late draws what is there and follows; unmounting removes it and stops listening', async ({ page }) => {
  const problems = watch(page)
  await open(page, '&mount=0')
  await push(page, wire(add('box', 'layout'), add('t', 'text', { text: 'early' }, 'box')))
  await page.evaluate(() => {
    Object.assign(window, { unmount: window.lab!.mount('stage') })
  })
  await expect(page.locator('#stage')).toHaveText('early')
  await push(page, wire({ op: 'append', id: 't', prop: 'text', value: ' and late' }))
  await expect(page.locator('#stage')).toHaveText('early and late')
  await page.evaluate(() => (window as unknown as { unmount(): void }).unmount())
  await push(page, wire(add('u', 'text', { text: 'unseen' })))
  await expect(page.locator('#stage *')).toHaveCount(0)
  await expect(page.locator('#stage')).toHaveText('')
  expect(problems).toEqual([])
})

test('two mounts of one screen give their controls different ids', async ({ page }) => {
  await open(page)
  await push(page, wire(add('s', 'slider', { label: 'Level' })))
  await page.evaluate(() => {
    const second = document.createElement('div')
    second.id = 'second'
    document.body.append(second)
    window.lab!.mount('second')
  })
  const ids = await page.locator('input[type=range]').evaluateAll((inputs) => inputs.map((input) => input.id))
  expect(new Set(ids).size).toBe(2)
  await expect(page.getByRole('slider', { name: 'Level' })).toHaveCount(2)
})

test('a node replaced within one chunk gets a new element at the end, a changed variant keeps its place', async ({ page }) => {
  await open(page)
  const text = (id: string) => add(id, 'text', { text: id })
  await push(page, wire(text('one'), text('two'), text('three')))
  await push(page, wire({ op: 'remove', id: 'one' }, text('one'), { op: 'set', id: 'two', props: { variant: 'heading' } }))
  const tags = await page.locator('#stage .sui-root > *').evaluateAll((all) => all.map((el) => `${el.tagName} ${el.textContent}`))
  expect(tags).toEqual(['H2 two', 'P three', 'P one'])
})

test('a subscriber that pushes while being told does not confuse the renderer', async ({ page }) => {
  const problems = watch(page)
  await open(page, '&mount=0')
  await page.evaluate(
    ({ remove, addKept, addGone }) => {
      // Subscribed first, so it runs before the renderer and removes what it is about to add.
      window.lab!.subscribe((update) => {
        if ((JSON.parse(update) as { added: string[] }).added.includes('gone')) window.lab!.push(remove + addKept)
      })
      window.lab!.mount('stage')
      window.lab!.push(addGone)
    },
    { remove: wire({ op: 'remove', id: 'gone' }), addKept: wire(add('kept', 'text', { text: 'kept' })), addGone: wire(add('gone', 'text', { text: 'gone' })) },
  )
  await expect(page.locator('#stage')).toHaveText('kept')
  expect(problems).toEqual([])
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
    (lines) => {
      const stage = document.getElementById('stage')!
      const observer = new MutationObserver(() => {})
      observer.observe(stage, { subtree: true, childList: true, attributes: true, characterData: true })
      const name = (node: Node) => (node instanceof Element ? node.className || node.tagName : ((node.parentNode as Element)?.className ?? '?'))
      return lines.map((line) => {
        window.lab!.push(line)
        return observer.takeRecords().flatMap((record) => {
          const added = [...record.addedNodes].filter((node) => node instanceof Element).map((node) => `+${(node as Element).tagName} ${node.textContent}`)
          if (record.type === 'childList' && record.target.nodeName !== 'TBODY' && record.target.nodeName !== 'UL') return [name(record.target)]
          return added.length ? added : record.type === 'childList' ? [] : [`${name(record.target)} ${record.attributeName ?? ''}`.trim()]
        })
      })
    },
    [
      wire({ op: 'set', id: 'p', props: { buttonLabel: 'Buy' } }),
      wire({ op: 'append', id: 't', prop: 'rows', value: [[3, 4]] }),
      wire({ op: 'append', id: 'l', prop: 'items', value: ['two'] }),
    ],
  )
  const [relabel, row, item] = records
  // Nothing about the card's empty parts changes when its button label does.
  expect(new Set(relabel)).toEqual(new Set(['sui-button']))
  expect(row).toEqual(['+TR 34'])
  expect(item).toEqual(['+LI two'])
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
