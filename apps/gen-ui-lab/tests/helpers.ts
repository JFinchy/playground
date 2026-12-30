import { expect, type Frame, type Page } from '@playwright/test'

export const RENDERERS = ['react', 'vanilla', 'solid', 'svelte'] as const
export type Renderer = (typeof RENDERERS)[number]
/** React is the reference that each of the others is held against. */
export const OTHERS = RENDERERS.filter((renderer) => renderer !== 'react')

/** The lab falls back to React for a name it does not know, which would make a test pass for the wrong renderer. */
export const expectRenderer = (page: Page, renderer: Renderer) => expect(page.locator('#status')).toContainText(`${renderer} ·`)

/** Every console error, uncaught exception and dialog of a page. Empty at the end of a good test. */
export function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`console: ${message.text()}`)
  })
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`))
  page.on('dialog', (dialog) => {
    problems.push(`dialog: ${dialog.message()}`)
    void dialog.dismiss()
  })
  return problems
}

/** Open the lab with nothing delivered, so the test decides when chunks arrive. */
export async function open(page: Page, renderer: Renderer, fixture: string): Promise<void> {
  await page.goto(`/?renderer=${renderer}&fixture=${fixture}&autoplay=0`)
  await page.waitForFunction(() => window.lab !== undefined)
  await expectRenderer(page, renderer)
  await expect(page.locator('#stage .sui-root')).toHaveCount(1)
}

export const feed = (page: Page, count: number) => page.evaluate((n) => window.lab!.feed(n), count)
export const finish = (page: Page) => page.evaluate(() => window.lab!.finish())
export const remaining = (page: Page) => page.evaluate(() => window.lab!.remaining())

/** Deliver chunks until `selector` is on the page, so a test can act mid-stream. */
export async function feedUntil(page: Page, selector: string): Promise<void> {
  while ((await page.locator(selector).count()) === 0) {
    expect(await remaining(page), `${selector} never appeared`).toBeGreaterThan(0)
    await feed(page, 1)
  }
  expect(await remaining(page), `${selector} only appeared at the very end`).toBeGreaterThan(0)
}

/**
 * What a user or assistive technology can perceive or operate, as data: tags, classes, ARIA,
 * control state and text. Hidden elements are left out and generated ids are replaced by what
 * they point at, which is all that two renderers may differ in. `ignore` names further attributes
 * to leave out, such as a harness's event bindings.
 */
export function semantics(page: Page | Frame, ignore?: RegExp): Promise<unknown> {
  return page.evaluate((ignored) => {
    const textOf = (ids: string) =>
      ids
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? `(missing ${id})`)
        .join(' ')

    function read(element: Element): unknown {
      const out: Record<string, unknown> = { tag: element.tagName.toLowerCase() }
      for (const { name, value } of element.attributes) {
        if (name === 'id' || name === 'value' || name === 'selected' || name === 'hidden') continue
        if (ignored && new RegExp(ignored).test(name)) continue
        if (name === 'aria-labelledby' || name === 'aria-describedby') out[name] = textOf(value)
        else if (name === 'for') out.for = document.getElementById(value)?.tagName ?? '(missing)'
        else if (name === 'class') out.class = value.split(' ').sort().join(' ')
        else if (name === 'style') out.style = (element as HTMLElement).style.cssText
        else out[name] = value
      }
      if (element instanceof HTMLInputElement) Object.assign(out, { value: element.value })
      if (element instanceof HTMLSelectElement) Object.assign(out, { value: element.value })
      if (element instanceof HTMLOptionElement) Object.assign(out, { value: element.value })
      if (element instanceof HTMLButtonElement) Object.assign(out, { disabled: element.disabled })

      const children: unknown[] = []
      let text = ''
      const flush = () => {
        const trimmed = text.replace(/\s+/g, ' ').trim()
        if (trimmed) children.push(trimmed)
        text = ''
      }
      for (const child of element.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) text += child.textContent
        else if (child instanceof Element && !child.hasAttribute('hidden')) {
          flush()
          children.push(read(child))
        }
      }
      flush()
      if (children.length) out.children = children
      return out
    }

    return read(document.querySelector('#stage .sui')!)
  }, ignore?.source)
}
