/**
 * Driving a storefront by what is on screen, for tools that must work on an app
 * with no DOM. The storefronts share one layout at 1280x900 (`pnpm parity`
 * enforces the grid), so the same point is the first Add button in all of them.
 */
import type { Page } from "@playwright/test";

export const VIEWPORT = { width: 1280, height: 900 };

/**
 * The first card's Add button, in every app; and the header's cart button in
 * web-vanilla and web-gpui (React and Solid have a render counter after theirs).
 */
export const FIRST_ADD = { x: 264, y: 417 };
export const OPEN_CART = { x: 1244, y: 32 };

/**
 * Headless Chromium exposes WebGPU only with these; without them GPUI falls
 * back to WebGL2, which takes a second longer to its first products.
 */
export const GPU_ARGS = [
  "--enable-unsafe-webgpu",
  "--enable-features=Vulkan,WebGPU",
  ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
];

/** Waits until two screenshots 300 ms apart are identical. */
export async function still(page: Page, capMs = 15_000): Promise<Buffer> {
  await page.waitForLoadState("networkidle").catch(() => {});
  const deadline = Date.now() + capMs;
  let previous = await page.screenshot();
  for (;;) {
    await page.waitForTimeout(300);
    const next = await page.screenshot();
    if (next.equals(previous)) return next;
    if (Date.now() > deadline) throw new Error(`the screen never settled: ${page.url()}`);
    previous = next;
  }
}
