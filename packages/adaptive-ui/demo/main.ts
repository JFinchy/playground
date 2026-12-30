import { createAdaptive, mountReadout } from '../src'
import { PRODUCTS, type Product } from './products'
import './style.css'

const params = new URLSearchParams(location.search)
// ?adapt=off stands for a host's own setting. The reader's opt-out is remembered by the library.
const adaptive = createAdaptive({ enabled: params.get('adapt') !== 'off' })

const view = document.querySelector<HTMLElement>('#view')!
const toggle = document.querySelector<HTMLInputElement>('#adapt')!

const table = (rows: [string, string][]) =>
  `<table>${rows.map(([name, value]) => `<tr><th scope="row">${name}</th><td>${value}</td></tr>`).join('')}</table>`

/**
 * One markup for every state: CSS picks what shows. Each zone is tagged with what it
 * contains, and keeps that tag however much of it is on screen.
 */
function page(p: Product): string {
  const prices = table([
    ['Item', p.price],
    ['Tracked delivery', p.delivery],
    ['Total', p.total],
  ])
  const terms = `
    <p>Returns are accepted within 30 days of delivery if the product is complete, undamaged and in its
    original packaging. Return postage is paid by the buyer unless the product arrived faulty.</p>
    <p>The two year warranty covers manufacturing defects in materials and workmanship from the date of
    delivery. This warranty does not cover wear of the ear pads, straps or cables, damage from drops,
    liquid beyond the stated rating, or repairs made by anyone other than an authorised service centre.</p>
    <p>The battery is covered for one year. Capacity falls with use, and a battery that still holds four
    fifths of its original capacity after a year is considered to be working as expected.</p>`
  return `
    <section data-aui-zone="summary">
      <h1>${p.name}</h1>
      <p>${p.tagline}</p>
      <p class="price">${p.price}</p>
      <button type="button" data-aui-action="primary">Add to cart</button>
      <p class="status" role="status"></p>
      <label>Promo code <input id="promo" autocomplete="off" /></label>
      <p class="when-stuck">Stuck? Press “Add to cart” once. You can return anything within 30 days.</p>
    </section>
    <section data-aui-zone="specs">
      <h2>Specs</h2>
      <div class="when-compact">
        <ul>${p.facts.map((fact) => `<li>${fact}</li>`).join('')}</ul>
        <details><summary>All specs</summary>${table(p.specs)}</details>
      </div>
      <div class="unless-compact">
        ${table(p.specs)}
        <p class="when-detailed">Battery figures come from a continuous playback test with a phone one
        metre away, at room temperature, starting from a full charge. Real use with calls, voice
        assistants and higher volume will give shorter times.</p>
      </div>
    </section>
    <section data-aui-zone="price-breakdown">
      <h2>Price</h2>
      <div class="when-compact">
        <p>${p.total} delivered.</p>
        <details><summary>What is included</summary>${prices}</details>
      </div>
      <div class="unless-compact">
        ${prices}
        <p class="when-detailed">Prices include VAT. Orders placed before two in the afternoon on a working
        day leave the warehouse the same day. Delivery to islands and remote areas takes two extra days.</p>
      </div>
    </section>
    <section data-aui-zone="fine-print">
      <h2>Warranty and returns</h2>
      <details class="unless-detailed"><summary>Read the terms</summary>${terms}</details>
      <div class="when-detailed">${terms}</div>
    </section>`
}

const product = () => PRODUCTS.find((p) => location.hash === `#/${p.id}`) ?? PRODUCTS[0]

function render() {
  const p = product()
  view.innerHTML = page(p)
  toggle.checked = adaptive.enabled
  for (const link of document.querySelectorAll('nav a')) {
    link.toggleAttribute('aria-current', link.getAttribute('href') === `#/${p.id}`)
  }
}

window.addEventListener('hashchange', () => {
  // The navigation boundary: decide, then draw the new page in the chosen layout.
  adaptive.navigate()
  render()
  window.scrollTo(0, 0)
})

view.addEventListener('click', (event) => {
  if (!(event.target as Element).closest('[data-aui-action="primary"]')) return
  view.querySelector('.status')!.textContent = 'Added to cart (demo only).'
})

toggle.addEventListener('change', () => {
  adaptive.setEnabled(toggle.checked)
  if (!toggle.checked) return
  // The reader asked for it, so a host setting left in the address no longer applies.
  const url = new URL(location.href)
  url.searchParams.delete('adapt')
  history.replaceState(null, '', url)
})
// Keep the box right when the choice is changed in another tab.
window.addEventListener('storage', () => (toggle.checked = adaptive.enabled))

render()
mountReadout(adaptive)
