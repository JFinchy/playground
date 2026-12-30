# Generative UI lab: React and vanilla renderers

Branch: `JFinchy/swarm-genui`
Files changed: `packages/stream-ui-react/`, `packages/stream-ui-vanilla/`, `apps/gen-ui-lab/`,
and in `packages/stream-ui/`: `styles.css`, `src/format.ts`, the README's contract section.

## What to verify

Both renderers draw a UI while it streams in. Automated tests compare their DOM, state and
focus, and one screenshot per fixture, in headless Chromium only. Nobody has judged how it
looks and feels in motion, used it with a screen reader, or opened it in Safari or Firefox.

## Steps

1. `pnpm --filter gen-ui-lab dev`, then open
   `http://localhost:3600/?renderer=react&fixture=product-advisor&speed=0.5`.
2. While it streams, drag **Budget (USD)** and pick a **Room**. Watch until the status says
   `done`.
3. Click **Vanilla** and repeat step 2.
4. Repeat with `fixture=sales-dashboard` and `fixture=messy`, then `fixture=stress-catalog`:
   while it streams, Tab to a slider near the top and hold an arrow key.
5. Switch the OS between light and dark, and narrow the window to phone width.
6. Using only the keyboard: Tab through `product-advisor`, move the slider, open the select,
   press **Add all three**. The header shows `Action: add-bundle from buy`.
7. With VoiceOver (Cmd+F5), read through `product-advisor` once while it streams.
8. Open steps 1 and 3 in Safari and in Firefox.

## Pass criteria

- The two renderers cannot be told apart, apart from the word in the header.
- A control you have touched keeps your value and your focus while the stream continues.
- Text, cards and table rows appear in place without flashing or jumping. (In
  `stress-catalog` the stock table at the top grows, so content below it moves down; that
  is the fixture, not the renderer.)
- VoiceOver names every control, and reads the rating as "Rated 4.6 out of 5".
