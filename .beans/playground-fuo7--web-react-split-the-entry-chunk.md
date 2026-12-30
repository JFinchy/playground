---
# playground-fuo7
title: 'web-react: split the entry chunk'
status: completed
type: task
priority: high
created_at: 2026-12-30T01:59:24Z
updated_at: 2026-12-30T02:31:14Z
parent: playground-0qec
---

docs/ROADMAP.md Phase 6. The dashboard (Recharts), lab and unused API clients load on `/`.
- [x] Measure the current build
- [x] Lazy-load the dashboard and lab routes and the API clients not in use
- [x] `pnpm strategies` still passes
- [x] Re-measure and record before/after

## Summary of Changes

Branch JFinchy/react-split (worktree .claude/worktrees/react-split), NOT committed yet. Entry chunk 1,072 -> 408 KB; TBT 150 -> 0 ms; FCP 264 -> 72 ms. CI gate, strategies (10/10) and parity (react vs vanilla) pass.

Correction: most of the gain is the loading demo's 150 ms busy loop leaving the entry chunk. Control with only that route lazy: FCP 104, TBT 0, 1,065 KB. Full split: FCP 72, 408 KB.
