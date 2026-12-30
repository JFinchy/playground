# @techstore/webmcp

The storefront's actions as [WebMCP](https://webmachinelearning.github.io/webmcp/) tools, so an
agent in the browser can call them instead of guessing at buttons. Where the browser has no WebMCP
API, registering does nothing.

| Tool | Does | Input |
| --- | --- | --- |
| `search_products` | Lists products matching every word | `query?`, `limit?` (1-10) |
| `view_product` | Opens a product page and reads it | `productId` |
| `add_to_cart` | Presses "Add" `quantity` times | `productId`, `quantity?` (1-10) |
| `open_cart` | Opens the drawer and reads it | none |
| `apply_promo` | Types a code and presses "Apply" | `code` |

Every call resolves to `{ ok: true, ... }` or `{ ok: false, error }`.

## Status of WebMCP (checked 29 December 2026)

It is a draft, and it moves quickly. Check again before relying on any of this.

- **Draft spec** (Community Group report dated 29 December 2026, not a W3C standard): the API is
  `window.toolManager.registerTool({ name, execute, signal, naturalLanguageProperties })`. This
  replaced `document.modelContext` in commit `#416` on 14 December. No browser I tried has it.
- **Chrome**: an origin trial from Chrome 149 implements `document.modelContext.registerTool(tool,
  { signal })`. `navigator.modelContext` was removed in Chrome 152. Chrome Status lists shipping as
  "Proposed" (milestone 162), so there is no commitment to ship.
- **Others**: Mozilla's position is positive, WebKit's is "oppose".
- Sources: [Chrome docs](https://developer.chrome.com/docs/ai/webmcp),
  [API updates](https://developer.chrome.com/docs/ai/webmcp/updates),
  [Chrome Status](https://chromestatus.com/feature/5117755740913664).

The package registers on `document.modelContext` if the browser has it, else on
`window.toolManager`. `navigator.modelContext` is not used.

To try it in your own Chrome, set `chrome://flags/#enable-webmcp-testing` to Enabled and relaunch.
A deployed site needs an origin trial token.

## What was and was not tested

| What | How |
| --- | --- |
| Registering, discovery, execution, unregistering on `document.modelContext` | **Real implementation**: Chromium 151 (Playwright's) and Google Chrome 159, both started with `--enable-blink-features=WebMCP`, driven through `getTools()` / `executeTool()` |
| All seven storefronts registering their own tools, and the five tools on their markup | **Real implementation** and the real apps: Playwright's Chromium with the flag, a stand-in catalogue (`pnpm test:storefronts`). web-leptos and web-phoenix as production builds; they are opt-in |
| The same apps without the API: no error, "Add" still works, tools never fetched | Same run. web-phoenix downloads them (see below) |
| `window.toolManager` (the draft's shape) | **Test double only**. Written from the spec text; nothing implements it here |
| The launch switch a user would set (`chrome://flags`), and an origin trial token | **Not tested** |
| An actual agent (Gemini in Chrome, an extension) choosing and calling the tools | **Not tested** |

What the real implementation was seen to do, which the design relies on:

- It does **not** check input against `inputSchema`. The package checks every input itself.
- A thrown error reaches the caller as a generic message. That is why failures are returned.
- Chromium 151 passes `execute` no `AbortSignal`, so a cancelled call cannot be stopped there.

`@techstore/webmcp/testing` exports `installWebMcpDouble(window, 'chrome' | 'draft')`, which copies
those behaviors.

## Use

The storefronts import only the check for the API, which fetches the rest where there is one:

```ts
import { initWebMcp } from '@techstore/webmcp/lazy'

void initWebMcp()
```

It takes the options of `registerStorefrontTools` and resolves its result, or `null` without the
API. Neither rejects. `registerStorefrontTools` from `@techstore/webmcp` is the eager form; it
returns `{ surface, toolNames, errors, unregister }`. In a component, pass a signal and abort it on
unmount:

```ts
useEffect(() => {
  const controller = new AbortController()
  void initWebMcp({ signal: controller.signal })
  return () => controller.abort()
}, [])
```

### Where each app opts in

| App | Where |
| --- | --- |
| web-vanilla | `src/main.ts`, next to `initDevtools` |
| web-react | `src/main.tsx`, next to `initDevtools` |
| web-solid | `src/index.tsx` |
| web-svelte | `src/routes/+layout.svelte`, inside `onMount` |
| web-next | `src/components/PerformanceTracker.tsx`, aborted on unmount |
| web-phoenix | `assets/js/app.js`, imported by path as devtools is |
| web-leptos | `index.html`: a script that loads `webmcp.global.js` only where the API is |

web-leptos needs `pnpm --filter @techstore/webmcp build:auto` before trunk builds; its `dev` script
and `e2e/apps.ts` do that. web-phoenix's esbuild makes one file without code splitting, so there
every shopper downloads the tools, which then do nothing without the API. web-gpui draws on a
canvas, so the DOM adapter cannot work there.

### Adapters

`createDomAdapter()` is the default. It reads and clicks the shared markup: cards under `main` with
an `h3` in a link to `/product/:id` and an "Add" button; "Stock:" and "Add to Cart" on a product
page; the `Open cart` button's count; the `Shopping Cart` drawer. **Changing any of those breaks
the tools**, so run `pnpm test:storefronts` after changing storefront markup.

An app can implement `StorefrontAdapter` itself, or override one method:

```ts
void registerStorefrontTools({ adapter: { ...createDomAdapter(), addToCart: myAddToCart } })
```

An adapter should still drive the visible page, so the user sees what happened.

## Safety

- **Nothing here spends or destroys.** There is no checkout or removal tool. By the draft's own
  definition, adding to a cart "modifies" rather than being "consequential", so no tool asks by
  default.
- To ask anyway: `registerStorefrontTools({ confirm: ['add_to_cart', 'apply_promo'] })`. Any tool
  marked `consequential` is always asked about. The built-in dialog focuses Cancel and ignores
  scripted clicks; `requestConfirmation` replaces it. An agent that drives the mouse can still
  click Confirm: a page cannot prevent that.
- **Undo is uneven.** web-react's drawer has no button to remove a line, so there an added item
  stays until the reservation timer empties the cart.
- Tools are exposed to the page's own origin only. Browser extensions with access to the page can
  call them too.
- Results that quote catalogue text are marked untrusted. Results are kept near Chrome's advised
  1.5k characters.
- Calls run one at a time, since they share one page. A confirmation left open holds up the calls
  behind it.

## Commands

| Command | Does |
| --- | --- |
| `pnpm --filter @techstore/webmcp dev` | Demo storefront and tool harness on http://localhost:3900 (`?api=chrome`, `draft` or `none`; `?confirm=add_to_cart`) |
| `pnpm --filter @techstore/webmcp test` | Unit tests, then browser tests on 3901 (double and Chromium's own API) |
| `pnpm --filter @techstore/webmcp test:chrome` | Also in the installed Google Chrome |
| `pnpm --filter @techstore/webmcp test:storefronts` | vanilla, React, Solid, Svelte and Next on 3910-3914, stand-in API on 3960 |
| `WEBMCP_APPS=web-leptos,web-phoenix pnpm --filter @techstore/webmcp test:storefronts` | The other two, on 3915 and 3916. Needs Rust and trunk, and Elixir with `mix deps.get` already run |

The browser tests need Playwright's Chromium: `pnpm exec playwright install chromium`.
