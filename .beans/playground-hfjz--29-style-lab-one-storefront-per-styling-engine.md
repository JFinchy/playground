---
# playground-hfjz
title: '#29 Style lab: one storefront per styling engine'
status: completed
type: feature
priority: normal
created_at: 2026-12-29T21:56:42Z
updated_at: 2026-12-30T00:46:09Z
---

GitHub #29.
- [x] apps/style-lab engines, shared data and cart
- [x] Parity against the Tailwind variant
- [x] Bench and byte metrics, README table, PR merged

## Summary of Changes

PR #34 merged. apps/style-lab builds one storefront with eight styling engines; `pnpm style-lab --check` (CI) holds each to the Tailwind build, `pnpm style-lab` benches them. Results in the README. Only Emotion (css() during render) has a measurable runtime cost.
