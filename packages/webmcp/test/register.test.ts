import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  STOREFRONT_TOOLS,
  StorefrontError,
  createExecutor,
  registerStorefrontTools,
  type CartView,
  type StorefrontAdapter,
  type ToolDefinition,
} from '../src/index'
import { matchesSchema } from '../src/schema'
import { installWebMcpDouble } from '../src/testing'

const NAMES = ['search_products', 'view_product', 'add_to_cart', 'open_cart', 'apply_promo']

const cart: CartView = {
  items: [{ name: 'Wireless Headphones', unitPrice: 99, quantity: 1, lineTotal: 99 }],
  subtotal: 99,
  discount: 0,
  total: 99,
  promoCode: null,
}

function fakeAdapter(overrides: Partial<StorefrontAdapter> = {}) {
  const calls: unknown[][] = []
  const adapter: StorefrontAdapter = {
    listProducts: async () => {
      calls.push(['listProducts'])
      return [
        { id: 'p1', name: 'Wireless Headphones', price: 99, description: 'Noise cancelling' },
        { id: 'p2', name: 'Mechanical Keyboard', price: 149, description: 'Clicky switches' },
      ]
    },
    viewProduct: async (id) => {
      calls.push(['viewProduct', id])
      return { id, name: 'Wireless Headphones', price: 99, description: 'Noise cancelling', stock: 5 }
    },
    addToCart: async (id, quantity) => {
      calls.push(['addToCart', id, quantity])
      return { cartCount: quantity }
    },
    openCart: async () => {
      calls.push(['openCart'])
      return cart
    },
    applyPromo: async (code) => {
      calls.push(['applyPromo', code])
      return code === 'SAVE10'
        ? { applied: true, cart: { ...cart, discount: 9.9, total: 89.1, promoCode: code } }
        : { applied: false, cart }
    },
    ...overrides,
  }
  return { adapter, calls }
}

/** A window with the double installed, and our tools registered on it. */
async function setup(shape: 'chrome' | 'draft' = 'chrome', options: Parameters<typeof registerStorefrontTools>[0] = {}) {
  const win = { document: {} }
  const double = installWebMcpDouble(win, shape)
  const fake = fakeAdapter()
  const registration = await registerStorefrontTools({ window: win, adapter: fake.adapter, ...options })
  return { double, registration, ...fake }
}

test('does nothing, and touches nothing, where the API is absent', async () => {
  for (const window of [undefined, { document: {} }, { document: { modelContext: {} }, toolManager: {} }]) {
    const registration = await registerStorefrontTools({ window })
    assert.equal(registration.surface, null)
    assert.deepEqual(registration.toolNames, [])
    assert.deepEqual(registration.errors, [])
    registration.unregister()
  }
})

test('registers on Chrome’s document.modelContext, with its annotation names', async () => {
  const { double, registration } = await setup('chrome')
  assert.equal(registration.surface, 'document.modelContext')
  assert.deepEqual(registration.toolNames, NAMES)
  const tools = Object.fromEntries(double.list().map((tool) => [tool.name, tool]))
  assert.deepEqual(tools.search_products.annotations, {
    readOnlyHint: false,
    consequentialHint: false,
    untrustedContentHint: true,
  })
  assert.equal(tools.add_to_cart.title, 'Add to cart')
  assert.ok(tools.add_to_cart.inputSchema)
  assert.ok(tools.add_to_cart.outputSchema)
})

test('registers on the current draft’s window.toolManager, with its dictionary shape', async () => {
  const { double, registration } = await setup('draft')
  assert.equal(registration.surface, 'window.toolManager')
  assert.deepEqual(registration.toolNames, NAMES)
  const raw = double.raw('add_to_cart') as {
    naturalLanguageProperties: { description: string; outputSchema: object; annotations: object }
    description?: string
    signal: AbortSignal
  }
  assert.equal(raw.description, undefined)
  assert.ok(raw.signal instanceof AbortSignal)
  assert.ok(raw.naturalLanguageProperties.description)
  assert.ok(raw.naturalLanguageProperties.outputSchema)
  assert.deepEqual(raw.naturalLanguageProperties.annotations, {
    effectHint: 'modifies',
    outputTrustHint: 'untrusted',
    audienceHint: 'user',
  })
})

test('unregisters through the handle, or through the caller’s signal', async () => {
  for (const shape of ['chrome', 'draft'] as const) {
    const first = await setup(shape)
    first.registration.unregister()
    assert.deepEqual(first.double.list(), [])

    const controller = new AbortController()
    const second = await setup(shape, { signal: controller.signal })
    assert.equal(second.double.list().length, 5)
    controller.abort()
    assert.deepEqual(second.double.list(), [])
  }
})

test('a signal that is already aborted registers nothing and reports no error', async () => {
  const { double, registration } = await setup('chrome', { signal: AbortSignal.abort() })
  assert.deepEqual(double.list(), [])
  assert.deepEqual(registration.errors, [])
})

test('a second registration reports the duplicates instead of throwing', async () => {
  const win = { document: {} }
  const double = installWebMcpDouble(win)
  const { adapter } = fakeAdapter()
  await registerStorefrontTools({ window: win, adapter })
  const again = await registerStorefrontTools({ window: win, adapter })
  assert.deepEqual(again.toolNames, [])
  assert.equal(again.errors.length, 5)
  again.unregister()
  assert.equal(double.list().length, 5, 'the first registration survives')
})

test('names and descriptions fit Chrome’s recommended budgets', () => {
  for (const tool of STOREFRONT_TOOLS) {
    assert.match(tool.name, /^[A-Za-z0-9_.-]{1,30}$/)
    assert.ok(tool.description.length <= 500, tool.name)
    assert.equal(tool.inputSchema.additionalProperties, false, tool.name)
    for (const [name, property] of Object.entries(tool.inputSchema.properties ?? {})) {
      assert.ok(name.length <= 30)
      assert.ok(property.description && property.description.length <= 150, `${tool.name}.${name}`)
    }
  }
})

test('each tool drives the adapter and returns output matching its outputSchema', async () => {
  const { double, calls } = await setup()
  const inputs: Record<string, object> = {
    search_products: { query: 'keyboard' },
    view_product: { productId: 'p1' },
    add_to_cart: { productId: 'p1', quantity: 2 },
    open_cart: {},
    apply_promo: { code: 'SAVE10' },
  }
  const results: Record<string, Record<string, unknown>> = {}
  for (const tool of STOREFRONT_TOOLS) {
    const result = (await double.invoke(tool.name, inputs[tool.name])) as Record<string, unknown>
    assert.equal(result.ok, true, `${tool.name}: ${String(result.error)}`)
    assert.equal(matchesSchema(tool.outputSchema, result), null, tool.name)
    results[tool.name] = result
  }
  assert.deepEqual(results.search_products.results, [{ id: 'p2', name: 'Mechanical Keyboard', price: 149 }])
  assert.equal(results.add_to_cart.cartCount, 2)
  assert.equal(results.apply_promo.total, 89.1)
  assert.deepEqual(calls, [
    ['listProducts'],
    ['viewProduct', 'p1'],
    ['addToCart', 'p1', 2],
    ['openCart'],
    ['applyPromo', 'SAVE10'],
  ])
})

test('rejects invalid input before the adapter is touched', async () => {
  const { double, calls } = await setup()
  const bad: [string, unknown][] = [
    ['search_products', { query: 'x'.repeat(101) }],
    ['search_products', { limit: 0 }],
    ['search_products', { limit: 11 }],
    ['view_product', {}],
    ['view_product', { productId: '../admin' }],
    ['view_product', { productId: 7 }],
    ['add_to_cart', { productId: 'p1', quantity: 1.5 }],
    ['add_to_cart', { productId: 'p1', quantity: -1 }],
    ['add_to_cart', { productId: 'p1', quantity: 1000 }],
    ['add_to_cart', { productId: 'p1', price: 0 }],
    ['add_to_cart', JSON.parse('{"productId":"p1","__proto__":{"a":1}}')],
    ['open_cart', { extra: true }],
    ['open_cart', []],
    ['open_cart', null],
    ['apply_promo', { code: '' }],
    ['apply_promo', { code: 'SAVE10; DROP' }],
    ['apply_promo', { code: 'A'.repeat(33) }],
  ]
  for (const [name, input] of bad) {
    const result = (await double.invoke(name, input)) as { ok: boolean; error: string }
    assert.equal(result.ok, false, `${name} ${JSON.stringify(input)}`)
    assert.ok(result.error)
  }
  assert.deepEqual(calls, [])
})

test('a rejected promo code is a failure, not a success', async () => {
  const { double } = await setup()
  assert.deepEqual(await double.invoke('apply_promo', { code: 'NOPE' }), {
    ok: false,
    error: 'The store rejected that promo code.',
  })
})

test('expected failures reach the agent; unexpected ones do not leak details', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const win = { document: {} }
  const double = installWebMcpDouble(win)
  const { adapter } = fakeAdapter({
    viewProduct: async () => {
      throw new StorefrontError('No product with that id is listed.')
    },
    openCart: async () => {
      throw new TypeError('secret internals')
    },
  })
  await registerStorefrontTools({ window: win, adapter })
  assert.deepEqual(await double.invoke('view_product', { productId: 'zz' }), {
    ok: false,
    error: 'No product with that id is listed.',
  })
  assert.deepEqual(await double.invoke('open_cart', {}), { ok: false, error: 'The action failed.' })
})

test('search output stays within 1.5k characters and lists each product once', async () => {
  const many = Array.from({ length: 200 }, (_, i) => ({
    id: `${'f'.repeat(32)}-${i % 40}`,
    name: `Gadget ${'long name '.repeat(20)}${i % 40}`,
    price: 10,
    description: 'd',
  }))
  const win = { document: {} }
  const double = installWebMcpDouble(win)
  await registerStorefrontTools({ window: win, adapter: fakeAdapter({ listProducts: async () => many }).adapter })
  const result = (await double.invoke('search_products', { limit: 10 })) as {
    totalMatches: number
    results: { id: string }[]
  }
  assert.equal(result.totalMatches, 40)
  assert.ok(JSON.stringify(result).length <= 1500)
  assert.ok(result.results.length > 0)
  assert.equal(new Set(result.results.map((r) => r.id)).size, result.results.length)
})

test('tools that are asked to confirm act only on a yes', async () => {
  for (const [answer, acted] of [[true, true], [false, false], ['yes' as unknown as boolean, false]] as const) {
    const asked: string[] = []
    const { double, calls } = await setup('chrome', {
      confirm: ['add_to_cart'],
      requestConfirmation: async (request) => {
        asked.push(request.message)
        return answer
      },
    })
    const result = (await double.invoke('add_to_cart', { productId: 'p1', quantity: 3 })) as { ok: boolean }
    assert.equal(result.ok, acted)
    assert.equal(calls.filter(([method]) => method === 'addToCart').length, acted ? 1 : 0)
    // The user has to be able to tell what they are agreeing to: a name, not an id.
    assert.deepEqual(asked, ['Add 3 × Wireless Headphones ($99 each) to your cart?'])
  }
})

test('the user is not asked about a product the store does not have', async () => {
  let asked = 0
  const { double } = await setup('chrome', {
    confirm: ['add_to_cart'],
    requestConfirmation: () => {
      asked++
      return true
    },
  })
  assert.deepEqual(await double.invoke('add_to_cart', { productId: 'nope' }), {
    ok: false,
    error: 'No product with that id is listed.',
  })
  assert.equal(asked, 0)
})

test('a consequential tool is always confirmed, and refused when nothing can ask', async (t) => {
  t.mock.method(console, 'warn', () => {})
  let ran = 0
  const checkout: ToolDefinition = {
    ...STOREFRONT_TOOLS[3],
    name: 'checkout_test',
    effect: 'consequential',
    run: async () => {
      ran++
      return {}
    },
  }
  const { adapter } = fakeAdapter()
  const refuses = createExecutor({ adapter, confirm: [] })
  assert.equal((await refuses(checkout)({})).ok, false)
  const throws = createExecutor({
    adapter,
    requestConfirmation: () => {
      throw new Error('dialog broke')
    },
  })
  assert.equal((await throws(checkout)({})).ok, false)
  assert.equal(ran, 0)
})

test('calls run one at a time, and a cancelled one never starts', async () => {
  const log: string[] = []
  const { adapter } = fakeAdapter({
    openCart: async () => {
      log.push('start')
      await new Promise((resolve) => setTimeout(resolve, 10))
      log.push('end')
      return cart
    },
  })
  const win = { document: {} }
  const double = installWebMcpDouble(win)
  await registerStorefrontTools({ window: win, adapter })
  const controller = new AbortController()
  const first = double.invoke('open_cart', {})
  const second = double.invoke('open_cart', {}, { signal: controller.signal })
  const third = double.invoke('open_cart', {})
  controller.abort()
  const [, cancelled] = await Promise.all([first, second, third])
  assert.deepEqual(cancelled, { ok: false, error: 'The call was cancelled.' })
  assert.deepEqual(log, ['start', 'end', 'start', 'end'])
})
