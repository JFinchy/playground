# Streamed UI renderers for Solid and Svelte

Branch: `JFinchy/swarm-solid-svelte`
Files changed: `packages/stream-ui-solid`, `packages/stream-ui-svelte`, `apps/gen-ui-lab`,
`packages/stream-ui` (README, shared tests); see `git log` on the branch.

## What to verify

The two new renderers draw the same interface as the React one while the stream is arriving.
Headless Chromium tests compare their DOM and pixels; no person has watched them, used them in
Safari or Firefox, dragged a slider with a mouse or touch, or tried a screen reader.

## Steps

1. `pnpm --filter gen-ui-lab dev`, then open
   <http://localhost:3600/?renderer=solid&fixture=product-advisor&speed=1>.
2. While it streams, drag the **Budget (USD)** slider and pick a **Room**.
3. Press **Add to cart** on a product, then **Replay**.
4. Change **Speed** to `0.25×` mid-stream, and switch the **Fixture** to `stress-catalog`.
5. Repeat with the **Svelte** link in the header.
6. Repeat step 2 in Safari, and in dark mode.

## Pass criteria

It looks and behaves as `?renderer=react` does: nothing flickers or jumps, a dragged slider
follows the pointer and keeps your value when the stream revises it, the focused control keeps
focus, the header reports the action, and the console is clean.
