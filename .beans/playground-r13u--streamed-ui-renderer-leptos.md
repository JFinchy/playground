---
# playground-r13u
title: 'Streamed UI renderer: Leptos'
status: completed
type: feature
priority: normal
created_at: 2026-12-30T03:22:55Z
updated_at: 2026-12-30T07:28:26Z
parent: playground-n6at
blocked_by:
    - playground-5v72
---

Implement the renderer contract in packages/stream-ui/README.md and add it to apps/gen-ui-lab or its own harness, with the same behaviour tests and bench metrics.

## Summary of Changes
packages/stream-ui-leptos (e0b0b28): parser, store, Leptos 0.6 renderer, harness. Matches the TS store on 1,606 cases except lone surrogates. About 3x slower than vanilla in one rough timing. Not wired into gen-ui-lab; no human, Safari, Firefox or CI run.
