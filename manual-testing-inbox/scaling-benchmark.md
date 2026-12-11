# Scaling pages and benchmark chart

Branch: `main` (uncommitted issue #20 working tree)
Files changed: seven DOM storefronts, shared scaling/telemetry helpers, scaling audit runner and tests, root/e2e benchmark documentation, `docs/images/scaling.svg`

## Automated coverage already completed

On 2026-12-11 UTC, production session `07f366d0-6552-4059-9e41-142fe2825f94` completed all seven apps at 50, 500 and 5,000 cards for five measured rounds with no failures or skips. Separate production browser smokes covered default, zero, fractional and invalid counts, repeated product links, detail navigation and cart adds on every app. Production parity, the TypeScript gate, Leptos checks, Phoenix compilation and the pure scaling tests passed. This file remains open because those automated checks are not a human click-through or a normal-browser inspection of the published chart.

## What to verify

- The default storefront is unchanged and each DOM app remains usable at 50, 500 and 5,000 cards.
- Repeated cards retain working product-detail links and Add buttons; cart state increases once per intended click.
- Zero, fractional and malformed counts behave as documented without a crash or hydration/LiveView error.
- The published README table and `docs/images/scaling.svg` render legibly in a normal browser/GitHub, with seven panels, readable labels, non-clipped legend and a visible dashed vanilla baseline.

## Steps

1. Start the APIs and all seven DOM storefronts in development or production mode.
2. For React, Solid, Svelte, Next, Leptos, Phoenix and vanilla, open `/`, `/?count=50`, `/?count=500` and `/?count=5000`. Scroll the large grids and check for rendering gaps, browser-console errors and obviously stuck interactions.
3. At 500 or 5,000 cards, open a repeated product near the start and another copy farther down. Return to the grid and add repeated products; check the cart badge and cart lines. On a product detail page, retain `?count=0` and confirm Add to Cart still works, including Phoenix.
4. Check `/?count=0` (empty grid), `/?count=2.9` (two cards), and malformed values such as `?count=1e3`, `?count=0x10` and whitespace (ordinary 50-card catalogue).
5. Open the README Scaling section and the SVG directly at its rendered size. Check all seven panels, axes, metric markers, dashed vanilla lines and legend; confirm the explanatory text matches what is visible.
6. Optionally reproduce with `RUNS=5 COUNTS=50,500,5000 pnpm bench:prod --scaling` while `api-rest` is running. Timings should be interpreted per machine/session, not expected to match the published laptop numbers exactly.

## Pass criteria

All seven apps render and remain interactive without new console, hydration or LiveView errors; repeated products navigate and add correctly; documented count parsing matches what is visible; the default-page appearance remains consistent; and the README chart is legible without clipped content or a missing baseline. Record the pass date in `PRIORITIES.md`, or leave this item open with any failure noted.
