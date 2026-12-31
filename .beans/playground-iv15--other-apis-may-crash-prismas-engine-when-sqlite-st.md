---
# playground-iv15
title: Other APIs may crash Prisma's engine when SQLite stays busy
status: completed
type: bug
priority: normal
created_at: 2026-12-30T02:53:40Z
updated_at: 2026-12-30T08:27:22Z
parent: playground-25xo
---

Found while building api-grpc: a Prisma 5.15 model query that times out on SQLite's lock panics the query engine, and every later call fails until restart. api-grpc avoids it by taking the lock with raw SQL first (writeTransaction in apps/api-grpc/src/service.ts). api-rest, api-trpc, api-graphql and web-phoenix share dev.db and were not tested.
- [ ] Reproduce against each API that writes
- [ ] Fix, or upgrade Prisma in packages/db

## Summary of Changes
Reproduced in all three APIs; fixed by Prisma 5.15 -> 5.22 (packages/db). Each checkout needs pnpm install and db generate. web-phoenix under a busy database not checked.
