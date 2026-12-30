---
# playground-iv15
title: Other APIs may crash Prisma's engine when SQLite stays busy
status: todo
type: bug
created_at: 2026-12-30T02:53:40Z
updated_at: 2026-12-30T02:53:40Z
parent: playground-25xo
---

Found while building api-grpc: a Prisma 5.15 model query that times out on SQLite's lock panics the query engine, and every later call fails until restart. api-grpc avoids it by taking the lock with raw SQL first (writeTransaction in apps/api-grpc/src/service.ts). api-rest, api-trpc, api-graphql and web-phoenix share dev.db and were not tested.
- [ ] Reproduce against each API that writes
- [ ] Fix, or upgrade Prisma in packages/db
