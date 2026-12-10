# Product detail parity, Phoenix mutations, CI parity gate

Branch: `JFinchy/parity-followups`
Files changed: the six apps' product pages, `apps/web-phoenix` (router, `ShopLive`;
`ProductLive` removed), `apps/web-solid/uno.config.ts`, `e2e/scripts/parity.ts`,
`e2e/prod-servers.ts`, `.github/workflows/ci.yml`

## What to verify

Every app's product page now loads the real product and looks like web-react's. Phoenix's
product page is part of the shop LiveView, so its cart carries across pages. `pnpm parity`
compares the product page by computed styles and pixels, but it does not click anything,
and it can't tell whether the cart survives navigation.

## Steps

1. `pnpm dev:all`, plus `cd apps/web-phoenix && mix phx.server` and
   `cd apps/web-leptos && trunk serve --port 4004`.
2. In each app (ports 4000-4005), click a product's **name**, then its **image**, from the
   home page. Both open `/product/<id>` with that product's name, price and stock (not
   "Product 1 / $99.99").
3. Click **Add to Cart** twice, then the cart icon: the item is listed with quantity 2.
   **Close**, then **← Back to Products**: the badge still shows 2.
4. Phoenix only: add from the product page, go back, add another product, then open the
   cart. Both items are listed, and the timer kept counting down across the pages.
5. Open `/product/does-not-exist` in each app: it shows "Product not found".
6. On GitHub, the PR's **Visual parity (all six apps)** job is green, and its
   `parity-report` artifact holds both pages' screenshots.

## Pass criteria

Real data and the same layout on every product page; the cart survives page changes in
all six; the CI job passes.
