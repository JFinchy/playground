# Devtools overlay

Branch: `JFinchy/devtools-overlay`
Files changed: `packages/devtools/`, one init line per app (`web-react`, `web-solid`, `web-svelte`, `web-next`, `web-phoenix`, `web-leptos/index.html`)

## What to verify

Playwright confirmed the overlay mounts in every app, records DOM mutations on a
click, draws highlights and persists its toggles. What automation can't judge is
whether it *reads well*: whether the outlines land on the right elements, the colors
are legible, and the HUD numbers make sense next to what you just did.

## Steps

1. `pnpm dev:all`, and in another terminal `cd apps/web-phoenix && mix phx.server`.
2. Open each app in turn: <http://localhost:4000> to <http://localhost:4005>.
3. Click **Add** on a product. A violet outline should flash on the cart count or cart panel,
   and the HUD's last line should read `last click: N mutations, …`.
4. Start the checkout timer (React: add an item, the timer starts). Watch the timer text
   turn blue, then red, as it updates every second.
5. Open the panel (click the pill or press Alt+Shift+D). Untick **Metrics HUD**, reload,
   and check it stays off. Tick it again.
6. Visit any app with `?devtools=0` and check the overlay is gone.

## Pass criteria

Outlines track the elements that actually changed in all six apps, the HUD updates
live, toggles survive a reload, and the overlay never blocks clicks on the page.
