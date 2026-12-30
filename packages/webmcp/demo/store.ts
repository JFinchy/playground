/**
 * A small storefront built the way the real ones are: the same landmarks, headings, labels and
 * behaviour (apps/web-vanilla is the model), with fixed products and no API.
 */
export const PRODUCTS = [
  { id: 'a1111111-0000-4000-8000-000000000001', name: 'Wireless Headphones', price: 99, description: 'Over-ear, noise cancelling.', stock: 12 },
  { id: 'a1111111-0000-4000-8000-000000000002', name: 'Mechanical Keyboard', price: 149.5, description: 'Tactile switches, aluminium case.', stock: 4 },
  { id: 'a1111111-0000-4000-8000-000000000003', name: 'USB-C Dock', price: 79, description: 'Ten ports and noise-free power.', stock: 0 },
]

type Product = (typeof PRODUCTS)[number]

export function mountStore(root: HTMLElement) {
  root.innerHTML = `
    <header>
      <h1>TechStore Demo</h1>
      <nav><a href="/" data-link>Shop</a></nav>
      <button id="open-cart" type="button" aria-label="Open cart">Cart <span hidden></span></button>
    </header>
    <main></main>
    <div id="drawer" class="translate-x-full">
      <h2>Shopping Cart</h2>
      <button id="close-cart" type="button">Close</button>
      <p id="cart-empty">Your cart is empty.</p>
      <div id="cart-items"></div>
      <div id="promo" hidden>
        <div id="promo-applied" hidden>
          <span>Code <span id="promo-code"></span> applied!</span>
          <button id="promo-remove" type="button">Remove</button>
        </div>
        <div id="promo-form">
          <input placeholder="Promo Code" aria-label="Promo Code" />
          <button id="promo-apply" type="button">Apply</button>
        </div>
        <p id="promo-invalid" hidden>Invalid code</p>
      </div>
      <div><span>Subtotal:</span> <span id="subtotal">$0.00</span></div>
      <div id="discount-row" hidden><span>Discount:</span> <span id="discount"></span></div>
      <div><span>Total:</span> <span id="total">$0.00</span></div>
    </div>`

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const main = $('main')
  const drawer = $('#drawer')
  const badge = $('#open-cart span')
  const promoInput = $<HTMLInputElement>('input')
  const apply = $<HTMLButtonElement>('#promo-apply')

  // The query string carries the harness's settings, so links keep it.
  const href = (path: string) => `${path}${location.search}`

  const lines = new Map<string, { product: Product; quantity: number }>()
  // Read on input events, as a framework's controlled field does, not from the DOM on click.
  let typed = ''
  let code: string | null = null
  let rate = 0

  function renderCart() {
    const items = [...lines.values()]
    const count = items.reduce((sum, line) => sum + line.quantity, 0)
    const subtotal = items.reduce((sum, line) => sum + line.product.price * line.quantity, 0)
    const discount = subtotal * rate
    badge.textContent = String(count)
    badge.hidden = count === 0
    $('#cart-empty').hidden = count > 0
    $('#promo').hidden = count === 0
    $('#cart-items').innerHTML = items
      .map(({ product, quantity }) => `<div><div><p>${product.name}</p><p>$${product.price} x ${quantity}</p></div></div>`)
      .join('')
    $('#subtotal').textContent = `$${subtotal.toFixed(2)}`
    $('#discount').textContent = `-$${discount.toFixed(2)}`
    $('#discount-row').hidden = !discount
    $('#total').textContent = `$${(subtotal - discount).toFixed(2)}`
    $('#promo-applied').hidden = !code
    $('#promo-form').hidden = !!code
    $('#promo-code').textContent = code ?? ''
  }

  function add(product: Product) {
    const line = lines.get(product.id) ?? { product, quantity: 0 }
    line.quantity++
    lines.set(product.id, line)
    renderCart()
  }

  function setOpen(open: boolean) {
    drawer.className = open ? 'translate-x-0' : 'translate-x-full'
  }

  function route() {
    const id = location.pathname.match(/^\/product\/([^/]+)$/)?.[1]
    main.textContent = id ? 'Loading product details...' : 'Loading products...'
    // Late, like a fetch, so a tool has to wait for the page.
    setTimeout(() => (id ? detail(id) : home()), 150)
  }

  function home() {
    main.innerHTML = `<div class="grid">${PRODUCTS.map(
      (p) => `
      <div class="card">
        <a href="${href(`/product/${p.id}`)}" data-link><h3>${p.name}</h3></a>
        <p>${p.description}</p>
        <div><span>$${p.price}</span> <button type="button" data-add="${p.id}">Add</button></div>
      </div>`,
    ).join('')}</div>`
    for (const button of main.querySelectorAll<HTMLButtonElement>('[data-add]')) {
      button.addEventListener('click', () => add(PRODUCTS.find((p) => p.id === button.dataset.add)!))
    }
  }

  function detail(id: string) {
    const p = PRODUCTS.find((product) => product.id === id)
    if (!p) {
      main.innerHTML = '<div>Product not found</div>'
      return
    }
    main.innerHTML = `
      <a href="${href('/')}" data-link>← Back to Products</a>
      <h1>${p.name}</h1>
      <p>$${p.price}</p>
      <div><p>${p.description}</p><p>Stock: ${p.stock}</p></div>
      <button type="button" id="add-to-cart">Add to Cart</button>`
    main.querySelector('#add-to-cart')!.addEventListener('click', () => add(p))
  }

  root.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-link]')
    if (!link) return
    event.preventDefault()
    history.pushState(null, '', link.pathname + link.search)
    route()
  })
  addEventListener('popstate', route)

  $('#open-cart').addEventListener('click', () => setOpen(true))
  $('#close-cart').addEventListener('click', () => setOpen(false))
  promoInput.addEventListener('input', () => (typed = promoInput.value))
  apply.addEventListener('click', () => {
    apply.disabled = true
    apply.textContent = '...'
    $('#promo-invalid').hidden = true
    setTimeout(() => {
      apply.disabled = false
      apply.textContent = 'Apply'
      const upper = typed.trim().toUpperCase()
      rate = upper === 'SAVE10' ? 0.1 : 0
      code = rate ? upper : null
      $('#promo-invalid').hidden = rate > 0
      renderCart()
    }, 1000)
  })
  $('#promo-remove').addEventListener('click', () => {
    code = null
    rate = 0
    promoInput.value = typed = ''
    renderCart()
  })

  renderCart()
  route()
}
