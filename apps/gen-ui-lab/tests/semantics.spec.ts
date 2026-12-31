import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { OTHERS, RENDERERS, feed, finish, open, remaining, semantics, watch, type Renderer } from './helpers'

const expected = (fixture: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/stream-ui/fixtures/expected/${fixture}.json`, import.meta.url), 'utf8')) as {
    root: ExpectedNode
  }
interface ExpectedNode {
  type: string
  children: ExpectedNode[]
}
const countTypes = (node: ExpectedNode, counts: Record<string, number> = {}) => {
  counts[node.type] = (counts[node.type] ?? 0) + 1
  for (const child of node.children) countTypes(child, counts)
  return counts
}

async function openBoth(page: Page, renderer: Renderer, fixture: string): Promise<[Page, Page]> {
  const other = await page.context().newPage()
  await open(page, 'react', fixture)
  await open(other, renderer, fixture)
  return [page, other]
}

for (const [fixture, step] of [
  ['product-advisor', 7],
  ['sales-dashboard', 7],
  ['messy', 3],
  ['stress-catalog', 197],
] as const) {
  for (const renderer of OTHERS) {
    test(`${fixture}: React and ${renderer} show the same thing at every checkpoint of the stream`, async ({ page }) => {
      const problems = watch(page)
      const [react, other] = await openBoth(page, renderer, fixture)
      const otherProblems = watch(other)

      while ((await remaining(react)) > 0) {
        await feed(react, step)
        await feed(other, step)
        expect(await semantics(other)).toEqual(await semantics(react))
      }
      await finish(react)
      await finish(other)
      expect(await semantics(other)).toEqual(await semantics(react))

      // Pixels too: one stylesheet and one DOM shape should leave nothing to tell them apart.
      // Without the lab's header, which names the renderer.
      const shot = async (of: Page) => {
        await of.addStyleTag({ content: '.lab-bar { display: none }' })
        return of.screenshot({ animations: 'disabled' })
      }
      expect((await shot(other)).equals(await shot(react)), 'the two renderers look different').toBe(true)

      expect([...problems, ...otherProblems]).toEqual([])
    })
  }
}

for (const renderer of RENDERERS) {
  test.describe(renderer, () => {
    for (const fixture of ['product-advisor', 'sales-dashboard', 'messy']) {
      test(`${fixture}: draws one element for every node the parser expects`, async ({ page }) => {
        await open(page, renderer, fixture)
        await finish(page)
        const counts = countTypes(expected(fixture).root)
        for (const [type, count] of Object.entries(counts)) {
          // A product card has a button of its own, which is not a `button` node.
          const selector = type === 'button' ? '#stage .sui-button:not(.sui-product button)' : `#stage .sui-${type}`
          await expect(page.locator(selector), type).toHaveCount(count)
        }
      })
    }

    test('product-advisor: formats prices, ratings and metrics as the contract says', async ({ page }) => {
      await open(page, renderer, 'product-advisor')
      await finish(page)
      const desk = page.getByRole('article', { name: 'Fold-flat oak desk' })
      await expect(desk).toContainText('$329.00')
      await expect(desk.getByRole('img', { name: 'Rated 4.6 out of 5' })).toHaveText('★ 4.6')
      await expect(desk.getByRole('button', { name: 'Add to cart' })).toHaveAccessibleDescription('Fold-flat oak desk')
      await expect(page.getByRole('article', { name: 'Mesh task chair' })).toContainText('$249.50')
      await expect(page.getByRole('slider', { name: 'Budget (USD)' })).toHaveValue('650')
      await expect(page.getByRole('slider', { name: 'Budget (USD)' })).toHaveAttribute('max', '3000')
      await expect(page.getByRole('combobox', { name: 'Room' }).locator('option')).toHaveText([
        'Where is the desk?',
        'Home office',
        'Bedroom corner',
        'Kitchen table',
      ])
      await expect(page.getByRole('group', { name: 'Your constraints' })).toBeVisible()
      await expect(page.locator('.sui-metric')).toContainText('623.5 USD')
      await expect(page.getByRole('heading', { level: 2, name: 'Build your desk setup' })).toBeVisible()
    })

    test('sales-dashboard: the table has its caption, headers and formatted cells', async ({ page }) => {
      await open(page, renderer, 'sales-dashboard')
      await finish(page)
      const table = page.getByRole('table', { name: 'Ranked by revenue' })
      await expect(table.getByRole('columnheader')).toHaveText(['Product', 'Units', 'Revenue', 'In stock'])
      await expect(table.locator('tbody tr')).toHaveCount(8)
      await expect(table.locator('tbody tr').first().locator('td')).toHaveText(['Fold-flat oak desk', '41', '13489', 'Yes'])
      // A null cell is empty, and markup in a string stays text.
      await expect(table.locator('tbody tr').nth(6).locator('td')).toHaveText(['Laptop stand <aluminium>', '51', '1785', ''])
    })

    test('every control has a name and works from the keyboard', async ({ page }) => {
      await open(page, renderer, 'product-advisor')
      await finish(page)
      for (const control of await page.locator('#stage :is(button, input, select)').all()) await expect(control).toHaveAccessibleName(/\S/)

      await page.getByRole('slider', { name: 'Budget (USD)' }).focus()
      await page.keyboard.press('ArrowLeft')
      await expect(page.getByRole('slider', { name: 'Budget (USD)' })).toHaveValue('600')
      await page.keyboard.press('Tab')
      await expect(page.getByRole('combobox', { name: 'Room' })).toBeFocused()

      await page.getByRole('button', { name: 'Add all three' }).focus()
      await page.keyboard.press('Enter')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Space')
      expect(await page.evaluate(() => window.lab!.actions)).toEqual([
        { id: 'buy', action: 'add-bundle' },
        { id: 'later', action: 'save' },
      ])
      await expect(page.locator('#action')).toHaveText('Action: save from later')
    })
  })
}
