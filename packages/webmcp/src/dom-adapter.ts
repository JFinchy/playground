import { StorefrontError, type CartLine, type CartView, type ProductDetail, type ProductSummary, type StorefrontAdapter } from './types'

export interface DomAdapterOptions {
  document?: Document
  /** How long to wait for the page to show what an action should cause. */
  timeoutMs?: number
}

interface Card extends ProductSummary {
  link: HTMLAnchorElement
  button: HTMLButtonElement
}

interface Detail extends ProductDetail {
  button: HTMLButtonElement
}

/** How long a click gets to show the "checking" state before the page is read as final. */
const PENDING_MS = 500

const textOf = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

/** "$1,299.50" or "-$10" as a number. */
const money = (value: string) => Number(value.replace(/[^0-9.-]/g, ''))

const cents = (value: number) => Math.round(value * 100) / 100

/**
 * A `StorefrontAdapter` for the markup the storefronts share (apps/web-vanilla is the model):
 * a grid of cards under `main`, each with an `h3` inside a link to `/product/:id` and an "Add"
 * button; a product page with an `h1`, "Stock:" and "Add to Cart"; a header button labelled
 * "Open cart" holding the count; and a "Shopping Cart" drawer slid in with `translate-x-*`.
 *
 * It reads only what is on the page and acts only by clicking and typing there, so it cannot do
 * anything a shopper could not. Elements are looked up on every call, never kept.
 */
export function createDomAdapter({ document: given, timeoutMs = 5000 }: DomAdapterOptions = {}): StorefrontAdapter {
  // Looked up late, so that importing or creating this on a server does nothing.
  const page = () => given ?? globalThis.document
  const view = () => page().defaultView!

  const visible = (element: Element) =>
    typeof element.checkVisibility === 'function' ? element.checkVisibility() : !element.closest('[hidden]')
  const all = <T extends Element = HTMLElement>(selector: string, root: ParentNode = page()) =>
    [...root.querySelectorAll<T & Element>(selector)].filter(visible) as T[]
  const buttonNamed = (label: string, root: ParentNode) =>
    all<HTMLButtonElement>('button', root).find((button) => textOf(button) === label)

  const sleep = (ms: number) => new Promise<void>((resolve) => view().setTimeout(resolve, ms))

  /** Poll until `read` returns something, or give up after `ms`. */
  async function poll<T>(read: () => T | null | undefined | false, ms: number, signal?: AbortSignal): Promise<T | null> {
    const deadline = Date.now() + ms
    for (;;) {
      signal?.throwIfAborted()
      const value = read()
      if (value) return value
      if (Date.now() >= deadline) return null
      await sleep(20)
    }
  }

  async function waitFor<T>(read: () => T | null | undefined | false, failure: string, signal?: AbortSignal): Promise<T> {
    const value = await poll(read, timeoutMs, signal)
    if (value === null) throw new StorefrontError(failure)
    return value
  }

  /** The product id a path or link leads to. */
  function productId(href: string): string | null {
    const url = new URL(href, view().location.href)
    const match = url.pathname.match(/^\/product\/([^/]+)\/?$/)
    return url.origin === view().location.origin && match ? decodeURIComponent(match[1]) : null
  }

  function cards(): Card[] {
    return all('main h3').flatMap((heading) => {
      const link = heading.closest<HTMLAnchorElement>('a[href]')
      const id = link && productId(link.getAttribute('href')!)
      if (!link || !id) return []
      // The card is the nearest ancestor of the link that also holds an Add button.
      for (let card = link.parentElement; card && card.tagName !== 'MAIN'; card = card.parentElement) {
        const button = buttonNamed('Add', card)
        if (!button) continue
        const price = all('span', card).map(textOf).find((value) => /^\$[\d,.]+$/.test(value))
        if (!price) return []
        return [{ id, name: textOf(heading), price: money(price), description: textOf(card.querySelector('p')), link, button }]
      }
      return []
    })
  }

  /** The product page on screen, if one has finished rendering. */
  function detail(): Detail | null {
    const id = productId(view().location.href)
    const main = page().querySelector('main')
    if (!id || !main) return null
    const heading = all('h1', main)[0]
    const button = buttonNamed('Add to Cart', main)
    if (!heading || !button) return null
    const stockLine = all('p', main).find((p) => textOf(p).startsWith('Stock:'))
    const stock = Number.parseInt(textOf(stockLine).slice('Stock:'.length), 10)
    return {
      id,
      name: textOf(heading),
      price: money(textOf(heading.nextElementSibling)),
      description: textOf(stockLine?.previousElementSibling),
      stock: Number.isNaN(stock) ? null : stock,
      button,
    }
  }

  /** The product's own page, if that is the address. It may still be rendering, so wait for it. */
  async function ownPage(id: string, signal?: AbortSignal): Promise<Detail | null> {
    if (productId(view().location.href) !== id) return null
    return waitFor(detail, 'The product page did not load.', signal)
  }

  /** The catalogue's cards, going back to it first if another page is open. */
  async function catalogue(signal?: AbortSignal): Promise<Card[]> {
    if (!cards().length && view().location.pathname !== '/') {
      // The app's own link home, so its router handles the move and the page is not reloaded.
      const home = page().querySelector<HTMLAnchorElement>('a[href="/"], a[href^="/?"]')
      if (!home) throw new StorefrontError('The product list cannot be reached from this page.')
      home.click()
    }
    return waitFor(() => {
      const found = cards()
      return found.length > 0 && found
    }, 'The product list did not load.', signal)
  }

  async function card(id: string, signal?: AbortSignal): Promise<Card> {
    const found = (await catalogue(signal)).find((candidate) => candidate.id === id)
    if (!found) throw new StorefrontError('No product with that id is listed.')
    return found
  }

  const openButton = () => {
    const button = page().querySelector<HTMLButtonElement>('button[aria-label="Open cart"]')
    if (!button) throw new StorefrontError('This page has no cart button.')
    return button
  }

  const cartCount = () => Number(textOf(all('span', openButton())[0])) || 0

  function drawer(): HTMLElement {
    const heading = [...page().querySelectorAll('h2')].find((h2) => textOf(h2) === 'Shopping Cart')
    const panel = heading?.closest<HTMLElement>('[class*="translate-x-"]')
    if (!panel) throw new StorefrontError('This page has no cart drawer.')
    return panel
  }

  const isOpen = () => !drawer().classList.contains('translate-x-full')

  const appliedCode = () =>
    all('span', drawer())
      .map((span) => textOf(span).match(/^Code (\S+) applied!$/)?.[1])
      .find(Boolean) ?? null

  function readCart(): CartView {
    const panel = drawer()
    const items = all('p', panel).flatMap((p): CartLine[] => {
      const match = textOf(p).match(/^\$([\d,.]+) x (\d+)$/)
      if (!match) return []
      const unitPrice = money(match[1])
      const quantity = Number(match[2])
      return [{ name: textOf(p.previousElementSibling), unitPrice, quantity, lineTotal: cents(unitPrice * quantity) }]
    })
    /** The amount shown next to a label such as "Total:", or 0 when that row is not shown. */
    const amount = (label: string) => {
      const found = all('span', panel).find((span) => textOf(span) === label)
      return found ? money(textOf(found.nextElementSibling)) : 0
    }
    return {
      items,
      subtotal: amount('Subtotal:'),
      discount: Math.abs(amount('Discount:')),
      total: amount('Total:'),
      promoCode: appliedCode(),
    }
  }

  async function openCart(signal?: AbortSignal): Promise<CartView> {
    if (!isOpen()) {
      openButton().click()
      await waitFor(isOpen, 'The cart did not open.', signal)
    }
    return readCart()
  }

  /** Put text in a field the way typing does, so that the framework behind it notices. */
  function type(input: HTMLInputElement, value: string) {
    const { HTMLInputElement, Event, KeyboardEvent } = view() as Window & typeof globalThis
    // React tracks the value through this setter and ignores a plain assignment.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    // Phoenix LiveView listens for keyup.
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: value.slice(-1) }))
  }

  return {
    async listProducts(signal) {
      return (await catalogue(signal)).map(({ id, name, price, description }) => ({ id, name, price, description }))
    },

    async viewProduct(id, signal) {
      let shown = await ownPage(id, signal)
      if (!shown) {
        const target = await card(id, signal)
        target.link.click()
        shown = await waitFor(() => {
          const next = detail()
          return next?.id === id && next.name === target.name && next
        }, 'The product page did not load.', signal)
      }
      const { name, price, description, stock } = shown
      return { id, name, price, description, stock }
    },

    async addToCart(id, quantity, signal) {
      for (let added = 0; added < quantity; added++) {
        const { button } = (await ownPage(id, signal)) ?? (await card(id, signal))
        const before = cartCount()
        button.click()
        await waitFor(
          () => cartCount() > before,
          `Added ${added} of ${quantity}: the cart count did not change after pressing Add.`,
          signal,
        )
      }
      return { cartCount: cartCount() }
    },

    openCart,

    async applyPromo(code, signal) {
      const cart = await openCart(signal)
      const already = appliedCode()
      if (already) throw new StorefrontError(`Code ${already} is already applied. The user can remove it in the cart.`)

      const input = all<HTMLInputElement>('input[placeholder="Promo Code"]', drawer())[0]
      const button = input?.parentElement?.querySelector('button')
      if (!input || !button) {
        throw new StorefrontError(
          cart.items.length
            ? 'The promo field is not available right now.'
            : 'The cart is empty; the promo field appears once it has an item.',
        )
      }
      if (button.disabled) throw new StorefrontError('A promo code is already being checked.')

      type(input, code)
      // Let the app re-render, so the button's handler sees what was typed.
      await sleep(50)
      signal?.throwIfAborted()
      button.click()
      // "Invalid code" may be left over from before, so wait out the check before reading.
      await poll(() => button.disabled || !!appliedCode(), PENDING_MS, signal)

      const outcome = await waitFor(
        () => {
          if (appliedCode()) return { applied: true }
          if (!button.disabled && all('p', drawer()).some((p) => textOf(p) === 'Invalid code')) return { applied: false }
          return null
        },
        'The store did not answer about the promo code.',
        signal,
      )
      return { ...outcome, cart: readCart() }
    },
  }
}
