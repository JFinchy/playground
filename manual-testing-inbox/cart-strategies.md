# React cart stores (`?strategy=`)

Branch: `JFinchy/cart-strategies`
Files changed: `apps/web-react/src/cart/`, `apps/web-react/src/components/`, `e2e/scripts/strategies.ts`

## What to verify

The React cart now runs on one of ten stores, chosen by URL or the header menu.
`pnpm strategies` checks the behaviour of each (add, total, timer, promo codes,
reload, expiry). What a person should judge is the look and feel: the header flash,
the drawer, and the "Under the hood" panel.

## Steps

1. `pnpm dev:all`, then open <http://localhost:4000>.
2. Add two items and open the cart. Apply `SAVE10`.
3. In the header, set **STATE** to **XState**. The page reloads with `?strategy=xstate`
   and an empty cart (each store keeps its own).
4. Repeat step 2, then click **Under the hood** and pick **Jotai** from the panel.
5. Switch back to **Context** and watch the header flash and **Renders** counter while the
   timer runs, then compare with **Zustand**.

## Pass criteria

The drawer looks the same under every store. Under Context the header flashes and the
counter rises every second; under Zustand it rises only when the item count changes.
