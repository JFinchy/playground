import { expect, test, type Page } from '@playwright/test'
import { OTHERS, RENDERERS, open, semantics, watch } from './helpers'

const push = (page: Page, text: string) => page.evaluate((chunk) => void window.lab!.ui.push(chunk), text)
const line = (op: object) => JSON.stringify(op) + '\n'

const hostile = [
  'not json at all\n',
  '{"op":"add","id":"x","type":"text","props":{"text":"cut\n',
  '[1,2]\n5\nnull\n"str"\n',
  line({ op: 'explode', id: 'x' }),
  line({ op: 'add', id: '__proto__', type: 'layout', props: { title: '<script>window.pwned=1</script>' } }),
  line({ op: 'add', id: 'constructor', type: 'constructor', parent: '__proto__' }),
  line({ op: 'add', id: 'toString', type: 'text', parent: 'constructor', props: { text: '<img src=x onerror=alert(1)>' } }),
  line({ op: 'add', id: 'b', type: 'button', props: { label: '', action: 'javascript:alert(1)' } }),
  line({ op: 'add', id: 'i', type: 'image', props: { src: 'javascript:alert(1)', alt: '"><script>alert(1)</script>' } }),
  line({ op: 'add', id: 's', type: 'slider', props: { label: '', min: 1e308, max: -1e308, step: 1e-300, value: 1e308 } }),
  line({ op: 'add', id: 'sel', type: 'select', props: { options: [{}, null, 3, 'a', 'a'], value: 'zzz', placeholder: '' } }),
  line({ op: 'add', id: 't', type: 'table', props: { columns: [], rows: [[], [null], [{}, [1]]] } }),
  line({ op: 'add', id: 'm', type: 'metric', props: { value: {}, trend: 'sideways' } }),
  line({ op: 'add', id: 'p', type: 'product', props: { price: -1, rating: 99, currency: 'dollars', buttonLabel: '' } }),
  line({ op: 'append', id: 't', prop: '__proto__', value: 'x' }),
  line({ op: 'set', id: 'root', props: { title: 'x' } }),
  line({ op: 'remove', id: 'never' }),
  '\uFEFF\u0000\uD800 garbage \u2028\n',
  '{"op":"add","id":"deep0","type":"layout"}\n' +
    Array.from({ length: 40 }, (_, i) => line({ op: 'add', id: `deep${i + 1}`, type: 'layout', parent: `deep${i}` })).join(''),
]

/** A small seeded generator, so a failure can be run again. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296 * below) | 0
  }
}

/** Valid operations in senseless orders: every change a renderer can be asked to make. */
function churn(seed: number, count: number): string[] {
  const next = random(seed)
  const pick = <T>(list: readonly T[]): T => list[next(list.length)]!
  const word = () => pick(['', 'a', 'desk', 'Ünï 😀', '<b>x</b>', '  spaced  '])
  const words = () => Array.from({ length: next(4) }, word)
  const cell = () => pick([word(), next(1000), true, false, null])
  const id = () => `n${next(14)}`
  const image = () => pick(['', 'data:image/gif;base64,R0lGODlhAQABAAAAACw='])
  const props: Record<string, () => object> = {
    layout: () => ({ direction: pick(['column', 'row', 'grid']), title: word(), variant: pick(['plain', 'panel']), columns: 1 + next(6), gap: pick(['none', 'sm', 'md', 'lg']) }),
    text: () => ({ text: word(), variant: pick(['body', 'heading', 'subheading', 'caption']), tone: pick(['default', 'muted']) }),
    list: () => ({ items: words(), ordered: next(2) === 0 }),
    table: () => ({ columns: words(), rows: Array.from({ length: next(4) }, () => Array.from({ length: next(4) }, cell)), caption: word() }),
    metric: () => ({ label: word(), value: cell(), unit: word(), delta: word(), trend: pick(['flat', 'up', 'down']) }),
    button: () => ({ label: word(), disabled: next(3) === 0, variant: pick(['primary', 'secondary']), action: word() }),
    slider: () => ({ label: word(), min: next(50), max: next(200), step: pick([1, 5, 0.1]), value: next(200) }),
    select: () => ({ label: word(), options: words(), value: word(), placeholder: word() }),
    image: () => ({ src: image(), alt: word(), aspect: pick(['video', 'square', 'wide', 'portrait']) }),
    product: () => ({ name: word(), price: pick([null, 5, 12.5]), currency: pick(['USD', 'EUR']), image: image(), description: word(), rating: pick([null, 3, 4.25]), badge: word(), buttonLabel: word() }),
    mystery: () => ({}),
  }
  const types = Object.keys(props)
  return Array.from({ length: count }, () => {
    const type = pick(types)
    const roll = next(10)
    // A partial set of props, as a model revising one field would send.
    const some = () => Object.fromEntries(Object.entries(props[type]!()).filter(() => next(2) === 0))
    if (roll < 5) return line({ op: 'add', id: id(), type, parent: next(3) === 0 ? 'root' : id(), props: some() })
    if (roll < 7) return line({ op: 'set', id: id(), props: some() })
    if (roll < 9) return line({ op: 'append', id: id(), prop: pick(['text', 'items', 'rows', 'options', 'label']), value: pick<unknown>([word(), words(), [[cell(), cell()]]]) })
    return line({ op: 'remove', id: id() })
  })
}

for (const renderer of RENDERERS) {
  test(`${renderer}: hostile input draws as text, runs nothing and leaves the page working`, async ({ page }) => {
    const problems = watch(page)
    await open(page, renderer, 'messy')
    // One code unit at a time for the first few, then whole: both ends of chunking.
    for (const character of hostile.slice(0, 4).join('')) await push(page, character)
    for (const chunk of hostile.slice(4)) await push(page, chunk)
    await push(page, line({ op: 'add', id: 'after', type: 'text', props: { text: 'Still alive' } }))

    await expect(page.locator('#stage')).toContainText('Still alive')
    await expect(page.locator('#stage')).toContainText('<img src=x onerror=alert(1)>')
    await expect(page.locator('#stage :is(script, iframe, b, [onerror], [onclick])')).toHaveCount(0)
    for (const image of await page.locator('#stage img[src]').all()) await expect(image).not.toHaveAttribute('src', /javascript/i)
    expect(await page.evaluate(() => 'pwned' in window)).toBe(false)
    for (const control of await page.locator('#stage :is(button, input, select):visible').all()) await expect(control).toHaveAccessibleName(/\S/)
    expect(problems).toEqual([])
  })
}

for (const seed of [1, 2, 3, 4, 5, 6]) {
  for (const renderer of OTHERS) {
    test(`churn, seed ${seed}: patched in place, ${renderer} matches React and its own fresh draw`, async ({ page }) => {
      const problems = watch(page)
      const other = await page.context().newPage()
      const otherProblems = watch(other)
      await open(page, 'react', 'messy')
      await open(other, renderer, 'messy')

      const ops = churn(seed, 600)
      const all = ops.join('')
      for (let at = 0, chunk = 0; chunk < 60; chunk++) {
        // Several operations in most chunks, so that one update holds removes and re-adds.
        const end = chunk === 59 ? all.length : Math.min(all.length, at + Math.ceil(all.length / 60))
        await push(page, all.slice(at, end))
        await push(other, all.slice(at, end))
        at = end
        expect(await semantics(other), `after chunk ${chunk}`).toEqual(await semantics(page))
      }

      // The churn must have left a tree worth comparing, or the matches above mean little.
      expect(await page.locator('#stage [class^="sui-"]').count()).toBeGreaterThan(10)

      // What arrives by patching must be what a renderer mounted afterwards would draw.
      const patched = await semantics(other)
      await other.evaluate(async (name) => {
        // A path the dev server resolves in the page, not one TypeScript can.
        const { mountStreamUi } = await import(/* @vite-ignore */ `/@id/@techstore/stream-ui-${name}`)
        const stage = document.getElementById('stage')!
        const late = stage.cloneNode(false) as HTMLElement
        stage.replaceWith(late)
        mountStreamUi(late, window.lab!.ui)
      }, renderer)
      expect(await semantics(other)).toEqual(patched)

      expect([...problems, ...otherProblems]).toEqual([])
    })
  }
}
