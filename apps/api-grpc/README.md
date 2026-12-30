# api-grpc

A Connect-RPC API over `packages/db`. One port (3004, or `PORT`) speaks
**Connect, gRPC and gRPC-Web**. It listens on `127.0.0.1` only, as there is no
authentication; `HOST` changes that. It exits if anything already answers its port.

Against other web pages, a request whose `Origin` is not a loopback one gets 403
(`PermissionDenied`), and only loopback origins get CORS headers. On a loopback
bind, so does a `Host` (`:authority`) that is not `localhost`, `127.0.0.1` or
`[::1]`, which is what DNS rebinding sends. With another `HOST`, any name is
served and the `Origin` rule still applies.

```bash
pnpm --filter @techstore/db generate
pnpm --filter @techstore/db db:push
pnpm --filter @techstore/db seed
pnpm --filter api-grpc dev
```

| Script | What it does |
| --- | --- |
| `generate` | Regenerate `src/gen` from the proto (buf + protoc-gen-es, both from npm). The output is committed. |
| `lint` | `buf lint` |
| `test` | `node:test` suite, including lock contention (takes about 15 s) |
| `smoke` | Every RPC over every protocol. `API_GRPC_URL=…` tests a running server. |

`test` and `smoke` use the development database and delete the rows they write.

## RPCs

Defined in [`techstore.proto`](proto/techstore/v1/techstore.proto), service
`techstore.v1.TechStoreService`.

| RPC | Errors beyond `InvalidArgument` |
| --- | --- |
| `ListProducts` (cursor pages, 50 by default, 500 at most) | |
| `GetProduct` | `NotFound` |
| `AddToCart` (no `cart_id` creates a cart; quantities add up) | `NotFound`, `FailedPrecondition` (more than in stock), `Unavailable` (database busy) |
| `SubmitTelemetry` (1–100 metrics, all or none) | `Unavailable` (database busy) |
| `StreamStockPrices` (server streaming, simulated, seedable) | `Unavailable` (server shutting down) |

```bash
curl -H 'content-type: application/json' -d '{"pageSize":1}' \
  http://localhost:3004/techstore.v1.TechStoreService/ListProducts

# from apps/api-grpc: a gRPC stream, until Ctrl-C
pnpm exec buf curl --schema proto --protocol grpc --http2-prior-knowledge \
  -d '{"symbols":["ACME","GLOBEX"],"intervalMs":500}' \
  http://localhost:3004/techstore.v1.TechStoreService/StreamStockPrices
```

## HTTP/1.1 and HTTP/2 on one port

gRPC needs HTTP/2. Browsers only speak HTTP/2 over TLS, so without certificates
they need HTTP/1.1. Node has no cleartext server that takes both, so
[`server.ts`](src/server.ts) reads the first bytes of each TCP connection: the
HTTP/2 preface goes to an `http2` server (h2c), anything else to an `http`
server. There is no TLS.

## SQLite writes

Other apps write to the same database file. `writeTransaction` in
[`service.ts`](src/service.ts) takes SQLite's write lock before anything else,
because SQLite refuses a read-then-write upgrade without waiting. **Send any new
write through it.** A query that gives up waiting for the lock (after 5 s) is
answered with `Unavailable`.

Prisma before 5.22 panicked its query engine there instead; keep `packages/db`
at 5.22 or later.
