# Leptos and Phoenix renderers in gen-ui-lab

Branch: `JFinchy/swarm-lab-native`
Files changed: `apps/gen-ui-lab`, the harnesses of `packages/stream-ui-leptos` and
`packages/stream-ui-phoenix`, `e2e/test-groups.ts` (see `git log` on the branch)

## What to verify

The lab shows each of the two harnesses in a frame and drives it with its own controls. The tests
drive it in headless Chromium; nobody has used it by hand in a real browser, where layout,
scrolling inside the frame, a dragged slider and the `localhost` address can differ.

## Steps

1. `pnpm --parallel --filter gen-ui-lab --filter @techstore/stream-ui-leptos --filter @techstore/stream-ui-phoenix dev`
   (needs Rust, trunk 0.20.3 and Elixir; the first Leptos build takes a few minutes).
2. Open <http://localhost:3600>. Choose **Leptos** in the header, then **Phoenix**.
3. For each: watch the replay; set **Speed** to 0.25×, press **Replay**, and drag the Budget
   slider while it streams; switch **Speed** to max; press **Add all three**; choose another
   **Fixture**; scroll to the bottom with `stress-catalog`.
4. Stop the Phoenix harness, reload the Phoenix page, then start it again with
   `pnpm --filter @techstore/stream-ui-phoenix dev` without reloading.

## Pass criteria

The screen looks as React's does, the status line counts up and ends in `done`, changing speed
does not start the screen over, the slider drags smoothly and keeps its value, the header shows
`Action: add-bundle from buy`, only one scrollbar appears, and in step 4 the lab names the command
and then shows the harness by itself.
