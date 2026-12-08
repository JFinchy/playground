# Paint Breakdown lab

Branch: `JFinchy/web-vitals-live-streaming` (merged in PR #3)
Files changed: `apps/web-react/src/lab/paint/PaintBreakdownDemo.tsx`, `apps/web-react/public/paint-sandbox.html`

## What to verify

FP, FCP, LCP and layout-shift entries only fire while the tab is visible. The automation
browser used to build this reported its tab as `hidden`, so only TTFB was confirmed. It
needs one check in a normal, focused browser tab.

## Steps

1. `pnpm dev` from the repo root.
2. Open <http://localhost:4000>, go to **The Lab**, then **Paint Breakdown**.
3. Keep the tab focused and click **Run** three times.

## Pass criteria

Each run plots TTFB, FP, FCP and LCP on the timeline. The LCP element is outlined in
the sandbox, and a layout shift flashes the element that moved.
