# Production-mode benchmark (`pnpm bench:prod`)

Branch: `JFinchy/prod-bench`
Files changed: `e2e/apps.ts` (per-app `prod` build/serve commands), `e2e/scripts/run-audits.ts` (`--prod`), `package.json`, `e2e/package.json`

## What to verify

`pnpm bench:prod` builds each app for production, starts it on its usual port, runs the
same flow as `pnpm bench`, and stops it before moving to the next app. It ran end to end
here; what it needs from a human is a run on your own setup, especially the Phoenix
production boot (`MIX_ENV=prod`) and the Leptos release build, which take the longest.

## Steps

1. Stop any dev servers on 4000-4005 (the runner refuses to start if a port is taken).
2. Start the REST API: `pnpm --filter api-rest dev`.
3. In another terminal: `pnpm bench:prod` (or narrow it: `APPS=web-react,web-leptos pnpm bench:prod`).
4. Open the dashboard (`pnpm --filter web-react dev`, then
   <http://localhost:4000/performance-dashboard>) and pick the printed Test Session.

## Pass criteria

Every app prints `building + starting... up` then `warm-up . . . . .`, the median table
prints with "prod builds" in its title, no server is left listening on 4000-4005
afterwards (`lsof -iTCP:4000-4005 -sTCP:LISTEN` prints nothing), and build/serve logs
are in `e2e/bench-results/logs/`.
