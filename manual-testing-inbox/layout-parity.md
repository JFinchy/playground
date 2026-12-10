# Layout parity: one cart drawer, internals behind a toggle

Branch: `JFinchy/layout-parity`
Files changed: header and cart components in all six apps; `apps/web-react/src/main.tsx`; `apps/web-next/src/components/CartDrawer.tsx` (new, replaces `app/cart/page.tsx`); `apps/web-svelte/src/lib/stores/ui.ts` (new); `apps/web-leptos/src/{app.rs,state.rs,components/cart.rs,components/header.rs}`, `Trunk.toml`; `apps/web-phoenix/lib/techstore_web/live/shop_live.ex`; `packages/devtools/src/bridge.ts`; `apps/web-compare/src/main.ts`; `e2e/scripts/parity.ts`

## What to verify

Every storefront now has React's slide-out cart drawer (Svelte and Leptos had a sidebar,
Next a `/cart` page) and no extras above the product grid: React's three cart-store panels
and Phoenix's server-state note sit behind an "Under the hood" header button.
`pnpm parity --check` passes. A human should check that the carts still *work* (promo
codes, remove, timer, persistence across reloads) after the rewrites, which parity does
not look at.

## Steps

1. `pnpm dev:all`, plus `cd apps/web-phoenix && mix phx.server`.
2. In each app (:4000 to :4005): click Add on two products. The drawer should **not** open.
3. Click the cart icon. The drawer slides in from the right with both items, the timer,
   subtotal and total. Try promo code `SAVE10`, then Remove; remove an item with ×.
4. Close the drawer with **Close**, and again by clicking the dark backdrop.
5. Reload. React, Solid, Svelte, Next and Leptos keep the cart (localStorage); Phoenix
   resets it (server state, by design).
6. React and Phoenix: click **Under the hood**. The panel appears under the header and
   pushes the grid down; click again to hide it.
7. <http://localhost:4006>: click **Open cart**. All six frames open and close their
   drawer and appear in the ranking.
8. `pnpm parity --check` passes.

## Pass criteria

Drawers look and behave the same in all six apps, no app opens the drawer on Add, the
promo, remove, timer and persistence behavior is unchanged, and Next has no `/cart`
page any more.
