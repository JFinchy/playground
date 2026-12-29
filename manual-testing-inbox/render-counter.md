# Render counter and header flash

Branch: `JFinchy/cleanup`
Files changed: `apps/web-react/src/components/Header.tsx`, `apps/web-next/src/components/Header.tsx`

## What to verify

The "Renders: N" counter used to be incremented and read during render, which the React
Compiler lint rules reject. It's now counted in an effect and written straight to the
DOM. Automated checks confirmed the count rises (3 → 5 on React, 2 → 5 on Next after
two adds). What's left is the visual part: the yellow flash, and whether the numbers
still tell the Gauntlet story.

Since #27 the counter counts the cart badge's renders, and the store is chosen with the
**STATE** menu or `?strategy=` (the page reloads).

## Steps

1. `pnpm dev:all` from the repo root.
2. <http://localhost:4000>: with **STATE: Context**, add an item and start the checkout
   timer. Watch the header's **Renders** counter and the yellow flash each second.
3. Switch **STATE** to **Zustand** and repeat.
4. <http://localhost:4003> (Next.js): add two items and watch the counter.

## Pass criteria

The header flashes yellow on every re-render, the counter goes up by one each time,
and on React it ticks every second under Context but not under Zustand.
