import { expect, test, type Page } from '@playwright/test'

const html = (page: Page) => page.locator('html')
const stored = (page: Page) =>
  page.evaluate(() => ({ session: { ...sessionStorage }, local: { ...localStorage }, cookie: document.cookie }))
const NOTHING = { session: {}, local: {}, cookie: '' }

/** Where every zone sits in the document, so scrolling does not count as a change. */
const layout = (page: Page) =>
  page.locator('[data-aui-zone]').evaluateAll((zones) =>
    zones.map((zone) => {
      const box = zone.getBoundingClientRect()
      return [zone.getAttribute('data-aui-zone'), box.x, box.y + scrollY, box.width, box.height]
    }),
  )

/** Scroll events come with real frames, which the fake clock does not drive. */
async function scrollTo(page: Page, y: number, clockMs: number) {
  await page.evaluate((top) => window.scrollTo(0, top), y)
  await page.waitForTimeout(40)
  await page.clock.runFor(clockMs)
}

/** Two minutes of unhurried reading, down the page. */
async function readCarefully(page: Page) {
  await page.clock.runFor(1_000)
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(200 + i * 3, 300)
    await scrollTo(page, i * 60, 10_000)
  }
}

async function skim(page: Page) {
  await page.clock.runFor(100)
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let i = 1; i <= 8; i++) await scrollTo(page, (height * i) / 8, 120)
  await page.clock.runFor(1_000)
}

const goToSpeaker = async (page: Page) => {
  await page.getByRole('link', { name: 'Drift speaker' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Drift speaker' })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.clock.install()
})

test('starts balanced, with content zones that do not depend on the rendering', async ({ page }) => {
  await page.goto('/')
  await expect(html(page)).toHaveAttribute('data-aui-state', 'balanced')
  const kinds = () =>
    page.locator('[data-aui-zone]').evaluateAll((z) => z.map((e) => e.getAttribute('data-aui-zone')))
  expect(await kinds()).toEqual(['summary', 'specs', 'price-breakdown', 'fine-print'])
})

test('layout does not change before a navigation', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const before = await layout(page)
  await page.evaluate(() => {
    const changes: string[] = []
    Object.assign(window, { changes })
    new MutationObserver((records) => {
      for (const r of records) changes.push(`${r.type} ${r.attributeName ?? r.target.nodeName}`)
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-aui-state', 'data-aui-friction'] })
    new MutationObserver((records) => {
      for (const r of records) changes.push(`view ${r.type}`)
    }).observe(document.querySelector('#view')!, { attributes: true, childList: true, subtree: true })
  })

  await readCarefully(page)
  await page.locator('[data-aui-zone="specs"] th:visible').first().selectText()
  await page.clock.runFor(2_000)

  // The evidence already says "detailed", and nothing has moved.
  await page.getByText('Why this layout?').click()
  await expect(page.locator('[data-aui-readout]')).toContainText('this page so far: balanced → detailed')
  expect(await page.evaluate(() => (window as unknown as { changes: string[] }).changes)).toEqual([])
  expect(await layout(page)).toEqual(before)
  await expect(html(page)).toHaveAttribute('data-aui-state', 'balanced')

  await goToSpeaker(page)
  await expect(html(page)).toHaveAttribute('data-aui-state', 'detailed')
  await expect(page.locator('.when-detailed', { hasText: 'This warranty does not cover' })).toBeVisible()
})

test('skimming leads to the compact rendering at the next navigation', async ({ page }) => {
  await page.goto('/')
  await skim(page)
  await expect(html(page)).toHaveAttribute('data-aui-state', 'balanced')
  await goToSpeaker(page)
  await expect(html(page)).toHaveAttribute('data-aui-state', 'compact')
  await expect(page.locator('[data-aui-zone="specs"] table:visible')).toHaveCount(0)
  // Text inside a closed disclosure is not counted as something to read.
  await page.clock.runFor(5_000)
  await page.getByText('Why this layout?').click()
  await page.clock.runFor(1_000)
  const words = /this page so far[\s\S]*of (\d+) detail words/.exec(await page.locator('[data-aui-readout]').innerText())
  expect(Number(words![1])).toBeLessThan(60)
})

test('rage clicks mark friction and do not escalate', async ({ page }) => {
  await page.goto('/')
  await readCarefully(page)
  const spot = page.locator('[data-aui-zone="fine-print"] h2')
  for (let i = 0; i < 5; i++) await spot.click({ delay: 10 })
  await goToSpeaker(page)
  await expect(html(page)).toHaveAttribute('data-aui-friction', 'high')
  await expect(html(page)).toHaveAttribute('data-aui-state', 'balanced')
  await expect(page.getByText('Stuck?')).toBeVisible()
})

test('a reload applies what the last page showed, before anything is read', async ({ page }) => {
  await page.goto('/')
  await readCarefully(page)
  await page.reload()
  await expect(html(page)).toHaveAttribute('data-aui-state', 'detailed')
})

test('opting out stores and applies nothing', async ({ page }) => {
  await page.goto('/')
  await readCarefully(page)
  await goToSpeaker(page)
  expect((await stored(page)).session).not.toEqual({})

  await page.evaluate(() => {
    const writes: string[] = []
    Object.assign(window, { writes })
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      writes.push(key)
      original.call(this, key, value)
    }
  })
  await page.getByRole('checkbox', { name: 'Adapt this page' }).uncheck()
  await expect(html(page)).not.toHaveAttribute('data-aui-state')
  expect(await stored(page)).toEqual(NOTHING)

  await readCarefully(page)
  await page.getByRole('link', { name: 'Aurora headphones' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Aurora headphones' })).toBeVisible()
  await expect(html(page)).not.toHaveAttribute('data-aui-state')
  await expect(html(page)).not.toHaveAttribute('data-aui-friction')
  expect(await stored(page)).toEqual(NOTHING)
  expect(await page.evaluate(() => (window as unknown as { writes: string[] }).writes)).toEqual([])

  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Adapt this page' })).not.toBeChecked()
  await readCarefully(page)
  await page.reload()
  await expect(html(page)).not.toHaveAttribute('data-aui-state')
  expect(await stored(page)).toEqual(NOTHING)
})

test('nothing is sent anywhere while reading and navigating', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await readCarefully(page)
  await goToSpeaker(page)
  expect(requests).toEqual([])
})

test('adapting does not move focus', async ({ page }) => {
  await page.goto('/')
  await readCarefully(page)
  const link = page.getByRole('link', { name: 'Drift speaker' })
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(html(page)).toHaveAttribute('data-aui-state', 'detailed')
  await expect(link).toBeFocused()
})

test('nothing animates when reduced motion is asked for', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await readCarefully(page)
  await goToSpeaker(page)
  await expect(html(page)).toHaveAttribute('data-aui-state', 'detailed')
  const moving = await page.evaluate(() => ({
    running: document.getAnimations().length,
    transitions: [...document.querySelectorAll('*')].filter((e) => getComputedStyle(e).transitionDuration !== '0s').length,
  }))
  expect(moving).toEqual({ running: 0, transitions: 0 })
})

test('the readout says why, and that the weights are unmeasured', async ({ page }) => {
  await page.goto('/')
  await skim(page)
  await goToSpeaker(page)
  await page.getByText('Why this layout?').click()
  const readout = page.locator('[data-aui-readout]')
  await expect(readout).toContainText('applied: compact')
  await expect(readout).toContainText('balanced → compact')
  await expect(readout).toContainText('scrollPace')
  await expect(readout).toContainText('No accuracy has been measured')
})

test('a damaged stored value is ignored', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(() =>
    sessionStorage.setItem(
      'techstore.adaptive-ui',
      JSON.stringify({ v: 1, classifier: { state: 'detailed', belief: 1, friction: 0, struggling: false }, last: {} }),
    ),
  )
  await page.goto('/')
  await expect(html(page)).toHaveAttribute('data-aui-state', 'detailed')
  await page.getByText('Why this layout?').click()
  await expect(page.locator('[data-aui-readout]')).toContainText('last navigation: none yet')
  expect(errors).toEqual([])
})
