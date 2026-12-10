# Cross-app visual parity check (`pnpm parity`)

Branch: `JFinchy/visual-parity`
Files changed: `e2e/scripts/parity.ts`, `e2e/package.json` (pixelmatch, pngjs), READMEs

## What to verify

`pnpm parity` captures every running app's home page and reports which styles differ
from the majority, product count/order, and a pixel diff against a reference. It ran
against all six apps here; what needs a human is whether the flagged differences match
what you see, and whether anything that looks off to you is missing from the report.

## Steps

1. Start the stack: `pnpm dev:all`, plus `cd apps/web-phoenix && mix phx.server`.
2. `pnpm parity`
3. Open `e2e/parity-report/index.html`.

## Pass criteria

The console table and the report's red cells point at the differences you can see
between the apps (or at ones you agree are real), and the diff images line up with them.
