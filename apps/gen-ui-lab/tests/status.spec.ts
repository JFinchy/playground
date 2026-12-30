import { expect, test, type Page } from '@playwright/test'
import { OTHERS, RENDERERS, finish, open, semantics, watch } from './helpers'

const push = (page: Page, ...ops: object[]) =>
  page.evaluate((text) => void window.lab!.ui.push(text), ops.map((op) => JSON.stringify(op) + '\n').join(''))

const NOTES = {
  failed: 'This screen could not be completed.',
  cancelled: 'This screen was cancelled.',
  truncated: 'This screen was cut off before it finished.',
} as const

for (const status of ['failed', 'cancelled', 'truncated'] as const) {
  for (const renderer of OTHERS) {
    test(`a ${status} screen says so in React and ${renderer}, until a reply continues it`, async ({ page }) => {
      const problems = watch(page)
      const other = await page.context().newPage()
      const otherProblems = watch(other)
      await open(page, 'react', 'product-advisor')
      await open(other, renderer, 'product-advisor')
      const both = [page, other]

      for (const of of both) {
        await push(of, { op: 'add', id: 't', type: 'text', props: { text: 'Half a screen' } })
        await of.evaluate((how) => void window.lab!.ui.end(how), status)
        await expect(of.locator('#stage .sui-root')).toHaveAttribute('data-status', status)
        await expect(of.locator('#stage .sui-status')).toHaveText(NOTES[status])
        await expect(of.locator('#stage .sui-status')).toHaveAttribute('role', 'status')
      }
      expect(await semantics(other)).toEqual(await semantics(page))
      // Without the lab's header, which names the renderer.
      const shot = async (of: Page) => {
        await of.addStyleTag({ content: '.lab-bar { display: none }' })
        return of.locator('#stage').screenshot({ animations: 'disabled' })
      }
      expect((await shot(other)).equals(await shot(page)), 'the two renderers look different').toBe(true)

      for (const of of both) {
        await of.evaluate(() => void window.lab!.ui.reopen())
        await push(of, { op: 'add', id: 'u', type: 'text', props: { text: 'and the rest' } })
        await expect(of.locator('#stage .sui-root')).toHaveAttribute('data-status', 'streaming')
        await expect(of.locator('#stage .sui-status')).toHaveCount(0)
        await expect(of.locator('#stage .sui-text')).toHaveText(['Half a screen', 'and the rest'])
      }
      expect(await semantics(other)).toEqual(await semantics(page))
      expect([...problems, ...otherProblems]).toEqual([])
    })
  }
}

for (const renderer of RENDERERS) {
  test(`${renderer}: a reply updates the finished screen in place, keeping focus and the user's choice`, async ({ page }) => {
    const problems = watch(page)
    await open(page, renderer, 'product-advisor')
    await finish(page)
    await expect(page.locator('#stage .sui-root')).toHaveAttribute('data-status', 'done')
    const slider = page.getByRole('slider', { name: 'Budget (USD)' })
    await slider.focus()
    await page.keyboard.press('Home')
    await expect(slider).toHaveValue('200')

    await page.evaluate(() => void window.lab!.ui.reopen())
    await push(
      page,
      { op: 'screen', v: 1, id: 'product-advisor' },
      { op: 'set', id: 'budget', props: { value: 900 } },
      { op: 'set', id: 'total', props: { value: 45 } },
    )
    await page.evaluate(() => void window.lab!.ui.end())

    await expect(page.locator('.sui-metric')).toContainText('45 USD')
    await expect(slider).toHaveValue('200')
    await expect(slider).toBeFocused()
    expect(problems).toEqual([])
  })
}
