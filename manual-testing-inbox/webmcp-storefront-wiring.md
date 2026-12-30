# WebMCP tools wired into the seven storefronts

Branch: `JFinchy/swarm-webmcp-wire`
Files changed: see `git log` on the branch (`packages/webmcp/src/lazy.ts` and one line or two in each `apps/web-*`)

## What to verify

Each storefront now offers its five actions as browser tools. The tests drive them in Playwright's
Chromium with `--enable-blink-features=WebMCP` and a two-product stand-in catalogue. A person still
has to check the switch a real user would set, and that the page looks right while a tool drives it.
An actual agent choosing the tools is covered by `webmcp-tools.md`.

## Steps

1. In Chrome, set `chrome://flags/#enable-webmcp-testing` to Enabled and relaunch.
2. `pnpm dev:all`, then open any storefront, e.g. http://localhost:4000.
3. In the DevTools console:
   `(await document.modelContext.getTools()).map((t) => t.name)`
4. Call one and watch the page:
   `const t = (await document.modelContext.getTools()).find((t) => t.name === 'open_cart'); await document.modelContext.executeTool(t, {})`
   (older Chrome wants `'{}'` instead of `{}`).
5. Repeat on each storefront: 4000-4005 and 4007. web-phoenix: `cd apps/web-phoenix && mix phx.server` (4005).
6. Set the flag back to Default, reload, and shop by hand: add, open the cart, apply `SAVE10`.

## Pass criteria

Step 3 lists `search_products`, `view_product`, `add_to_cart`, `open_cart`, `apply_promo` on every
app; step 4 opens the drawer and returns its contents; step 6 behaves as before, with no console errors
from WebMCP and `document.modelContext` undefined.
