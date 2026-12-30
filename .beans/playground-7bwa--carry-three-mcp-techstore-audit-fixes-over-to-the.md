---
# playground-7bwa
title: Carry three mcp-techstore audit fixes over to the v2 SDK
status: completed
type: task
priority: high
created_at: 2026-12-30T02:31:14Z
updated_at: 2026-12-30T06:59:44Z
parent: playground-4qa2
---

The audit session's PR 3 (on v1) changes, to re-apply when rebasing JFinchy/mcp-2026 onto it. Its tests show whether they survived.
- [ ] cart.ts: clearBasket also clears promoCode
- [ ] server.ts: product_id must be a uuid in get_product and add_to_cart
- [ ] index.ts: an app.listen error exits non-zero

## Summary of Changes
All three arrived through the PR #38 merge into JFinchy/swarm; e2e/backend.test.ts passes (24/24) on the v2 server.
