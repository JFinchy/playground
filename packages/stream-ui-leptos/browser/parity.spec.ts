/** The Leptos renderer against the vanilla one, and the WebAssembly store against the fixtures. */
import { expect, test, type Page } from '@playwright/test'
import { chunksOf, end, fixture, open, openReference, push, semantics, shot, watch, wire } from './helpers'

async function both(page: Page): Promise<[Page, Page, string[], string[]]> {
  const reference = await page.context().newPage()
  const problems = watch(page)
  const referenceProblems = watch(reference)
  await open(page)
  await openReference(reference)
  return [page, reference, problems, referenceProblems]
}

for (const [name, step] of [
  ['product-advisor', 7],
  ['sales-dashboard', 7],
  ['messy', 3],
  ['stress-catalog', 197],
] as const) {
  test(`${name}: shows what the vanilla renderer shows at every checkpoint`, async ({ page }) => {
    const [leptos, reference, problems, referenceProblems] = await both(page)
    const chunks = chunksOf(name)
    for (let at = 0; at < chunks.length; at += step) {
      const text = chunks.slice(at, at + step).join('')
      await push(leptos, text)
      await push(reference, text)
      expect(await semantics(leptos), `after chunk ${at + step}`).toEqual(await semantics(reference))
    }
    await end(leptos)
    await end(reference)
    expect(await semantics(leptos)).toEqual(await semantics(reference))
    expect((await shot(leptos)).equals(await shot(reference)), 'the two renderers look different').toBe(true)
    expect([...problems, ...referenceProblems]).toEqual([])
  })
}

test('the WebAssembly store ends every recording and scenario as fixtures/expected says', async ({ page }) => {
  const problems = watch(page)
  type Result = { status: string; screenId: string; root: unknown; diagnostics: [number, string][] }
  const view = async () => {
    const { status, screenId, root, diagnostics } = JSON.parse(await page.evaluate(() => window.lab!.snapshot())) as Omit<Result, 'diagnostics'> & {
      diagnostics: { line: number; code: string }[]
    }
    return { status, screenId, root, diagnostics: diagnostics.map((d) => [d.line, d.code]) }
  }

  for (const name of ['product-advisor', 'sales-dashboard', 'messy']) {
    await open(page, '&mount=0')
    for (const chunk of chunksOf(name)) await push(page, chunk)
    await end(page)
    expect(await view(), name).toEqual(fixture(`expected/${name}.json`))
  }

  const expected = fixture<Record<string, Result & { interactions: unknown[] }>>('expected/scenarios.json')
  for (const { name, steps } of fixture<{ scenarios: { name: string; steps: Record<string, unknown>[] }[] }>('scenarios.json').scenarios) {
    await open(page, '&mount=0')
    await page.evaluate((all) => {
      const lab = window.lab!
      for (const step of all) {
        if (typeof step.push === 'string') lab.push(step.push)
        else if (step.end) lab.end(step.end as never)
        else if (step.reopen) lab.reopen()
        else if (step.setValue) lab.setValue(...(step.setValue as [string, number | string]))
        else lab.press(step.press as string)
      }
    }, steps)
    const interactions = JSON.parse(await page.evaluate(() => window.lab!.heard())) as unknown[]
    expect({ ...(await view()), interactions }, name).toEqual(expected[name])
  }
  expect(problems).toEqual([])
})

/** A small seeded generator, so a failure can be run again. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below) | 0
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
  /** So that most `set`s and re-`add`s aim at a type that is there. */
  const added = new Map<string, string>()
  return Array.from({ length: count }, () => {
    const target = id()
    const type = next(2) === 0 ? (added.get(target) ?? pick(types)) : pick(types)
    const roll = next(10)
    // A partial set of props, as a model revising one field would send.
    const some = () => Object.fromEntries(Object.entries(props[type]!()).filter(() => next(2) === 0))
    if (roll < 5) {
      if (!added.has(target)) added.set(target, type)
      return wire({ op: 'add', id: target, type, parent: next(3) === 0 ? 'root' : id(), props: some() })
    }
    if (roll < 7) return wire({ op: 'set', id: target, props: some() })
    if (roll < 9) return wire({ op: 'append', id: target, prop: pick(['text', 'items', 'rows', 'options', 'label']), value: pick<unknown>([word(), words(), [[cell(), cell()]]]) })
    added.delete(target)
    return wire({ op: 'remove', id: target })
  })
}

for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
  test(`churn, seed ${seed}: patched in place, matches vanilla and a fresh draw`, async ({ page }) => {
    const [leptos, reference, problems, referenceProblems] = await both(page)
    const all = churn(seed, 600).join('')
    for (let at = 0, chunk = 0; chunk < 60; chunk++) {
      // Several operations in most chunks, so that one update holds removes and re-adds.
      const stop = chunk === 59 ? all.length : Math.min(all.length, at + Math.ceil(all.length / 60))
      await push(leptos, all.slice(at, stop))
      await push(reference, all.slice(at, stop))
      at = stop
      expect(await semantics(leptos), `after chunk ${chunk}`).toEqual(await semantics(reference))
    }
    // The churn must have left a tree worth comparing, or the matches above mean little.
    expect(await leptos.locator('#stage [class^="sui-"]').count()).toBeGreaterThan(10)

    // What arrives by patching must be what a renderer mounted afterwards would draw.
    const patched = await semantics(leptos)
    await leptos.evaluate(() => {
      const stage = document.getElementById('stage')!
      const late = stage.cloneNode(false) as HTMLElement
      stage.id = 'patched'
      stage.before(late)
      window.lab!.mount('stage')
    })
    expect(await semantics(leptos)).toEqual(patched)
    expect([...problems, ...referenceProblems]).toEqual([])
  })
}
