# Loopback, held ports and the busy-SQLite crash

Branch: `JFinchy/swarm-servers`
Files changed: see `git log` on the branch.

## What to verify

`mcp-gateway`, `mcp-rag` and `api-grpc` now listen on loopback and exit when their port is
taken, and Prisma is 5.22 so a busy database no longer panics its engine. The tests run each
server alone on test ports; this checks the real `pnpm dev` set on its usual ports.

## Steps

1. After merging: `pnpm install && pnpm --filter @techstore/db generate`
2. `pnpm dev`, open the React storefront, browse products.
3. `curl -s -H 'content-type: application/json' -d '{"pageSize":1}' http://localhost:3004/techstore.v1.TechStoreService/ListProducts`
4. From another device on the network, try `http://<this machine's LAN IP>:3004`.
5. `pnpm dev:gateway` (let mcp-rag finish indexing), then start a second copy with `pnpm --filter mcp-gateway dev`.

## Pass criteria

Products load; step 3 returns a product; step 4 cannot connect; the second gateway in step 5
prints `Cannot listen on 127.0.0.1:3500: EADDRINUSE` while the first keeps working.
