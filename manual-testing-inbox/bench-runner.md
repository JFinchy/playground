# Benchmark runner (`pnpm bench`)

Branch: `JFinchy/audit-runner`
Files changed: `e2e/scripts/run-audits.ts`, `packages/types/src/telemetry.ts` (metric names), `apps/web-react/src/components/PerformanceDashboard.tsx`

## What to verify

The runner was exercised end to end here (6 apps x 5 runs, 330 metrics posted, the
dashboard renders the session). What it needs from a human: does it run cleanly on your
machine and setup, and do the charts tell a story you'd trust?

## Steps

1. `pnpm dev:all`, and in another terminal `cd apps/web-phoenix && mix phx.server`.
2. Once all apps respond: `pnpm bench`.
3. Open <http://localhost:4000/performance-dashboard> and pick the printed Test Session.

## Pass criteria

Every app shows `warm-up . . . . .` with no `x`, the median table prints, and the
dashboard shows 11 charts for that session with six distinctly colored bars each
(CLS may read "0 for every framework").
