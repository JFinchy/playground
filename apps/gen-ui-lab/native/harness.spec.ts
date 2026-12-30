/** The Leptos and Phoenix renderers, chosen in the lab and driven by the lab's own controls. */
import { readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Frame, type Page } from '@playwright/test'
import { finish, open, semantics, watch } from '../tests/helpers'

const chunkCount = (fixture: string) =>
  (
    JSON.parse(readFileSync(new URL(`../../../packages/stream-ui/fixtures/${fixture}.json`, import.meta.url), 'utf8')) as {
      chunks: unknown[]
    }
  ).chunks.length

/** Attributes that only say how a harness is wired, which React's DOM has no counterpart of. */
const BINDINGS = /^(phx-|data-phx-|data-sui-)/

/** From the loader trunk 0.20.3 writes, which calls wasm-bindgen's `init` the old way. */
const problemsOf = (page: Page) => {
  const problems = watch(page)
  return () => problems.filter((problem) => !problem.includes('using deprecated parameters for the initialization function'))
}

async function frameOf(page: Page): Promise<Frame> {
  const handle = await page.locator('#stage iframe').elementHandle()
  return (await handle!.contentFrame())!
}
const inFrame = (page: Page) => page.frameLocator('#stage iframe')

for (const renderer of ['leptos', 'phoenix'] as const) {
  test.describe(renderer, () => {
    test.skip(!process.env.LAB_HARNESSES!.split(',').includes(renderer), `no toolchain for ${renderer}`)

    const status = (page: Page) => page.locator('#status')
    const done = (page: Page, fixture: string) =>
      expect(status(page)).toContainText(`${renderer} · done · ${chunkCount(fixture)}/${chunkCount(fixture)} chunks`, {
        timeout: 30_000,
      })

    for (const fixture of ['product-advisor', 'sales-dashboard', 'messy']) {
      test(`${fixture}: the lab replays it to what React draws`, async ({ page }) => {
        const problems = problemsOf(page)
        const react = await page.context().newPage()
        await open(react, 'react', fixture)
        await finish(react)

        await page.goto(`/?renderer=${renderer}&fixture=${fixture}&speed=max`)
        // The whole status line, diagnostics included, as the lab shows React's.
        const expected = (await react.locator('#status').innerText()).replace('react', renderer)
        await expect(status(page)).toHaveText(expected, { timeout: 30_000 })
        expect(await semantics(await frameOf(page), BINDINGS)).toEqual(await semantics(react))
        expect(problems()).toEqual([])
      })
    }

    test('autoplay=0 delivers nothing, and the harness header is out of the way', async ({ page }) => {
      await page.goto(`/?renderer=${renderer}&fixture=messy&autoplay=0`)
      await expect(status(page)).toHaveText(`${renderer} · streaming · 0/${chunkCount('messy')} chunks · 0 diagnostics`)
      await expect(inFrame(page).locator('#stage .sui-root')).toHaveCount(1)
      await expect(inFrame(page).locator('.lab-bar')).toBeHidden()

      // Speed is not a way to start a replay.
      await page.getByRole('combobox', { name: 'Speed' }).selectOption('max')
      await page.waitForTimeout(500)
      await expect(status(page)).toContainText('streaming · 0/')
    })

    test('a change of speed mid-replay carries on from where the stream is', async ({ page }) => {
      const problems = problemsOf(page)
      await page.goto(`/?renderer=${renderer}&fixture=product-advisor&speed=0.25`)
      const slider = inFrame(page).getByRole('slider', { name: 'Budget (USD)' })
      await slider.focus({ timeout: 20_000 })
      await slider.press('End')
      await expect(slider).toHaveValue('2000')
      await expect(status(page)).toContainText('streaming')

      // Every chunk count the lab shows from here on: a restart would make one fall.
      await page.evaluate(() => {
        const element = document.getElementById('status')!
        const seen: number[] = []
        const read = () => {
          const fed = /(\d+)\/\d+ chunks/.exec(element.textContent!)
          if (fed) seen.push(Number(fed[1]))
        }
        read()
        new MutationObserver(read).observe(element, { childList: true, characterData: true, subtree: true })
        Object.assign(window, { seen })
      })
      await page.getByRole('combobox', { name: 'Speed' }).selectOption('max')
      await done(page, 'product-advisor')

      const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
      expect(seen[0]).toBeGreaterThan(0)
      expect(seen).toEqual([...seen].sort((a, b) => a - b))
      // The store was not made afresh: what the user chose is still there.
      await expect(slider).toHaveValue('2000')
      await expect(page).toHaveURL(/speed=max/)
      expect(problems()).toEqual([])
    })

    test("the lab's Replay starts the screen over", async ({ page }) => {
      const problems = problemsOf(page)
      await page.goto(`/?renderer=${renderer}&fixture=product-advisor&speed=max`)
      await done(page, 'product-advisor')
      const slider = inFrame(page).getByRole('slider', { name: 'Budget (USD)' })
      await slider.press('End')
      await expect(slider).toHaveValue('3000')
      await inFrame(page).getByRole('button', { name: 'Add all three' }).click()
      await expect(page.locator('#action')).toHaveText('Action: add-bundle from buy')

      await page.getByRole('button', { name: 'Replay' }).click()
      await expect(slider).toHaveValue('650')
      await done(page, 'product-advisor')
      await expect(inFrame(page).locator('#stage .sui-root')).toHaveCount(1)
      await expect(page.locator('#action')).toHaveText('')
      expect(problems()).toEqual([])
    })

    test('an action the host does not know is shown and named as unknown', async ({ page }) => {
      await page.goto(`/?renderer=${renderer}&fixture=messy&autoplay=0`)
      await expect(inFrame(page).locator('#stage .sui-root')).toHaveCount(1)
      await (await frameOf(page)).evaluate(async () => {
        const { lab } = window as unknown as { lab: { push(text: string): unknown } }
        await lab.push('{"op":"add","id":"x","type":"button","props":{"label":"Wipe","action":"format-disk"}}\n')
      })
      await inFrame(page).getByRole('button', { name: 'Wipe' }).click()
      await expect(page.locator('#action')).toHaveText('Action: format-disk from x (unknown to this host, nothing done)')
    })

    test('the lab picks the fixture the harness replays', async ({ page }) => {
      await page.goto(`/?renderer=${renderer}&speed=max`)
      await done(page, 'product-advisor')
      await page.getByRole('combobox', { name: 'Fixture' }).selectOption('sales-dashboard')
      await done(page, 'sales-dashboard')
      await expect(inFrame(page).getByRole('table', { name: 'Ranked by revenue' })).toBeVisible()
    })

    for (const scheme of ['light', 'dark'] as const) {
      test(`${scheme}: axe finds nothing in the lab and the frame in it`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
        await page.goto(`/?renderer=${renderer}&fixture=product-advisor&speed=max`)
        await done(page, 'product-advisor')
        const { violations } = await new AxeBuilder({ page }).analyze()
        expect(violations.flatMap((v) => v.nodes.map((node) => `${v.id}: ${node.target.join(' ')}`))).toEqual([])
      })
    }
  })
}
