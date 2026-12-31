---
# playground-phd5
title: web-phoenix tests do not run from a fresh checkout
status: completed
type: bug
priority: normal
created_at: 2026-12-30T09:29:45Z
updated_at: 2026-12-30T09:47:22Z
parent: playground-0qec
---

Nothing creates the test database's Product table; PageControllerTest still expects the generator's default page. CI does not run mix test. shop_live.ex fails mix format; web-leptos is not rustfmt-clean.

## Summary of Changes
mix test runs from no database and is in CI's native job (14 tests). Remaining: shop_live.ex and lab_live.ex fail mix format.
