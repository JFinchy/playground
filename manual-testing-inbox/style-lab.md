# Style lab: one storefront, eight styling engines

Branch: `JFinchy/style-lab`
Files changed: `apps/style-lab/`, `e2e/scripts/style-lab.ts`, `.github/workflows/ci.yml`

## What to verify

`pnpm style-lab --check` already compares computed styles and screenshots. What it does not
cover is the dev server and how the page feels: transitions, hover and the drawer moving.

## Steps

1. `pnpm install`, then `pnpm --filter api-rest dev` in one terminal.
2. `ENGINE=tailwind pnpm --filter style-lab dev`, then open <http://localhost:4009>.
3. Hover a card and an **Add** button, add two items, open and close the cart, and open a
   product page.
4. Stop it and repeat step 2 and 3 with `ENGINE=emotion` and `ENGINE=unocss`.

## Pass criteria

All three look and move the same: card shadow on hover, button colour change, drawer slide.
