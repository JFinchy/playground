import type { Schema } from './schema'
import { StorefrontError, type CartView, type StorefrontAdapter } from './types'

export type ToolName = 'search_products' | 'view_product' | 'add_to_cart' | 'open_cart' | 'apply_promo'

/**
 * What calling a tool can change, in the draft spec's words. "consequential" (spends, or cannot
 * be undone) is always confirmed with the user; the other two only when the app asks for it.
 */
export type ToolEffect = 'none' | 'modifies' | 'consequential'

export interface ToolDefinition {
  name: string
  title: string
  description: string
  inputSchema: Schema
  outputSchema: Schema
  effect: ToolEffect
  /** "untrusted" when the result quotes catalogue text read off the page. */
  outputTrust: 'trusted' | 'untrusted'
  /** The question put to the user when this call needs their yes. Throw to refuse without asking. */
  confirmation?(adapter: StorefrontAdapter, input: Record<string, unknown>, signal?: AbortSignal): Promise<string>
  /** Runs with input that already matched `inputSchema`. */
  run(adapter: StorefrontAdapter, input: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>>
}

/** Chrome recommends keeping one tool result under 1.5k characters. */
const OUTPUT_BUDGET = 1500
const MAX_QUANTITY = 10

const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text)

const text: Schema = { type: 'string' }
const number: Schema = { type: 'number' }
const integer: Schema = { type: 'integer' }

const object = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

/** Every result says whether it worked; a failure carries only `error`. */
const result = (properties: Record<string, Schema>): Schema =>
  object({ ok: { type: 'boolean' }, error: text, ...properties }, ['ok'])

const productId: Schema = {
  type: 'string',
  description: 'A product id, as returned by search_products.',
  pattern: '^[A-Za-z0-9_-]{1,64}$',
}

const summary = { id: text, name: text, price: number }

const cartSchema = object({
  items: { type: 'array', items: object({ name: text, unitPrice: number, quantity: integer, lineTotal: number }) },
  itemCount: integer,
  subtotal: number,
  discount: number,
  total: number,
  promoCode: { type: ['string', 'null'] },
})

/** The cart as reported: `itemCount` is exact even when the list of lines had to be cut. */
function describeCart(cart: CartView) {
  const described = {
    ...cart,
    items: cart.items.map((line) => ({ ...line, name: clip(line.name, 60) })),
    itemCount: cart.items.reduce((count, line) => count + line.quantity, 0),
  }
  while (described.items.length > 1 && JSON.stringify(described).length > OUTPUT_BUDGET - 20) described.items.pop()
  return described
}

export const STOREFRONT_TOOLS: readonly ToolDefinition[] = [
  {
    name: 'search_products',
    title: 'Search products',
    description:
      'List products in this store whose name or description contains every word of the query. ' +
      'An empty query lists the catalogue. Shows the product list first if another page is open.',
    inputSchema: object({
      query: { type: 'string', description: 'Words to look for.', maxLength: 100 },
      limit: { type: 'integer', description: 'Most results to return (default 5).', minimum: 1, maximum: 10 },
    }),
    outputSchema: result({ totalMatches: integer, results: { type: 'array', items: object(summary) } }),
    effect: 'modifies',
    outputTrust: 'untrusted',
    async run(adapter, input, signal) {
      const words = String(input.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const products = await adapter.listProducts(signal)
      const matches = [...new Map(products.map((product) => [product.id, product])).values()].filter((product) => {
        const haystack = `${product.name} ${product.description}`.toLowerCase()
        return words.every((word) => haystack.includes(word))
      })
      const output = {
        totalMatches: matches.length,
        results: matches
          .slice(0, Number(input.limit ?? 5))
          .map(({ id, name, price }) => ({ id, name: clip(name, 80), price })),
      }
      while (output.results.length > 1 && JSON.stringify(output).length > OUTPUT_BUDGET - 20) output.results.pop()
      return output
    },
  },
  {
    name: 'view_product',
    title: 'View product',
    description: 'Open a product’s page, and return its price, description and stock.',
    inputSchema: object({ productId }, ['productId']),
    outputSchema: result({ product: object({ ...summary, description: text, stock: { type: ['integer', 'null'] } }) }),
    effect: 'modifies',
    outputTrust: 'untrusted',
    async run(adapter, input, signal) {
      const { id, name, price, description, stock } = await adapter.viewProduct(String(input.productId), signal)
      return { product: { id, name: clip(name, 80), price, description: clip(description, 600), stock } }
    },
  },
  {
    name: 'add_to_cart',
    title: 'Add to cart',
    description:
      'Add a product to the shopping cart. Nothing is bought or charged. The first item starts a ' +
      'reservation timer of a few minutes, after which the store empties the cart.',
    inputSchema: object(
      {
        productId,
        quantity: { type: 'integer', description: 'How many (default 1).', minimum: 1, maximum: MAX_QUANTITY },
      },
      ['productId'],
    ),
    outputSchema: result({ added: integer, cartCount: integer }),
    effect: 'modifies',
    outputTrust: 'untrusted',
    async confirmation(adapter, input, signal) {
      const product = (await adapter.listProducts(signal)).find((candidate) => candidate.id === input.productId)
      if (!product) throw new StorefrontError('No product with that id is listed.')
      return `Add ${Number(input.quantity ?? 1)} × ${clip(product.name, 80)} ($${product.price} each) to your cart?`
    },
    async run(adapter, input, signal) {
      const quantity = Number(input.quantity ?? 1)
      const { cartCount } = await adapter.addToCart(String(input.productId), quantity, signal)
      return { added: quantity, cartCount }
    },
  },
  {
    name: 'open_cart',
    title: 'Open cart',
    description: 'Show the shopping cart on screen, and return its lines, totals and any promo code applied.',
    inputSchema: object({}),
    outputSchema: result({ cart: cartSchema }),
    effect: 'modifies',
    outputTrust: 'untrusted',
    async run(adapter, _input, signal) {
      return { cart: describeCart(await adapter.openCart(signal)) }
    },
  },
  {
    name: 'apply_promo',
    title: 'Apply promo code',
    description:
      'Enter a promo code in the cart and apply it. The cart must have an item and no code applied yet. ' +
      'Only use a code the user gave you.',
    inputSchema: object(
      { code: { type: 'string', description: 'The promo code.', pattern: '^[A-Za-z0-9_-]{1,32}$' } },
      ['code'],
    ),
    outputSchema: result({ promoCode: { type: ['string', 'null'] }, discount: number, total: number }),
    effect: 'modifies',
    outputTrust: 'trusted',
    confirmation: async (_adapter, input) => `Apply the promo code “${String(input.code)}” to your cart?`,
    async run(adapter, input, signal) {
      const { applied, cart } = await adapter.applyPromo(String(input.code), signal)
      if (!applied) throw new StorefrontError('The store rejected that promo code.')
      return { promoCode: cart.promoCode, discount: cart.discount, total: cart.total }
    },
  },
]
