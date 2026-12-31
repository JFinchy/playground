import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { matchesSchema } from '../src/schema'
import { STOREFRONT_TOOLS } from '../src/tools'
import { PRODUCTS } from '../demo/store'

const [headphones, keyboard] = PRODUCTS
const NAMES = STOREFRONT_TOOLS.map((tool) => tool.name)

const isReal = () => test.info().project.name.startsWith('real-')

/** Open the demo against this project's API: the double, or the browser's own. */
async function open(page: Page, path = '/', query = '') {
  const api = isReal() ? '' : 'api=chrome'
  await page.goto(`${path}?${[api, query].filter(Boolean).join('&')}`)
  await expect(page.locator('#surface')).toContainText(`5 tools on document.modelContext`)
  await expect(page.locator('#surface')).toContainText(isReal() ? 'own API' : 'test double')
}

/** Call a tool, and check that what comes back matches the outputSchema it declared. */
async function call(page: Page, name: string, input: object = {}) {
  const result = await page.evaluate(([n, i]) => window.__demo.call(n as string, i), [name, input] as const)
  const tool = STOREFRONT_TOOLS.find((candidate) => candidate.name === name)!
  expect(matchesSchema(tool.outputSchema, result), `${name} output`).toBeNull()
  return result as Record<string, unknown> & { ok: boolean; error?: string }
}

const badge = (page: Page) => page.locator('button[aria-label="Open cart"] span')
const drawer = (page: Page) => page.locator('#drawer')

test('registers the five tools', async ({ page }) => {
  await open(page)
  await expect(page.locator('#tool option')).toHaveText(NAMES)
})

test('search_products finds products by every word, without changing the page', async ({ page }) => {
  await open(page)
  expect(await call(page, 'search_products', { query: 'NOISE cancelling' })).toEqual({
    ok: true,
    totalMatches: 1,
    results: [{ id: headphones.id, name: headphones.name, price: headphones.price }],
  })
  expect((await call(page, 'search_products', { limit: 2 })).results).toHaveLength(2)
  expect(await call(page, 'search_products', { query: 'toaster' })).toMatchObject({ totalMatches: 0, results: [] })
  expect(new URL(page.url()).pathname).toBe('/')
})

test('view_product opens the product page and describes it', async ({ page }) => {
  await open(page)
  expect(await call(page, 'view_product', { productId: keyboard.id })).toEqual({ ok: true, product: keyboard })
  expect(new URL(page.url()).pathname).toBe(`/product/${keyboard.id}`)
  await expect(page.locator('main h1')).toHaveText(keyboard.name)

  // From one product's page to another's, by way of the list.
  expect(await call(page, 'view_product', { productId: headphones.id })).toMatchObject({ ok: true })
  await expect(page.locator('main h1')).toHaveText(headphones.name)
})

test('search_products goes back to the list when a product page is open', async ({ page }) => {
  await open(page, `/product/${keyboard.id}`)
  expect(await call(page, 'search_products', { query: 'dock' })).toMatchObject({ totalMatches: 1 })
  expect(new URL(page.url()).pathname).toBe('/')
})

test('add_to_cart presses Add, once per unit', async ({ page }) => {
  await open(page)
  expect(await call(page, 'add_to_cart', { productId: headphones.id })).toEqual({ ok: true, added: 1, cartCount: 1 })
  await expect(badge(page)).toHaveText('1')
  expect(await call(page, 'add_to_cart', { productId: keyboard.id, quantity: 3 })).toMatchObject({ cartCount: 4 })
  await expect(badge(page)).toHaveText('4')
})

test('add_to_cart uses the product page’s button, or finds another product', async ({ page }) => {
  await open(page, `/product/${keyboard.id}`)
  expect(await call(page, 'add_to_cart', { productId: keyboard.id })).toMatchObject({ ok: true, cartCount: 1 })
  expect(new URL(page.url()).pathname).toBe(`/product/${keyboard.id}`)
  expect(await call(page, 'add_to_cart', { productId: headphones.id })).toMatchObject({ ok: true, cartCount: 2 })
})

test('an unknown product or bad input changes nothing', async ({ page }) => {
  await open(page)
  expect(await call(page, 'add_to_cart', { productId: 'no-such-product' })).toEqual({
    ok: false,
    error: 'No product with that id is listed.',
  })
  // The browser passes these through despite the inputSchema, so the tool has to refuse them.
  expect((await call(page, 'add_to_cart', { productId: headphones.id, quantity: 500 })).ok).toBe(false)
  expect((await call(page, 'add_to_cart', { productId: headphones.id, price: 0 })).ok).toBe(false)
  await expect(badge(page)).toBeHidden()
})

test('open_cart shows the drawer and reads it', async ({ page }) => {
  await open(page)
  await call(page, 'add_to_cart', { productId: keyboard.id, quantity: 2 })
  await expect(drawer(page)).toHaveClass('translate-x-full')
  const expected = {
    ok: true,
    cart: {
      items: [{ name: keyboard.name, unitPrice: 149.5, quantity: 2, lineTotal: 299 }],
      itemCount: 2,
      subtotal: 299,
      discount: 0,
      total: 299,
      promoCode: null,
    },
  }
  expect(await call(page, 'open_cart')).toEqual(expected)
  await expect(drawer(page)).toHaveClass('translate-x-0')
  expect(await call(page, 'open_cart')).toEqual(expected)
})

test('apply_promo types the code and reports what the store said', async ({ page }) => {
  await open(page)
  expect(await call(page, 'apply_promo', { code: 'SAVE10' })).toEqual({
    ok: false,
    error: 'The cart is empty; the promo field appears once it has an item.',
  })
  await call(page, 'add_to_cart', { productId: headphones.id })

  expect(await call(page, 'apply_promo', { code: 'BOGUS' })).toEqual({ ok: false, error: 'The store rejected that promo code.' })
  await expect(page.getByText('Invalid code')).toBeVisible()

  // With "Invalid code" still on screen from the last attempt.
  expect(await call(page, 'apply_promo', { code: 'save10' })).toEqual({ ok: true, promoCode: 'SAVE10', discount: 9.9, total: 89.1 })
  await expect(drawer(page)).toContainText('Code SAVE10 applied!')

  expect(await call(page, 'apply_promo', { code: 'SAVE10' })).toEqual({
    ok: false,
    error: 'Code SAVE10 is already applied. The user can remove it in the cart.',
  })
})

test.describe('confirmation', () => {
  const start = (page: Page) =>
    page.evaluate((id) => {
      ;(window as { pending?: unknown }).pending = window.__demo.call('add_to_cart', { productId: id })
    }, headphones.id)
  const answer = (page: Page) => page.evaluate(() => (window as { pending?: unknown }).pending)
  const dialog = (page: Page) => page.getByRole('dialog', { name: 'Confirm agent action' })
  const refused = { ok: false, error: 'The user did not confirm this action.' }

  test.beforeEach(({ page }) => open(page, '/', 'confirm=add_to_cart'))

  test('Cancel, which has the focus, refuses', async ({ page }) => {
    await start(page)
    await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused()
    await expect(badge(page)).toBeHidden()
    await page.keyboard.press('Enter')
    expect(await answer(page)).toEqual(refused)
    await expect(dialog(page)).toHaveCount(0)
    await expect(badge(page)).toBeHidden()
  })

  test('Escape refuses', async ({ page }) => {
    await start(page)
    await expect(dialog(page)).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await answer(page)).toEqual(refused)
  })

  test('a script cannot confirm, and a real click does', async ({ page }) => {
    await start(page)
    await expect(dialog(page)).toContainText(`Add 1 × ${headphones.name} ($${headphones.price} each) to your cart?`)
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-webmcp-confirm] button')]
      buttons.find((button) => button.textContent === 'Confirm')!.click()
    })
    await expect(dialog(page)).toBeVisible()
    await expect(badge(page)).toBeHidden()
    await dialog(page).getByRole('button', { name: 'Confirm' }).click()
    expect(await answer(page)).toEqual({ ok: true, added: 1, cartCount: 1 })
    await expect(badge(page)).toHaveText('1')
  })

  test('a tool that was not listed does not ask', async ({ page }) => {
    expect((await call(page, 'open_cart')).ok).toBe(true)
    await expect(dialog(page)).toHaveCount(0)
  })
})

test('the harness’s Call button runs the chosen tool and prints the result', async ({ page }) => {
  await open(page)
  await page.getByLabel('Tool', { exact: true }).selectOption('add_to_cart')
  await page.getByRole('button', { name: 'Call', exact: true }).click()
  await expect(page.locator('#output')).toContainText('"cartCount": 1')
  await expect(badge(page)).toHaveText('1')
  await page.screenshot({ path: test.info().outputPath('harness.png') })
})

test('unregistering removes the tools', async ({ page }) => {
  await open(page)
  await page.evaluate(() => window.__demo.unregister())
  await expect(page.evaluate(() => window.__demo.call('open_cart'))).rejects.toThrow(/No tool named/)
})

test.describe('only with the double', () => {
  test.skip(() => isReal(), 'needs a browser without the API, or one with the draft API (none exists)')

  test('a browser without the API gets nothing, quietly', async ({ page }) => {
    const problems: string[] = []
    page.on('console', (message) => message.type() !== 'debug' && message.type() !== 'log' && problems.push(message.text()))
    page.on('pageerror', (error) => problems.push(error.message))
    await page.goto('/?api=none')
    await expect(page.locator('#surface')).toContainText('nothing was registered')
    expect(await page.evaluate(() => window.__demo.registration.then((r) => [r.surface, r.toolNames, r.errors.length]))).toEqual([null, [], 0])
    await expect(page.locator('dialog')).toHaveCount(0)
    expect(problems).toEqual([])
  })

  test('the draft’s window.toolManager works end to end', async ({ page }) => {
    await page.goto('/?api=draft')
    await expect(page.locator('#surface')).toContainText('5 tools on window.toolManager (test double)')
    expect(await call(page, 'add_to_cart', { productId: headphones.id })).toMatchObject({ ok: true, cartCount: 1 })
    await expect(badge(page)).toHaveText('1')
  })

  test('cancelling a call closes its confirmation and does nothing', async ({ page }) => {
    await open(page, '/', 'confirm=add_to_cart')
    await page.evaluate((id) => {
      const controller = new AbortController()
      const pending = window.__demo.double!.invoke('add_to_cart', { productId: id }, { signal: controller.signal })
      Object.assign(window, { controller, pending })
    }, headphones.id)
    await expect(page.locator('dialog')).toBeVisible()
    await page.evaluate(() => (window as unknown as { controller: AbortController }).controller.abort())
    expect(await page.evaluate(() => (window as { pending?: unknown }).pending)).toEqual({ ok: false, error: 'The call was cancelled.' })
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(badge(page)).toBeHidden()
  })
})

test.describe('only with the browser’s own API', () => {
  test.skip(() => !isReal(), 'tests the browser, not the double')

  test('the browser holds what was registered', async ({ page }) => {
    await open(page)
    const tools = await page.evaluate(async () => {
      const context = (document as unknown as { modelContext: { getTools(): Promise<Record<string, unknown>[]> } }).modelContext
      return (await context.getTools()).map((tool) => ({
        name: tool.name as string,
        inputSchema: typeof tool.inputSchema === 'string' ? JSON.parse(tool.inputSchema) : tool.inputSchema,
      }))
    })
    expect(tools.map((tool) => tool.name).sort()).toEqual([...NAMES].sort())
    for (const tool of tools) {
      expect(tool.inputSchema).toEqual(STOREFRONT_TOOLS.find((t) => t.name === tool.name)!.inputSchema)
    }
  })

  test('unregistering and registering again at once, as StrictMode does, leaves no duplicates', async ({ page }) => {
    await open(page)
    const source = `/@fs${fileURLToPath(new URL('../src/index.ts', import.meta.url))}`
    const outcome = await page.evaluate(async (url) => {
      window.__demo.unregister()
      const { registerStorefrontTools } = (await import(/* @vite-ignore */ url)) as typeof import('../src/index')
      const first = new AbortController()
      const aborted = registerStorefrontTools({ signal: first.signal })
      first.abort()
      const second = registerStorefrontTools()
      const [a, b] = await Promise.all([aborted, second])
      return { a: a.errors.length, b: [b.toolNames.length, b.errors.length] }
    }, source)
    expect(outcome).toEqual({ a: 0, b: [5, 0] })
  })
})
