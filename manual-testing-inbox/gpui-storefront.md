# GPUI storefront on WebAssembly

Branch: `JFinchy/web-gpui`
Files changed: `apps/web-gpui/` (new), `e2e/scripts/gpui-probe.ts`, `.github/workflows/ci.yml`
(new `gpui` job), `README.md`, `docs/ROADMAP.md`, `docs/images/gpui-storefront.png`

## What to verify

The GPUI app draws the whole storefront into a canvas, so none of the DOM-based checks
(parity, bench, `getByRole`) can see it. Only a person looking at it in a real, focused
browser tab can confirm it behaves like web-vanilla. The automated probe ran in headless
Chromium only.

## Steps

1. `pnpm --filter api-rest dev` (skip if something already answers on :3001).
2. `cd apps/web-gpui && trunk serve --release --no-autoreload`. The first build takes a
   few minutes; rustup installs Rust 1.100.0 on first use.
3. Open <http://localhost:4008> in Chrome, and in a second tab <http://localhost:4007>
   (web-vanilla, `pnpm --filter web-vanilla dev`) to compare.
4. In the console, find the line `Browser graphics initialized successfully with ...`
   (`BrowserWebGpu` in desktop Chrome).
5. Click **Add** on two products, one of them twice. The badge reads 3.
6. Click the cart icon. The drawer slides in; "Time Remaining" counts down from 5:00.
7. Click the promo field, type `save10`, press Enter. After about 1 s: "Code SAVE10
   applied!" and a 10% discount. **Remove**, then try `MINUS20` with **Apply**, then
   `nope` (shows "Invalid code").
8. Click × on a line item; the totals update. Click the dark backdrop; the drawer closes.
9. Click a product title. The URL becomes `/product/<id>` and the product page shows.
   Click **Add to Cart**, then the browser Back button: the grid comes back.
10. Reload mid-countdown: the cart and the timer survive.
11. Resize the window below 1024px and below 768px: 3 columns, then 1.
12. Optional: in Firefox or Safari, check what loads (WebGPU, WebGL2, or an error).

## Pass criteria

Every step behaves as written, the page looks like web-vanilla apart from the font
(Inter instead of the system font) and anti-aliasing, scrolling the grid is smooth, and
the console shows no errors besides trunk's `integrity` warning.
