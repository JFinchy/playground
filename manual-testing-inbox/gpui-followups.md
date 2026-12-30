# GPUI: subset fonts and product page layout

Branch: `JFinchy/gpui-followups`
Files changed: `apps/web-gpui/assets/fonts/`, `apps/web-gpui/src/storefront.rs`, `e2e/scripts/canvas-parity.ts`, `e2e/scripts/frames.ts`

## What to verify

The embedded fonts are now Latin-only and the product page's spacing changed. The
automated checks ran in headless Chromium; a person should look in a real browser.

## Steps

1. `pnpm --filter api-rest dev` (skip if something already answers on :3001).
2. `cd apps/web-gpui && trunk serve --release --no-autoreload`, then open
   <http://localhost:4008>.
3. Look over the grid and the cart drawer for missing or boxed characters, especially the
   **x** on a cart line and the arrow in **Back to Products**.
4. Open a product. Compare it with <http://localhost:4007> (`pnpm --filter web-vanilla dev`)
   on the same product.

## Pass criteria

No missing glyphs, and the back link, image, description and **Stock** line sit where
web-vanilla puts them.
