import { expect, test } from "@playwright/test";
import { baseUrl, routeSlug, selectedApps } from "../apps";
import { settle, stabilize } from "../stabilize";

/**
 * Per-app visual baselines.
 *
 * Each app is compared against **its own** stored screenshot, so this catches
 * "did this app's appearance change" over time. It deliberately does NOT compare
 * apps to each other: they use different styling engines by design (Tailwind,
 * Panda, UnoCSS, CSS Modules, daisyUI), so a cross-app pixel diff would fail on
 * differences that were chosen on purpose. Use the contact sheet for that.
 *
 *   pnpm test:visual                      # all apps
 *   APPS=web-react pnpm test:visual       # one app
 *   pnpm test:visual:update               # accept current rendering as the baseline
 */
for (const app of selectedApps()) {
  test.describe(app.name, () => {
    for (const route of app.routes) {
      test(`${routeSlug(route)} matches its baseline`, async ({ page }) => {
        await stabilize(page);

        const response = await page.goto(`${baseUrl(app)}${route}`, {
          waitUntil: "domcontentloaded",
        });

        // A 200 that renders a framework error page is still a failure, but an
        // outright 4xx/5xx should say so plainly rather than diffing an error page.
        expect(response, `no response from ${app.name}${route}`).not.toBeNull();
        expect(
          response!.status(),
          `${app.name}${route} returned HTTP ${response!.status()}`,
        ).toBeLessThan(400);

        await settle(page);

        await expect(page).toHaveScreenshot(`${app.name}-${routeSlug(route)}.png`, {
          fullPage: true,
          mask: (app.mask ?? []).map((selector) => page.locator(selector)),
        });
      });
    }
  });
}
