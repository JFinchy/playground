# gRPC in the mcp-techstore backend comparison

Branch: `JFinchy/swarm-compare`
Files changed: `apps/mcp-techstore/`, `apps/api-grpc/package.json` (client export),
`e2e/backend.test.ts`

## What to verify

`api-grpc` is now the fourth backend of `mcp-techstore`. Tests and the smoke script cover the
tools; no one has used it from a real MCP host, or seen the cart panel there with a product
that was added over gRPC.

## Steps

1. `pnpm dev:mcp` from the repo root, and `pnpm --filter api-grpc dev` in another terminal.
2. `pnpm --filter mcp-techstore smoke`
3. In an MCP host on this machine, connect to `http://localhost:3005/mcp`.
4. Ask it to compare the backends.
5. Ask it to create a basket, add a product using the grpc backend, and show the cart.
6. Stop `api-grpc` and ask it to compare the backends again.

## Pass criteria

Step 2 reports 0 failed. Step 4 shows four rows that agree. In step 5 the panel shows the
product's name, price and picture. In step 6 gRPC is reported unreachable and the other three
still compare.
