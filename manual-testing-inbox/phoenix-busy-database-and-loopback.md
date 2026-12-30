# Phoenix under a busy database, telemetry statuses, api-grpc loopback only

Branch: `JFinchy/swarm-phoenix-fix`
Files changed: see `git log` on the branch (`apps/web-phoenix`, `apps/api-rest`, `apps/api-grpc`,
`.github/workflows/ci.yml`, `e2e/repo.test.ts`)

## What to verify

web-phoenix no longer switches the shared database to WAL, waits 5 s for another app's write,
and opens a product without querying. The automated browser probe of the cart ran without
Tailwind CSS, and the new CI steps have never run on GitHub.

## Steps

1. A database web-phoenix has already served stays in WAL. Stop every app, then:
   `sqlite3 packages/db/prisma/dev.db 'pragma journal_mode=delete'` (prints `delete`).
2. `pnpm --filter api-rest dev`, and in `apps/web-phoenix`: `mix phx.server`. Open
   http://localhost:4005.
3. Add two items. Open a product, go back, open another.
4. In a second terminal hold the write lock:
   `sqlite3 packages/db/prisma/dev.db`, then type `BEGIN EXCLUSIVE;`.
5. While it is held, click through to a product and back. Reload nothing.
6. Type `ROLLBACK;` and `.quit`.
7. `sqlite3 packages/db/prisma/dev.db 'pragma journal_mode'`.
8. Push the branch and open the run's "Renderer tests (Rust, Elixir)" job.

## Pass criteria

- Step 5: the product pages appear at once and the cart count stays 2.
- Step 7: `delete`.
- Step 8: the job passes and its log shows web-phoenix's `mix test` (14 tests).
