import { expect, test } from '@playwright/test'
import { openShop } from './shop'

/* The same apps in a browser without the API, which is nearly every shopper's. */
test('without WebMCP the app shops as before and never fetches the tools', async ({ page }, { project }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    // web-svelte has no favicon, which is not this test's business.
    if (message.type() === 'error' && !message.location().url.includes('/favicon.')) errors.push(message.text())
  })
  const scripts: Promise<string>[] = []
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') scripts.push(response.text())
  })

  await openShop(page, project.name)
  expect(await page.evaluate(() => 'modelContext' in document || 'toolManager' in window)).toBe(false)
  await page.getByRole('button', { name: 'Add', exact: true }).first().click()
  await expect(page.locator('button[aria-label="Open cart"] span')).toHaveText('1')

  // web-phoenix bundles to one file with no code splitting, so there the code is downloaded.
  if (project.name !== 'web-phoenix') {
    expect((await Promise.all(scripts)).filter((source) => source.includes('search_products'))).toEqual([])
  }
  expect(errors).toEqual([])
})
