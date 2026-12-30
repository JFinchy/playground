---
# playground-bvdo
title: '#25 GPUI follow-ups: pixel-only parity, frame-based metrics, font subsetting'
status: completed
type: task
priority: normal
created_at: 2026-12-29T21:56:42Z
updated_at: 2026-12-30T00:46:04Z
---

GitHub #25.
- [x] Pixel-only parity mode for canvas apps
- [x] Frame-based bench metrics every app reports
- [x] Subset Inter fonts
- [x] PR merged

## Summary of Changes

PR #35 merged. `pnpm parity:canvas` (averaged blocks against web-vanilla), `pnpm bench:frames` (all eight apps from screencast frames), Inter cut to Latin (999 KB to 229 KB gzip), two product page layout fixes.
