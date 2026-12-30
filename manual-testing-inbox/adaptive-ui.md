# Adaptive UI: does it guess sensibly for a real reader?

Branch: `JFinchy/swarm-adaptive`
Files changed: `packages/adaptive-ui/`, `pnpm-lock.yaml`

## What to verify

The package adapts a page's layout to how it is read, at navigation only. The tests use
synthetic traces and a fake clock, so nothing shows that real reading, with a real mouse,
trackpad or phone, lands in the state a person would expect. The weights are hand-tuned
and unmeasured.

## Steps

1. `pnpm --filter @techstore/adaptive-ui dev`, open <http://localhost:3700>, and open
   **Why this layout?** (bottom right).
2. Read the headphones page slowly to the bottom for about a minute. Nothing should move.
3. Click **Drift speaker**. Note the state and the reasons in the panel.
4. Flick to the bottom and click **Aurora headphones** within two seconds. Repeat once.
5. Click the **Warranty and returns** heading five times fast, then switch product.
6. Untick **Adapt this page**, read, switch product, and check DevTools → Application →
   Session storage and Local storage. Quit the browser, reopen the page, then tick the box.
7. Repeat steps 2 to 4 with a trackpad, and on a phone or in device emulation with touch.
8. With VoiceOver on, read the page and switch product.

## Pass criteria

- Step 3 shows the full specs and terms. Step 4 ends on the short layout.
- Step 5 shows the "Stuck?" line and never the detailed layout.
- In step 6 the only entry is `techstore.adaptive-ui.opt-out` in Local storage, the box is
  still unticked after the restart, and ticking it removes the entry.
- Nothing shifts while reading, and focus stays on the link that was used.
- On trackpad, touch and VoiceOver the state is not obviously wrong. Record what it chose.
