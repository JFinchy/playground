import type { Page } from "@playwright/test";

/**
 * A flat placeholder standing in for every remote product image.
 *
 * The seeded URLs (picsum.photos/seed/N/200/200) are deterministic in *content*,
 * but they are still live network requests: a baseline that depends on them
 * depends on picsum being reachable and on when each image finishes decoding.
 * Stubbing makes capture offline and removes the load-timing race.
 */
const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
  '<rect width="200" height="200" fill="#d4d4d8"/></svg>';

/** Serve every remote product image from memory. Shared with the audit runner. */
export async function stubRemoteImages(page: Page): Promise<void> {
  await page.route(/picsum\.photos/, (route) =>
    route.fulfill({ status: 200, contentType: "image/svg+xml", body: PLACEHOLDER_SVG }),
  );
}

/** Everything that must be true before a screenshot is worth comparing. */
export async function stabilize(page: Page): Promise<void> {
  await stubRemoteImages(page);

  // Kill animations and transitions outright — a capture taken mid-transition
  // differs from one taken after it, and neither is more correct.
  await page.addStyleTag({
    content: `*, *::before, *::after {
      animation: none !important;
      transition: none !important;
      caret-color: transparent !important;
      scroll-behavior: auto !important;
    }`,
  }).catch(() => {
    // addStyleTag fails if the document is not ready; the screenshot is still
    // usable without it, so this is not worth failing the run over.
  });
}

/** Waits for fonts and images to settle. Called after navigation. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page
    .evaluate(async () => {
      await document.fonts.ready;
      const pending = Array.from(document.images).filter((img) => !img.complete);
      await Promise.all(
        pending.map(
          (img) =>
            new Promise<void>((resolve) => {
              img.addEventListener("load", () => resolve(), { once: true });
              img.addEventListener("error", () => resolve(), { once: true });
            }),
        ),
      );
    })
    .catch(() => {});
}
