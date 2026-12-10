# Storefront styling parity across the six apps

Branch: `JFinchy/storefront-parity`
Files changed: header/shell/grid/card markup in every app; `uno.config.ts` (Solid, Svelte); `apps/web-next/src/app/globals.css`; `apps/web-leptos/{index.html,style.css,Trunk.toml,src/api.rs}`; `apps/web-phoenix/lib/techstore/catalog.ex`, `shop_live.ex`, `config/config.exs`

## What to verify

All six storefronts should now share one header, palette, grid and product card (React's),
and Leptos shows the real catalog. `pnpm parity` went from 66 style differences to 8, and
the remaining 8 are layout choices still to be made. A human should click through each
app: hover states, the cart, and the Lab pages, which the parity check does not cover.

## Steps

1. `pnpm dev:all`, plus `cd apps/web-phoenix && mix phx.server`.
2. Open <http://localhost:4006> and compare the six frames.
3. In each app: hover a card and an Add button, add to cart, open the cart, visit the Lab.
4. `pnpm parity` and skim `e2e/parity-report/index.html`.

## Pass criteria

Headers, product cards and Add buttons look the same in all six (same blue, same sizes);
Leptos lists 50 "Tech Gadget" products; Phoenix lists them 1, 2, 3, ...; nothing in the
carts or Lab pages broke; `pnpm parity` reports only grid-top and card-width differences.
