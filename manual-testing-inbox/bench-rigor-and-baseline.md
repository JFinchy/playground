# Bench ranges, overlap verdicts, A/A noise run, and the plain-JS baseline

Branch: `JFinchy/bench-rigor`
Files changed: `e2e/stats.ts` (new), `e2e/scripts/run-audits.ts`, `e2e/apps.ts`,
`apps/web-vanilla/` (new), `README.md`, `docs/ROADMAP.md`

## What to verify

`pnpm bench` now runs in rotated rounds and prints ranges, an overlap ordering, an
optional noise-floor run and overhead over a new framework-less storefront. The numbers
and the baseline's cart behaviour need a human look; the baseline was only clicked
through by a script.

## Steps

1. `pnpm dev:all`, then open <http://localhost:4007>. Add two products from the grid,
   open one product page and click **Add to Cart** twice. Open the cart: two lines, the
   badge shows the total count, and the timer counts down from 5:00.
2. Reload: the cart and the timer are still there. Apply `SAVE10`: the discount appears
   after about a second. Remove every item: "Your cart is empty." returns.
3. With the dev servers stopped and `pnpm --filter api-rest dev` running:
   `RUNS=5 pnpm bench:prod --aa`. Check that every cell shows `median (fastest–slowest)`,
   that the ordering lines use `≈` and `<`, and that a noise-floor line and an overhead
   table print.
4. `pnpm parity --check` with all seven apps running passes.

## Pass criteria

The baseline behaves like the other storefronts; the bench output matches the format
in the README's Benchmarks section; parity passes with seven apps.
