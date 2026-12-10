# Side-by-side compare page (`web-compare`)

Branch: `JFinchy/compare-page`
Files changed: `apps/web-compare/`, `packages/devtools/src/bridge.ts` (+ `index.ts` wiring), `packages/types/src/frameworks.ts`, `apps/web-phoenix/lib/techstore_web/router.ex` (`frame-ancestors`)

## What to verify

All six storefronts on one page, driven by one toolbar. Exercised headlessly here (all
six connected, Add to cart ranked them with the same mutation counts as `pnpm bench`);
what needs a human is how it feels in a real browser: scaling, real clicks inside the
frames, and the overlay toggles.

## Steps

1. `pnpm dev:all`, and in another terminal `cd apps/web-phoenix && mix phx.server`.
2. Open <http://localhost:4006>.
3. Click **Add to cart**, then **Add to cart ×10**.
4. Toggle **Highlight updates** and **Metrics HUD**; switch **3 per row** to **1 per row**.
5. Stop one app (e.g. Ctrl-C on Solid), then start it again.

## Pass criteria

All six cards turn **live** within a few seconds. Each action shows a ranked bar per app
(time and mutation count) and outlines flash inside every frame. The toggles change every
frame at once. A stopped app shows **not running** with its start command, and comes back
by itself once restarted. Real clicks inside any frame update that card's "last click".
