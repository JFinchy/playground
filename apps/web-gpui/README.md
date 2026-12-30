# web-gpui

The TechStore storefront in [GPUI](https://gpui.rs), Zed's Rust UI framework, running
in the browser as WebAssembly. It is the repo's only app with **no DOM**: GPUI lays the
page out with Taffy and paints every pixel into one `<canvas>` through WebGPU, or WebGL2
when WebGPU is missing. Step 1 of [#25](https://github.com/JFinchy/playground/issues/25).

![The GPUI storefront at 1280x900: header with the cart badge at 1, a four-column grid of product cards](../../docs/images/gpui-storefront.png)

## Run it

```bash
pnpm --filter api-rest dev               # the catalogue, on :3001
cd apps/web-gpui && trunk serve          # http://localhost:4008 (first build: a few minutes)
trunk serve --release --no-autoreload    # what the numbers below were measured on
```

`rust-toolchain.toml` pins Rust 1.100.0; rustup installs it on first use. Older stables
fail inside `gpui-macros` (`str::trim_prefix` is still unstable on 1.97).

| | |
| --- | --- |
| GPUI | `gpui`, `gpui_platform`, `gpui_platform_web` **=0.3.0** (crates.io, 2026-12-09), exact pins, `Cargo.lock` committed |
| Build | trunk 0.20.3, `wasm-bindgen` 0.2.130, release profile `opt-level = "z"`, LTO, `wasm-opt -Oz` |
| Threads | Single-threaded (`WebPlatform::new(false)`, `default-features = false`) |
| Data | `GET :3001/products` and `/products/:id` through GPUI's `FetchHttpClient` (browser `fetch`) |
| Font | Inter 4.1 (SIL OFL 1.1, `assets/fonts/OFL.txt`), from the [rsms/inter v4.1 release](https://github.com/rsms/inter/releases/tag/v4.1), static TTFs from `extras/ttf/` |

## What works

Everything web-vanilla does, measured against it at 1280x900:

- [x] Header: "TechStore GPUI" (blue-600, black weight; "GPUI" light gray-400), Shop
      link, cart button with the red count badge.
- [x] Product grid: 4 columns at 1280px (3 from 768px, 1 below), white cards, gray-200
      border, rounded-xl, `shadow-sm` (hover `shadow-md`), title, description clamped to
      two lines, price as `$107`, blue Add button with hover.
- [x] **Real product images.** GPUI's `img()` loads the picsum URLs through the fetch
      client (picsum sends `Access-Control-Allow-Origin: *`), with `object-fit: cover`
      and rounded top corners.
- [x] Cart drawer, 384px, slides in and out from the right over 300 ms: "Shopping Cart"
      and Close, the orange "Time Remaining: 5:00" row counting down from the first add
      and emptying the cart at 0, "Active Strategy: GPUI ENTITIES", line items with
      quantity, line total and ×, promo field (SAVE10 = 10%, MINUS20 = $20 off, checked
      after 1 s; invalid codes say so), subtotal, discount, total, Checkout, and a 50%
      black backdrop that closes the drawer.
- [x] Product page at `/product/:id`: fetched from `/products/:id`, square image, title,
      price, description, stock, strategy box, Add to Cart. The URL is updated with
      `history.pushState`, back/forward work, and a deep link loads straight into it.
- [x] Cart persisted in `localStorage` (`cart-gpui`); a reload mid-countdown keeps counting.

The cart is a GPUI `Entity<Cart>`; the storefront view observes it, and `cx.notify()`
schedules a repaint of the whole window. There is no diffing step: GPUI rebuilds the
element tree each frame it draws and paints it.

## Measurements

Release build, measured 2026-12-29 on an Apple Silicon laptop, headless Chromium from
Playwright 1.62. Script: `e2e/scripts/gpui-probe.ts`.

### Download size

| File | raw | gzip -9 |
| --- | ---: | ---: |
| `web-gpui_bg.wasm` | 8,716 KB | 3,355 KB |
| &nbsp;&nbsp;of which the five embedded Inter TTFs | 520 KB | 229 KB |
| `web-gpui.js` (wasm-bindgen glue) | 165 KB | 24 KB |
| `index.html` | 1 KB | 1 KB |
| **Total** | **8,882 KB** | **3,380 KB** |

About 16x web-leptos (206 KB gzip). Without the fonts the code alone is about 8.2 MB raw
and 3.1 MB gzip: GPUI, wgpu (WebGPU and a WebGL2 backend), cosmic-text and its shaper,
the `image` decoders, resvg for SVG, and Taffy. The fonts are a cost no DOM app pays:
the canvas cannot use the system font, so every glyph ships with the app. They are cut to
Latin (`assets/fonts/subset.sh`), which took them from 999 KB to 229 KB gzip; a character
outside that set, such as one typed into the promo field, will not draw.

### Time to first frame

Marks are set from inside the app on the animation frame after GPUI's render
(`performance.mark`, read by the probe). ms from navigation start, 7 runs, median
(fastest–slowest), served by `trunk serve --release` on localhost:

| | WebGPU | WebGL2 fallback |
| --- | ---: | ---: |
| `.wasm` downloaded | 28 (24–71) | 27 (22–82) |
| First frame (header, "Loading products...") | 101 (99–203) | 193 (189–246) |
| First frame with the 50 products laid out | 172 (167–333) | 1,421 (1,404–1,473) |
| Add click (by coordinates) to the next frame | 14 (13–26) | 86 (13–150) |

For scale, web-vanilla's production FCP is 44 ms and its LCP 80 ms in the README bench.
On localhost the download is nearly free, so most of the WebGPU number is compiling and
instantiating 8.7 MB of WASM plus GPU setup. Over a real network the 3.4 MB gzip download
comes first. The WebGL2 path takes over a second longer to the products frame; the
probe does not say where (shader compilation through ANGLE is the likely suspect). The
click column includes Playwright's own round trips, so read it as an upper bound.

### WebGPU or WebGL2 in headless Chromium

**Both, depending on flags.** GPUI tries WebGPU first and logs what it got:

- Playwright's default headless Chromium has no WebGPU adapter. GPUI logs `WebGPU
  initialization failed; falling back to WebGL2: browser WebGPU probe did not return a
  usable adapter`, then `Browser graphics initialized successfully with Gl`.
- With `--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU --use-angle=metal` it logs
  `selected=BrowserWebGpu` and uses WebGPU.

Any harness that wants the numbers above has to pass those flags, and on Linux CI the
flags (and whether there is a usable adapter at all) will differ.

### COOP/COEP

**Not needed for this build.** The page is not cross-origin isolated
(`crossOriginIsolated` is `false`) and works. That is because it is GPUI's
single-threaded web platform. The default `multithreaded` feature of `gpui_platform` /
`gpui_platform_web` runs background work in Web Workers sharing WebAssembly memory, which
needs `SharedArrayBuffer` and therefore `Cross-Origin-Opener-Policy: same-origin` plus
`Cross-Origin-Embedder-Policy: require-corp` on the page (and on any iframe embedding it,
such as the compare page). It also needs a nightly toolchain with `build-std` and
`-C target-feature=+atomics` (see GPUI's `hello_web` example). Not built here: the
storefront has no background work worth a thread. Under `require-corp` the picsum images
would also need CORS or CORP headers, which picsum does send.

## Automation and accessibility

**Playwright's `getByRole` finds nothing.** Checked on the running app
(`e2e/scripts/gpui-probe.ts`):

- The DOM under `<body>` is one 1280x900 `<canvas>`, a 7x7 `<textarea>` (GPUI's hidden
  IME mirror, which receives keyboard input) and four empty 0x0 `<div>`s.
- `getByRole('button', { name: 'Add' })`: **0 matches**. `getByText('Tech Gadget 1')`: 0.
- Playwright's ARIA snapshot of `<body>` is a single unnamed `- textbox` (the IME textarea).
- Chromium's own accessibility tree (CDP `Accessibility.getFullAXTree`): `RootWebArea
  "TechStore GPUI"`, `Canvas ""`, `textbox ""`, `generic ""`. No buttons, no text, no
  product names.

GPUI 0.3 has an accessibility API (`.role()`, `.aria_label()`, AccessKit), but its docs
list adapters for macOS, Windows and Linux only, and `gpui_platform_web` contains no
AccessKit or ARIA code. In the browser, a screen reader sees an empty canvas.

**How the Add click was automated:** by coordinates. GPUI reproduces web-vanilla's layout
at 1280px, so the first card's Add button is at (264, 417) and the cart button at
(1244, 32), the same points as in web-vanilla. `page.mouse.click(264, 417)` adds the item.
To confirm a click landed without a DOM, the app exports two read-only functions through
wasm-bindgen, `window.wasmBindings.cart_count()` and `product_count()`; the probe waits
for `cart_count()` to rise and then one `requestAnimationFrame`. Typing into the promo
field works the same way: click its coordinates (GPUI focuses its hidden textarea), then
`page.keyboard.type("save10")` and Enter.

## Compared with web-vanilla, by eye

Same layout to within a pixel or two: header height and border, container width and
padding, the 4x294px grid with 24px gaps, card heights (about 355px), image area, button sizes
and colours, drawer width, rows, footer and backdrop all line up. The differences:

- **Font.** web-vanilla uses the system font (San Francisco on macOS); GPUI cannot reach
  system fonts from the canvas, so it draws Inter. Widths of text runs differ slightly.
- **No `tracking-tight`** on the logo (GPUI 0.3 has no letter-spacing), so "TechStore
  GPUI" is a little wider.
- **"Active Strategy" is not monospace** (no mono font bundled, to save another 300 KB).
- **Images:** GPUI loads all of them eagerly; web-vanilla's screenshot shows gray
  placeholders for images the browser had not decoded yet.
- Glyph rasterisation is GPUI's (cosmic-text + swash), not the browser's, so anti-aliasing
  differs everywhere. A pixel diff against the other apps will never reach the parity
  job's 2% threshold on text-heavy regions; which is why `pnpm parity:canvas`
  compares averaged blocks instead.

## Parity and benchmarks

`pnpm parity:canvas --check` compares this app with web-vanilla on the home page, open
cart and product page, averaging 8x8 blocks first so that font differences wash out. On
2026-12-29: 0.8%, 0.5% and 0.9% of blocks differ (limit 1.5%). Its first run found the
product page's description 13px off and its image 3px high: web-vanilla writes
`prose prose-sm` there with no typography plugin, so it is plain 16px text.

`pnpm bench:frames` times every app from screencast frames. Same day, 7 rounds: products
on screen in 182 ms (web-vanilla 59 ms), press to cart badge in 19 ms (web-vanilla 16 ms,
ranges overlap). Table in the [root README](../../README.md#on-screen-every-app-canvas-included-pnpm-benchframes).

## What was hard, and what didn't work

- **Published 0.3.0 is not `main`.** GPUI's repo already draws variable fonts at their
  named weights, but the released `gpui_renderer_wgpu` 0.3.0 draws a variable face at its
  default weight only. The first build used `InterVariable.ttf` (859 KB) and every bold
  label came out regular. The app now embeds five static weights (520 KB, cut to Latin).
- **Rust 1.100.** `gpui-macros` 0.3.0 uses `str::trim_prefix`, unstable on Rust 1.97 (the
  local default). Hence the per-app `rust-toolchain.toml` and the pinned CI toolchain.
- **No text input widget.** GPUI ships none; its `input.rs` example is about 900 lines
  built on `EntityInputHandler`. The promo field here is a focusable div with an `on_key_down`
  handler: typing, Backspace and Enter work; no cursor movement, selection, paste or IME
  composition.
- **API churn.** `cx.open_window` returns a `Task` in 0.3 (most snippets online show the
  older synchronous `Result`). Docs.rs for 0.3.0 is the only reliable reference.
- **Animations are manual.** There is no CSS transition; the drawer slide is a
  `with_animation` keyed on an open/close counter so it restarts on each toggle.
- **Not measured:** memory, frame time while scrolling, a desktop build, the
  multithreaded web build.
- **Harness:** the app is not in `APPS` in `e2e/apps.ts`, because the DOM parity job and
  the DOM benchmarks would find nothing. It is in `CANVAS_APPS`, for the two tools below.
  The compare page's `postMessage` bridge and the devtools overlay (both DOM
  `MutationObserver` based) are not wired in; they would see nothing.
