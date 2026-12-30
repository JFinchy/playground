---
# playground-cinh
title: '#27 React cart state strategies: ten stores, ?strategy=, renders and KB in the bench'
status: completed
type: feature
priority: normal
created_at: 2026-12-29T21:56:42Z
updated_at: 2026-12-29T23:25:31Z
---

GitHub #27.
- [x] One strategy interface; ten lazy-loaded stores (context, zustand, query, external, xstate, jotai, redux, mobx, valtio, signals)
- [x] ?strategy= selection; only the active store is loaded
- [x] Behaviour check run against every strategy, in CI
- [x] Bench: strategies as subjects; renders and commits per Add and per tick; JS gzip
- [x] README table, inbox file, ROADMAP, PR merged on green CI

## Summary of Changes
PR #33. Stores in apps/web-react/src/cart; pnpm strategies (CI); pnpm bench:prod --strategies; store-sizes. README re-measured.
