import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const bundle = fileURLToPath(new URL('../dist/auto/auto.global.js', import.meta.url))
const HEADPHONES = 'b2222222-0000-4000-8000-000000000001'
const KEYBOARD = 'b2222222-0000-4000-8000-000000000002'

interface Context {
  getTools(): Promise<{ name: string }[]>
  executeTool(tool: object, input: unknown): Promise<string>
}

const call = (page: Page, name: string, input: object = {}) =>
  page.evaluate(
    async ([wanted, args]) => {
      const context = (document as unknown as { modelContext: Context }).modelContext
      const tool = (await context.getTools()).find((candidate) => candidate.name === wanted)!
      try {
        return JSON.parse(await context.executeTool(tool, args))
      } catch {
        // Chrome before 155 takes a JSON string.
        return JSON.parse(await context.executeTool(tool, JSON.stringify(args)))
      }
    },
    [name, input] as const,
  )

test('the five tools work on this app’s own markup', async ({ page }) => {
  const toOwnersServer: string[] = []
  await page.route('http://localhost:3001/**', (route) => {
    toOwnersServer.push(route.request().url())
    return route.abort()
  })

  await page.goto('/', { waitUntil: 'networkidle' })
  await expect(page.locator('main h3').first()).toBeVisible()
  // What an app gets from one `registerStorefrontTools()` call.
  await page.addScriptTag({ path: bundle })
  await expect
    .poll(() => page.evaluate(async () => (await (document as unknown as { modelContext: Context }).modelContext.getTools()).length))
    .toBe(5)

  expect(await call(page, 'search_products', { query: 'keyboard' })).toEqual({
    ok: true,
    totalMatches: 1,
    results: [{ id: KEYBOARD, name: 'Mechanical Keyboard', price: 149 }],
  })
  expect(await call(page, 'view_product', { productId: KEYBOARD })).toEqual({
    ok: true,
    product: { id: KEYBOARD, name: 'Mechanical Keyboard', price: 149, description: 'Tactile switches.', stock: 4 },
  })
  // From the product page's own button, then back to the list for another product.
  expect(await call(page, 'add_to_cart', { productId: KEYBOARD })).toEqual({ ok: true, added: 1, cartCount: 1 })
  expect(await call(page, 'add_to_cart', { productId: HEADPHONES, quantity: 2 })).toEqual({ ok: true, added: 2, cartCount: 3 })
  await expect(page.locator('button[aria-label="Open cart"] span')).toHaveText('3')

  expect(await call(page, 'open_cart')).toEqual({
    ok: true,
    cart: {
      items: [
        { name: 'Mechanical Keyboard', unitPrice: 149, quantity: 1, lineTotal: 149 },
        { name: 'Wireless Headphones', unitPrice: 99, quantity: 2, lineTotal: 198 },
      ],
      itemCount: 3,
      subtotal: 347,
      discount: 0,
      total: 347,
      promoCode: null,
    },
  })
  await expect(page.getByRole('heading', { name: 'Shopping Cart' })).toBeInViewport()

  expect(await call(page, 'apply_promo', { code: 'BOGUS' })).toEqual({ ok: false, error: 'The store rejected that promo code.' })
  expect(await call(page, 'apply_promo', { code: 'SAVE10' })).toEqual({ ok: true, promoCode: 'SAVE10', discount: 34.7, total: 312.3 })
  await expect(page.getByText('Code SAVE10 applied!')).toBeVisible()
  expect(await call(page, 'apply_promo', { code: 'MINUS20' })).toMatchObject({ ok: false, error: expect.stringContaining('already applied') })

  expect(toOwnersServer).toEqual([])
})
