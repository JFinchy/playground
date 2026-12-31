# MCP dummy servers: the Apps view in a real host

Branch: `JFinchy/swarm-mcp-dummies`
Files changed: `apps/mcp-dummies/`

## What to verify

The conformance suite checks the MCP Apps view over the wire (MIME type, inlined
script, CSP metadata, tool links). Nothing has rendered it, so the handshake and
the button inside a host's sandboxed iframe are unproven.

## Steps

1. `pnpm --filter mcp-dummies build && pnpm --filter mcp-dummies start`
2. Connect an MCP Apps host to `http://127.0.0.1:3303/mcp`. A hosted client such
   as Claude needs a tunnel: `npx cloudflared tunnel --url http://localhost:3303`,
   then add the tunnel URL plus `/mcp` as a custom connector.
3. Ask it to call `show_counter`.
4. Click **Increment** in the view.

## Pass criteria

The view appears showing `Count: 0` (or the current count), and each click raises
the number by one. `increment_counter` is not offered to the model.
