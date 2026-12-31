# Streamed UI: endings, replies, screen ids and interactions

Branch: `JFinchy/swarm-format`
Files changed: `packages/stream-ui*/`, `apps/gen-ui-lab/`

## What to verify

A screen that stops early now says so, a reply to an interaction updates the screen the user is on,
and buttons and controls report through one event. Automated tests cover the behaviour; a human
should judge how the status note looks and reads, in light and dark.

## Steps

1. `pnpm --filter gen-ui-lab dev`, then open
   `http://localhost:3600/?renderer=react&fixture=product-advisor&autoplay=0`.
2. In the browser console: `lab.feed(30); lab.ui.end('truncated')`.
3. Then: `lab.ui.reopen(); lab.finish()`.
4. Move the Budget slider and press "Add all three"; the header names the action.
5. Repeat with `renderer=vanilla`, with `end('failed')` and `end('cancelled')`, and with the
   system in dark mode.

## Pass criteria

- After step 2 a bordered note above the partial screen reads "This screen was cut off before it
  finished." and is readable in both colour schemes.
- After step 3 the note is gone and the rest of the screen has arrived below what was there.
- The two renderers look the same.
