import { expect, test, type Locator, type Page } from '@playwright/test'
import { RENDERERS, expectRenderer, feed, feedUntil, finish, open, watch } from './helpers'

/** Mark the focused element, to ask later whether focus is on that same element and not a twin. */
const mark = (locator: Locator) => locator.evaluate((element) => Object.assign(element, { marked: true }))
const focusedIsMarked = (page: Page) => page.evaluate(() => (document.activeElement as Element & { marked?: boolean })?.marked === true)

for (const renderer of RENDERERS) {
  test.describe(renderer, () => {
    test('a slider moved mid-stream keeps its value when the stream revises it', async ({ page }) => {
      const problems = watch(page)
      await open(page, renderer, 'product-advisor')
      const slider = page.getByRole('slider', { name: 'Budget (USD)' })
      await feedUntil(page, '#stage input[type=range]')
      await expect(slider).toHaveValue('800')
      await expect(slider).toHaveAttribute('max', '2000')

      await slider.focus()
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
      await expect(slider).toHaveValue('1000')

      await finish(page)
      // The stream set value 650 and max 3000 after the user moved it.
      await expect(slider).toHaveAttribute('max', '3000')
      await expect(slider).toHaveValue('1000')
      await expect(page.locator('.sui-slider .sui-output')).toHaveText('1000')
      expect(problems).toEqual([])
    })

    test('a choice made mid-stream survives more options arriving', async ({ page }) => {
      await open(page, renderer, 'product-advisor')
      const room = page.getByRole('combobox', { name: 'Room' })
      await feedUntil(page, '#stage option[value="Home office"]')
      await expect(room.locator('option')).toHaveCount(2)
      await room.selectOption('Home office')
      await finish(page)
      await expect(room.locator('option')).toHaveCount(4)
      await expect(room).toHaveValue('Home office')
    })

    for (const [what, selector] of [
      ['slider', '#stage input[type=range]'],
      ['select', '#stage select'],
      ['product button', '#stage .sui-product button'],
    ] as const) {
      test(`a focused ${what} keeps focus while later chunks arrive`, async ({ page }) => {
        await open(page, renderer, 'product-advisor')
        await feedUntil(page, selector)
        const control = page.locator(selector).first()
        await control.focus()
        await mark(control)
        // One at a time: a renderer that rebuilt on any chunk would lose it.
        for (let i = 0; i < 40; i++) {
          await feed(page, 1)
          expect(await focusedIsMarked(page)).toBe(true)
        }
        await finish(page)
        expect(await focusedIsMarked(page)).toBe(true)
      })
    }

    test('focus survives a thousand nodes arriving around it', async ({ page }) => {
      await open(page, renderer, 'stress-catalog')
      await feedUntil(page, '#stage .sui-product button')
      const button = page.locator('#stage .sui-product button').first()
      await button.focus()
      await mark(button)
      await finish(page)
      expect(await focusedIsMarked(page)).toBe(true)
    })

    test('a slider held during a timed replay keeps its value', async ({ page }) => {
      await page.goto(`/?renderer=${renderer}&fixture=product-advisor&speed=1`)
      await expectRenderer(page, renderer)
      const slider = page.getByRole('slider', { name: 'Budget (USD)' })
      await slider.focus()
      await page.keyboard.press('End')
      await expect(page.locator('#status')).toContainText('streaming')
      await expect(page.locator('#status')).toContainText('done', { timeout: 15_000 })
      await expect(slider).toHaveValue('2000')
      await expect(slider).toBeFocused()
    })

    test('changing speed mid-replay delivers every chunk once, and Replay starts over', async ({ page }) => {
      await page.goto(`/?renderer=${renderer}&fixture=sales-dashboard&speed=0.5`)
      await expectRenderer(page, renderer)
      await expect(page.locator('#stage .sui-metric')).toHaveCount(4)
      await page.getByRole('combobox', { name: 'Speed' }).selectOption('max')
      await expect(page.locator('#status')).toContainText('done · 129/129 chunks · 0 diagnostics')
      await expect(page.locator('#stage tbody tr')).toHaveCount(8)

      await page.getByRole('button', { name: 'Replay' }).click()
      await expect(page.locator('#status')).toContainText('done · 129/129 chunks · 0 diagnostics')
      await expect(page.locator('#stage .sui-root')).toHaveCount(1)
      await expect(page.locator('#stage tbody tr')).toHaveCount(8)
    })
  })
}
