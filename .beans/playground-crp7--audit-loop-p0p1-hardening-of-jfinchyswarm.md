---
# playground-crp7
title: 'Audit loop: P0/P1 hardening of JFinchy/swarm'
status: in-progress
type: task
priority: normal
created_at: 2026-12-30T15:47:55Z
updated_at: 2026-12-30T16:51:02Z
---

Round 1 (99c9c31, four read-only reviewers plus a second opinion): 1 P0, 7 P1 verified.

Fixed test-first: dummy servers crash on GET //; unbounded streamed table cells; gRPC half-open HTTP/2 connections; PII redaction exempting tool data by field name; gate-checks leaking a child on startup timeout; turbo typecheck/lint cache ignoring dependencies; web-leptos test never run.

Open, owner's call: .claude/settings.json hook calls agent-guard-bash, which is not in the repo, so it is silently absent on other machines.

Discarded: redaction of notifications (documented as not covered).

Dead end: a repo-wide gate without --continue stops other tasks on the first failure and makes them look broken.

Round 2 (73dadb4): streamed UI clean. Two round 1 fixes were incomplete and are fixed in cdc0ef9: redaction still exempted a failed task's error and _meta (now exempt by exact position); three tasks still cached reads of another package (now uncached, with a test that finds such imports). Dead end: listing tool-data containers to scan, or listing cache inputs per import, both missed cases.

Round 3 (cdc0ef9): redaction clean. One P1 left, not fixed (round cap and churn guard): cached typecheck can replay a pass over stale generated files (Prisma client, Pothos types, styled-system). Predates this branch; CI does not persist the cache. Suggested: cache false for typecheck and lint (24 s uncached against 9 s cached on this machine). Waiting on the owner, with the agent-guard-bash hook question.

Owner chose to turn caching off for typecheck and lint (and style-lab#build, which type-checks generated code); transit removed. The hook question is still open.
