---
# playground-crp7
title: 'Audit loop: P0/P1 hardening of JFinchy/swarm'
status: in-progress
type: task
created_at: 2026-12-30T15:47:55Z
updated_at: 2026-12-30T15:47:55Z
---

Round 1 (99c9c31, four read-only reviewers plus a second opinion): 1 P0, 7 P1 verified.

Fixed test-first: dummy servers crash on GET //; unbounded streamed table cells; gRPC half-open HTTP/2 connections; PII redaction exempting tool data by field name; gate-checks leaking a child on startup timeout; turbo typecheck/lint cache ignoring dependencies; web-leptos test never run.

Open, owner's call: .claude/settings.json hook calls agent-guard-bash, which is not in the repo, so it is silently absent on other machines.

Discarded: redaction of notifications (documented as not covered).

Dead end: a repo-wide gate without --continue stops other tasks on the first failure and makes them look broken.
