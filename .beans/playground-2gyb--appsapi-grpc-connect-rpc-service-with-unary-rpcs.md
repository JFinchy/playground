---
# playground-2gyb
title: 'apps/api-grpc: Connect-RPC service with unary RPCs'
status: completed
type: feature
priority: normal
tags:
    - pi-kimi
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T02:53:40Z
parent: playground-a4q6
---

Assigned to Pi (NVIDIA Kimi). Self-contained: read this and README.md.

## Context
Turborepo monorepo (pnpm, Node from mise.toml). APIs live in apps/api-rest (:3001), api-trpc (:3002), api-graphql (:3003), all on packages/db (Prisma + SQLite). Copy apps/api-trpc's layout. Use Connect-RPC, not raw grpc-js (DECISIONS.md). Listen on :3004. Pin real version ranges, never "latest". TS apps need "noEmit": true if they run tsc before bundling.

## Tasks
- [ ] techstore.proto mirroring the Product, Cart, CartItem and PerformanceMetric Prisma models
- [ ] Generated code via buf / protoc-gen-es, with a `generate` script
- [ ] ListProducts, GetProduct, AddToCart, SubmitTelemetry over packages/db
- [ ] `pnpm --filter api-grpc smoke`: calls every RPC with a real client over both the Connect and gRPC protocols and exits non-zero on failure
- [ ] Add api-grpc to the `dev` and `dev:all` scripts and the README ports table

## Done when
`pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'` and `pnpm --filter api-grpc smoke` both exit 0.

## Summary of Changes
apps/api-grpc: Connect, gRPC, gRPC-Web on one port; 4 unary RPCs + seedable price stream; 57 tests, 35 smoke checks. Tests need db:push + seed first.
