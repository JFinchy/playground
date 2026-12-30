---
# playground-ub4e
title: Accessibility checks in CI
status: in-progress
type: task
priority: normal
created_at: 2026-12-30T01:59:24Z
updated_at: 2026-12-30T08:57:51Z
parent: playground-0qec
---

axe on every DOM storefront plus a keyboard walk of the cart. Write up GPUI's missing accessibility tree.

Node storefronts and lab renderers pass (a00e0b2, verified on JFinchy/swarm). Remaining: leptos and phoenix cart dialog + product heading, then gate their CI step.
