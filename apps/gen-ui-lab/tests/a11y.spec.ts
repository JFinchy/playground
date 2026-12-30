/**
 * Accessibility of the four renderers the lab hosts: axe-core on what each fixture draws, in
 * both color schemes, and every control operated with the keyboard alone.
 */
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { RENDERERS, feed, finish, open, remaining } from './helpers'

/** The same rules as e2e/a11y.ts. No rule is disabled. */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

/** One line per failing element, so that a failure says what to fix. */
async function violations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  return results.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} ${n.any[0]?.message ?? v.help}`))
}

for (const renderer of RENDERERS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${renderer}, ${scheme}: axe finds nothing in any fixture, mid-stream or at the end`, async ({ page }) => {
      test.slow()
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      // Not stress-catalog: the same components by the thousand, at twenty times the run time.
      for (const fixture of ['product-advisor', 'sales-dashboard', 'messy']) {
        await open(page, renderer, fixture)
        await feed(page, Math.floor((await remaining(page)) / 2))
        expect(await violations(page), `${fixture}, half way`).toEqual([])
        await finish(page)
        expect(await violations(page), `${fixture}, finished`).toEqual([])
      }
    })
  }

  test(`${renderer}: every control can be reached and used with the keyboard`, async ({ page }) => {
    await open(page, renderer, 'product-advisor')
    await finish(page)
    const controls = page.locator('#stage :is(button, input, select):not([disabled])')
    const count = await controls.count()
    expect(count).toBeGreaterThan(3)

    // Tab from the last control of the lab's own header, through the stage.
    await page.locator('#replay').focus()
    const kinds = new Set<string>()
    for (let i = 0; i < count; i++) {
      await page.keyboard.press('Tab')
      const control = controls.nth(i)
      await expect(control, `stop ${i + 1} of ${count}`).toBeFocused()
      await expect(control).toHaveAccessibleName(/\S/)
      expect(await control.evaluate((el) => getComputedStyle(el).outlineStyle), 'no focus outline').not.toBe('none')

      const kind = await control.evaluate((el) => el.localName)
      kinds.add(kind)
      if (kind === 'button') {
        const before = await page.evaluate(() => window.lab!.actions.length)
        await page.keyboard.press('Enter')
        expect(await page.evaluate(() => window.lab!.actions.length), 'Enter did nothing').toBe(before + 1)
      } else if (kind === 'input') {
        const before = await control.inputValue()
        await page.keyboard.press('ArrowRight')
        await expect(control, 'the arrow key did nothing').not.toHaveValue(before)
      }
    }
    expect([...kinds].sort()).toEqual(['button', 'input', 'select'])
  })
}
