# api-grpc: Connect-RPC service

Branch: `JFinchy/swarm-grpc`
Files changed: `apps/api-grpc/` (new), `pnpm-lock.yaml`

## What to verify

The new API serves Connect, gRPC and gRPC-Web on one port. Automated tests cover
it with Node clients and `buf curl`; no real browser has called it, so CORS and
stream cancellation from a browser are unchecked.

## Steps

1. `pnpm --filter @techstore/db db:push && pnpm --filter @techstore/db seed`
2. `pnpm --filter api-grpc smoke`
3. `pnpm --filter api-grpc dev` (port 3004)
4. Open any page served from another origin (for example
   <http://localhost:4000>) and run in its console:

   ```js
   const abort = new AbortController();
   const r = await fetch("http://localhost:3004/techstore.v1.TechStoreService/ListProducts", {
     method: "POST", signal: abort.signal,
     headers: { "content-type": "application/json", "connect-protocol-version": "1" },
     body: JSON.stringify({ pageSize: 2 }),
   });
   console.log(await r.json());
   ```

## Pass criteria

Smoke ends with `smoke passed`, and the console logs two products with no CORS
error.
