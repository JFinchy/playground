export interface ProductSummary {
  id: string
  name: string
  price: number
  description: string
}

export interface ProductDetail extends ProductSummary {
  stock: number | null
}

export interface CartLine {
  name: string
  unitPrice: number
  quantity: number
  lineTotal: number
}

export interface CartView {
  items: CartLine[]
  subtotal: number
  discount: number
  total: number
  promoCode: string | null
}

/**
 * What a storefront has to provide: the five things a shopper can do in its UI. Every method
 * should drive the visible page, so the user sees what the agent did, and should resolve only
 * once the page shows the result. Throw {@link StorefrontError} for a failure the agent should
 * hear about. `createDomAdapter()` implements this against the shared storefront markup.
 */
export interface StorefrontAdapter {
  /** The products the catalogue page lists. */
  listProducts(signal?: AbortSignal): Promise<ProductSummary[]>
  /** Show a product's page and describe it. */
  viewProduct(id: string, signal?: AbortSignal): Promise<ProductDetail>
  /** Press "Add" `quantity` times. */
  addToCart(id: string, quantity: number, signal?: AbortSignal): Promise<{ cartCount: number }>
  /** Show the cart drawer and describe it. */
  openCart(signal?: AbortSignal): Promise<CartView>
  /** Type a code into the drawer's promo field and press "Apply". */
  applyPromo(code: string, signal?: AbortSignal): Promise<{ applied: boolean; cart: CartView }>
}

/** A failure whose message is safe, and useful, to show an agent. */
export class StorefrontError extends Error {
  override name = 'StorefrontError'
}
