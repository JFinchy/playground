# Leptos streamed UI renderer

Branch: `JFinchy/swarm-leptos`
Files changed: `packages/stream-ui-leptos/`, `pnpm-lock.yaml`

## What to verify

A Rust/Leptos port of the generative UI store and renderer, with its own harness page. Automated
tests compare it with the vanilla renderer in headless Chromium, so what is left is what a person
notices: how the stream looks while arriving, dragging a slider, a screen reader, and other
browsers.

## Steps

1. `pnpm --filter @techstore/stream-ui-leptos dev`, then open `http://localhost:3660` (needs Rust,
   the `wasm32-unknown-unknown` target and trunk).
2. Watch `product-advisor` build. While it streams, drag **Budget (USD)** and pick a **Room**.
3. Choose `sales-dashboard`, `messy` and `stress-catalog` from **Recording**; try **Speed** and
   **Replay**.
4. Press **Add to cart** and **Add all three**; tab through the controls with the keyboard.
5. Repeat step 2 in Safari and Firefox, and once with VoiceOver on.

## Pass criteria

Content appears progressively without flicker or jumps beyond the growing table. A dragged slider
and a chosen room keep their values as the stream continues, and focus stays where it was put. A
pressed button shows `Action: …` in the header. Dark mode is legible. Nothing errors in the console
apart from trunk's "deprecated parameters for the initialization function" warning.
