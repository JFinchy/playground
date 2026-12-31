# mcp-techstore hardening

Branch: `JFinchy/swarm-harden`
Files changed: `apps/mcp-techstore/` (new `src/guard.ts`, `src/index.ts`, `server.ts`, `resources.ts`),
`apps/gate-checks/`, `apps/mcp-gateway/test/`

## What to verify

The server now listens on loopback only and refuses foreign `Origin` and `Host` headers. The
tests and Claude Code's health check pass locally, but no one has seen the cart panel in a
host after this, or run the tunnel command.

## Steps

1. `pnpm dev:mcp` from the repo root.
2. In a browser-based or desktop MCP host on this machine, connect to `http://localhost:3005/mcp`.
3. Ask it to create a basket, add a product and show the cart. Remove the item in the panel.
4. From another machine on the network: `curl http://<this-mac>:3005/healthz`.
5. Only if you use a hosted host:
   `npx cloudflared tunnel --url http://localhost:3005 --http-host-header localhost:3005`,
   add the tunnel URL plus `/mcp` as a custom connector, and repeat step 3. Stop the tunnel after.

## Pass criteria

The host connects, the panel renders and its buttons work, step 4 is refused (connection
refused), and in step 5 nothing answers 403.
