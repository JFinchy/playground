/** Driving the harness, and the vanilla renderer beside it as the reference. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import type { createStreamUi, EndStatus, Recording, StreamUi } from '@techstore/stream-ui'
import type { mountStreamUi } from '@techstore/stream-ui-vanilla'
import { build } from 'esbuild'

/** `window.lab`, set up by `priv/static/harness.js`. The store is in the LiveView process, so
 * every call is a round trip, and the page is patched by the time it resolves. */
export interface Lab {
  push(text: string): Promise<unknown>
  end(status: EndStatus): Promise<unknown>
  reopen(): Promise<unknown>
  setValue(id: string, value: number | string): Promise<unknown>
  press(id: string): Promise<unknown>
  snapshot(): Promise<unknown>
  /** What the user has done, as an array of interactions. */
  heard(): Promise<unknown[]>
  mount(where: 'stage' | 'second'): Promise<unknown>
  unmount(where: 'stage' | 'second'): Promise<unknown>
}

declare global {
  interface Window {
    lab?: Lab
    liveSocket: { enableLatencySim(ms: number): void; disableLatencySim(): void }
  }
  var Kit: { createStreamUi: typeof createStreamUi; mountStreamUi: typeof mountStreamUi }
  var reference: StreamUi
}

export const fixture = <T>(path: string) =>
  JSON.parse(readFileSync(new URL(`../../stream-ui/fixtures/${path}`, import.meta.url), 'utf8')) as T

export const chunksOf = (name: string) => fixture<Recording>(`${name}.json`).chunks.map((chunk) => chunk.data)

export const wire = (...ops: object[]) => ops.map((op) => JSON.stringify(op) + '\n').join('')

/** Every console error or warning, uncaught exception and dialog. Empty at the end of a good test. */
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

/** The harness with the LiveView renderer mounted on `#stage`, unless `query` says `mount=0`. */
export async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/?autoplay=0${query}`)
  await page.waitForFunction(() => window.lab !== undefined)
  if (!query.includes('mount=0')) await expect(page.locator('#stage .sui-root')).toHaveCount(1)
}

export const push = (page: Page, text: string) => page.evaluate(async (chunk) => void (await window.lab!.push(chunk)), text)
export const end = (page: Page, status: EndStatus = 'done') => page.evaluate(async (how) => void (await window.lab!.end(how)), status)
export const reopen = (page: Page) => page.evaluate(async () => void (await window.lab!.reopen()))
export const heard = (page: Page) => page.evaluate(() => window.lab!.heard())

let bundle: Promise<string> | undefined

/** A page with no LiveView: the TypeScript store and the vanilla renderer, in the same styles. */
export async function openReference(page: Page): Promise<void> {
  bundle ??= build({
    stdin: {
      contents: "export { createStreamUi } from '@techstore/stream-ui'\nexport { mountStreamUi } from '@techstore/stream-ui-vanilla'",
      resolveDir: fileURLToPath(new URL('..', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    globalName: 'Kit',
    write: false,
  }).then((out) => out.outputFiles[0]!.text)
  await page.goto('/blank')
  await page.addScriptTag({ content: await bundle })
  await page.evaluate(() => {
    globalThis.reference = Kit.createStreamUi()
    Kit.mountStreamUi(document.getElementById('stage')!, globalThis.reference)
  })
}

export const pushReference = (page: Page, text: string) => page.evaluate((chunk) => void globalThis.reference.push(chunk), text)
export const endReference = (page: Page) => page.evaluate(() => void globalThis.reference.end())

/** Only the screen: without the harness's header. */
export async function shot(page: Page): Promise<Buffer> {
  await page.addStyleTag({ content: '.lab-bar { display: none }' })
  return page.screenshot({ animations: 'disabled' })
}

/**
 * What a user or assistive technology can perceive or operate, as data: tags, classes, ARIA,
 * control state and text. Hidden elements are left out, generated ids are replaced by what they
 * point at, and LiveView's own bindings are ignored, which is all that two renderers may differ
 * in. (As `apps/gen-ui-lab` has it.)
 */
export function semantics(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const textOf = (ids: string) =>
      ids
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? `(missing ${id})`)
        .join(' ')

    function read(element: Element): unknown {
      const out: Record<string, unknown> = { tag: element.tagName.toLowerCase() }
      for (const { name, value } of element.attributes) {
        if (name === 'id' || name === 'value' || name === 'selected' || name === 'hidden') continue
        if (/^(phx-|data-phx-|data-sui-)/.test(name)) continue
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

    return read(document.querySelector('#stage > .sui')!)
  })
}
