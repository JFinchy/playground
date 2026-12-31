# MCP gateway

Branch: `JFinchy/swarm-gateway`
Files changed: `apps/mcp-gateway/` (new), `pnpm-lock.yaml`

## What to verify

A gateway in front of the MCP servers: `/mcp` merges them, `/servers/<name>/mcp` passes one
through. The automated tests use the SDK's own client; no real MCP host has connected to it.

## Steps

1. `pnpm --filter mcp-dummies build && pnpm --filter mcp-dummies start`
2. In another terminal: `pnpm dev:mcp` (mcp-techstore and its APIs), and `pnpm --filter mcp-rag dev`
   (downloads a 35 MB model the first time).
3. In another: `pnpm --filter mcp-gateway dev`
4. `claude mcp add --transport http gw-techstore http://127.0.0.1:3500/servers/techstore/mcp`, then
   in Claude Code ask it to search the store for gadgets and add one to a basket.
5. Do the same with `gw-all http://127.0.0.1:3500/mcp`. That route speaks 2026-07-28 only: a host
   still on 2025 is refused with a message naming the passthrough routes. Note which happens.
6. Add `"allowTools": ["search_products"]` to the `techstore` entry of
   `apps/mcp-gateway/gateway.config.json`, restart the gateway and reconnect. Undo afterwards.
7. Open `http://127.0.0.1:3500/metrics` and `http://127.0.0.1:3500/traces?limit=20`.

## Pass criteria

- Step 4: tools appear and the calls succeed, and the cart view renders if the host shows MCP Apps.
- Step 6: only `search_products` is offered.
- Step 7: the calls you made are listed with durations and outcomes, and none of the text you
  typed appears anywhere in either page.
