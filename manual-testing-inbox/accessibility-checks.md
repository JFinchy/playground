# Accessibility checks and cart dialog

Branch: `JFinchy/swarm-a11y`
Files changed: see `git log` on the branch (`e2e/a11y.ts`, the storefronts' cart drawers and colours)

## What to verify

`pnpm a11y` passes on the five Node storefronts, but it cannot hear a screen reader, and
web-leptos and web-phoenix were edited without being built.

## Steps

1. `pnpm --filter api-rest dev`, then `pnpm --filter web-react dev` and open http://localhost:4000.
2. Turn on VoiceOver (Cmd+F5). With the keyboard only: add an item, open the cart, enter
   `nope` then `SAVE10` and press Apply, press Escape.
3. Repeat step 2 quickly on web-solid (4001), web-svelte (4002), web-next (4003), web-vanilla (4007).
4. Open and close the cart with the mouse; click the dimmed page to close it.
5. Build the two unbuilt apps: `APPS=web-leptos,web-phoenix pnpm a11y --prod` and
   `pnpm parity --prod --check`.
6. Look at the darker greys, reds and greens on the home page and in the cart.

## Pass criteria

- VoiceOver names the cart "Shopping Cart" dialog, says the item count on the cart button,
  and speaks "Invalid code" and "Code SAVE10 applied!".
- Focus is inside the cart while open and back on the cart button after Escape.
- Step 5: both apps build, parity passes, and the only failures are the ones listed in
  `e2e/README.md` (dialog, focus handling, product heading).
