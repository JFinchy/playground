/**
 * The lab's half of hosting the Leptos and Phoenix harnesses, against a stand-in harness, so that
 * it is tested where there is neither Rust nor Elixir. `native/` tests the real ones.
 */
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { watch } from './helpers'

const HARNESSES = [
  { renderer: 'leptos', label: 'Leptos', port: 3698, start: 'pnpm --filter @techstore/stream-ui-leptos dev' },
  { renderer: 'phoenix', label: 'Phoenix', port: 3798, start: 'pnpm --filter @techstore/stream-ui-phoenix dev' },
] as const

/** Says what it was asked to show, reports what it hears, and posts what a test tells it to. */
const STAND_IN = `<!doctype html><html lang="en"><head><title>stand-in</title><link rel="icon" href="data:,"></head><body>
<main id="stage"><h2>stand-in harness</h2><p id="query"></p><ol id="heard"></ol></main>
<script>
  const host = new URLSearchParams(location.search).get('embed')
  window.say = (message) => parent.postMessage({ from: 'stream-ui-harness', ...message }, host)
  document.getElementById('query').textContent = location.search
  addEventListener('message', (event) => {
    if (event.origin !== host || event.source !== parent) return
    const item = document.createElement('li')
    item.textContent = JSON.stringify(event.data)
    document.getElementById('heard').append(item)
  })
  say({ type: 'state', status: 'streaming', fed: 3, total: 129, diagnostics: 0 })
</script></body></html>`

const serveStandIn = (page: Page, port: number) =>
  page.route(`http://127.0.0.1:${port}/**`, (route) => route.fulfill({ contentType: 'text/html', body: STAND_IN }))

const frameOf = (page: Page) => page.frameLocator('#stage iframe')
const say = (page: Page, message: object) =>
  frameOf(page)
    .locator('body')
    .evaluate((_, sent) => (window as unknown as { say(message: object): void }).say(sent), message)

for (const { renderer, label, port, start } of HARNESSES) {
  test.describe(renderer, () => {
    test('can be chosen beside the four JavaScript renderers', async ({ page }) => {
      await serveStandIn(page, port)
      await page.goto('/?fixture=messy&speed=4')
      await page.getByRole('navigation', { name: 'Renderer' }).getByRole('link', { name: label }).click()

      await expect(page).toHaveURL(new RegExp(`renderer=${renderer}`))
      await expect(page.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('#stage iframe')).toHaveAttribute('title', `${label} renderer`)
      await expect(page.locator('#status')).toHaveText(`${renderer} · streaming · 3/129 chunks · 0 diagnostics`)
    })

    test('is asked for the fixture, speed and autoplay the lab was', async ({ page }) => {
      const problems = watch(page)
      await serveStandIn(page, port)
      await page.goto(`/?renderer=${renderer}&fixture=sales-dashboard&speed=0.5&autoplay=0`)
      const query = new URLSearchParams(await frameOf(page).locator('#query').innerText())
      expect(Object.fromEntries(query)).toEqual({
        embed: new URL(page.url()).origin,
        fixture: 'sales-dashboard',
        speed: '0.5',
        autoplay: '0',
      })

      await page.getByRole('combobox', { name: 'Fixture' }).selectOption('messy')
      await expect(frameOf(page).locator('#query')).toContainText('fixture=messy')
      expect(problems).toEqual([])
    })

    test("is told when the lab's Speed and Replay controls are used", async ({ page }) => {
      await serveStandIn(page, port)
      await page.goto(`/?renderer=${renderer}`)
      await expect(page.locator('#status')).toContainText('streaming')

      await page.getByRole('combobox', { name: 'Speed' }).selectOption('max')
      await expect(page).toHaveURL(/speed=max/)
      await say(page, { type: 'action', nodeId: 'buy', action: 'add-bundle' })
      await page.getByRole('button', { name: 'Replay' }).click()

      await expect(frameOf(page).locator('#heard li')).toHaveText(['{"type":"speed","speed":"max"}', '{"type":"replay"}'])
      await expect(page.locator('#action')).toHaveText('')
    })

    test('has its actions judged by the lab, as any renderer does', async ({ page }) => {
      await serveStandIn(page, port)
      await page.goto(`/?renderer=${renderer}`)
      await expect(page.locator('#status')).toContainText('streaming')

      await say(page, { type: 'action', nodeId: 'later', action: 'save' })
      await expect(page.locator('#action')).toHaveText('Action: save from later')
      await say(page, { type: 'action', nodeId: 'x', action: 'format-disk' })
      await expect(page.locator('#action')).toHaveText('Action: format-disk from x (unknown to this host, nothing done)')
    })

    test('is the only one the lab listens to', async ({ page }) => {
      await serveStandIn(page, port)
      await page.goto(`/?renderer=${renderer}`)
      await expect(page.locator('#status')).toContainText('3/129')

      // From the right origin but the wrong window, and from the right window but not the protocol.
      await page.evaluate(() =>
        window.postMessage({ from: 'stream-ui-harness', type: 'state', status: 'done', fed: 1, total: 1, diagnostics: 0 }, '*'),
      )
      await say(page, { from: 'someone-else', type: 'state', status: 'failed', fed: 9, total: 9, diagnostics: 9 })
      await say(page, { type: 'action', nodeId: 'ok', action: 'save' })
      await expect(page.locator('#action')).toHaveText('Action: save from ok')
      await expect(page.locator('#status')).toHaveText(`${renderer} · streaming · 3/129 chunks · 0 diagnostics`)
    })

    test('says how to start its harness, and shows it once it answers', async ({ page }) => {
      let up = false
      await page.route(`http://127.0.0.1:${port}/**`, (route) =>
        up ? route.fulfill({ contentType: 'text/html', body: STAND_IN }) : route.abort('connectionrefused'),
      )
      await page.goto(`/?renderer=${renderer}`)

      await expect(page.locator('#status')).toHaveText(`${renderer} · harness not running`)
      await expect(page.locator('#stage')).toContainText(`port ${port}`)
      await expect(page.locator('#stage code')).toHaveText(start)
      await expect(page.locator('#stage iframe')).toHaveCount(0)

      up = true
      await expect(frameOf(page).getByRole('heading', { name: 'stand-in harness' })).toBeVisible()
      await expect(page.locator('#status')).toContainText('streaming')
      await expect(page.locator('#stage code')).toHaveCount(0)
    })

    test('stops saying the harness is not running once something answers, even silently', async ({ page }) => {
      let up = false
      await page.route(`http://127.0.0.1:${port}/**`, (route) =>
        up ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>mute</title>' }) : route.abort('connectionrefused'),
      )
      await page.goto(`/?renderer=${renderer}`)
      await expect(page.locator('#status')).toContainText('not running')
      up = true
      await expect(page.locator('#status')).toHaveText(`${renderer} · waiting for its harness`)
    })

    test('says that its numbers are not comparable with the others', async ({ page }) => {
      await serveStandIn(page, port)
      await page.goto(`/?renderer=${renderer}`)
      await expect(page.locator('#note')).toBeVisible()
      await expect(page.locator('#note')).toContainText('not comparable')
    })

    for (const scheme of ['light', 'dark'] as const) {
      test(`${scheme}: axe finds nothing in the lab while the harness is missing`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme })
        await page.route(`http://127.0.0.1:${port}/**`, (route) => route.abort('connectionrefused'))
        await page.goto(`/?renderer=${renderer}`)
        await expect(page.locator('#status')).toContainText('not running')
        const { violations } = await new AxeBuilder({ page }).analyze()
        expect(violations.map((violation) => violation.id)).toEqual([])
      })
    }
  })
}

test('the JavaScript renderers carry no such note', async ({ page }) => {
  await page.goto('/?renderer=vanilla&autoplay=0')
  await expect(page.locator('#status')).toContainText('vanilla ·')
  await expect(page.locator('#note')).toBeHidden()
  await expect(page.locator('#stage iframe')).toHaveCount(0)
})
