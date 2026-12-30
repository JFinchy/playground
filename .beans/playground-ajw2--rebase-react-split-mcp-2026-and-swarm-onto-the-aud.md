---
# playground-ajw2
title: Rebase react-split, mcp-2026 and swarm onto the audit PRs, then re-measure React
status: in-progress
type: task
priority: high
created_at: 2026-12-30T02:31:14Z
updated_at: 2026-12-30T06:59:44Z
parent: playground-25xo
---

Wait for the 'Project cleanup and metrics' session to merge its PRs. Then rebase, resolve, and re-run RUNS=7 pnpm bench:prod --aa and pnpm bench:frames; update the README numbers.

PR #36 merged into JFinchy/swarm (gate, tests, strategies pass). Waiting on PR 2 and PR 3.

All three audit PRs are merged into JFinchy/swarm. Remaining: re-measure React (RUNS=7 pnpm bench:prod --aa, pnpm bench:frames) on a quiet machine, then update README tables; check anySeparate() pairs before writing that nothing separates.
