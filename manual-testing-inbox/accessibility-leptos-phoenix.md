# Cart dialog and headings in the Leptos and Phoenix storefronts

Branch: `JFinchy/swarm-a11y-native`
Files changed: `apps/web-leptos/src/components/{cart,product_list}.rs`,
`apps/web-phoenix/lib/techstore_web/live/{shop_live,lab_live}.ex`, `apps/web-phoenix/assets/js/app.js`

## What to verify

The cart is now a dialog in both apps, as in web-react. `pnpm a11y` passes on them, but it cannot
hear a screen reader, and it was run only in headless Chromium. This also covers the Leptos and
Phoenix half of step 5 in `accessibility-checks.md`, which expects failures that are now fixed.

## Steps

1. `pnpm --filter api-rest dev`, then `cd apps/web-leptos && pnpm dev` (http://localhost:4004) and
   `cd apps/web-phoenix && mix phx.server` (http://localhost:4005).
2. In each, turn on VoiceOver (Cmd+F5) and use only the keyboard: add an item, open the cart, enter
   `nope` then `SAVE10` and press Apply, press Escape. Open it again and use Close.
3. Open it with the mouse and click the dimmed page. Repeat in Safari.
4. On Phoenix, open http://localhost:4005/lab and look at the darker headings, greys and tick pill.

## Pass criteria

- VoiceOver names the cart "Shopping Cart" dialog and speaks "Invalid code" and
  "Code SAVE10 applied!".
- Focus is inside the cart while open and back on the cart button after Escape, Close or a click on
  the dimmed page.
- The lab page is readable and nothing looks out of place.
