import { expect, type Page } from '@playwright/test'

const APP_API = 'http://localhost:3001'
const STAND_IN = 'http://localhost:3960'

/**
 * Keeps the app off the owner's server. web-leptos has the address compiled in, so its calls are
 * sent on to the stand-in; the others were pointed there already, and any call that still goes to
 * 3001 is collected (and must be none).
 */
export async function openShop(page: Page, project: string) {
  const toOwnersServer: string[] = []
  await page.route(`${APP_API}/**`, (route) => {
    const url = route.request().url()
    if (project === 'web-leptos') return route.continue({ url: url.replace(APP_API, STAND_IN) })
    toOwnersServer.push(url)
    return route.abort()
  })
  await page.goto('/', { waitUntil: 'networkidle' })
  await expect(page.locator('main h3').first()).toBeVisible()
  // web-phoenix ignores clicks until its socket has joined.
  await page.waitForFunction(() => {
    const socket = (window as unknown as { liveSocket?: { isConnected(): boolean } }).liveSocket
    return !socket || socket.isConnected()
  })
  return toOwnersServer
}
