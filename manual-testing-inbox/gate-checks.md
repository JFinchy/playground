# gate checks and gateway PII redaction

Branch: `JFinchy/swarm-gate`
Files changed: `apps/gate-checks`, `vendor/gate`, `apps/mcp-gateway`, `apps/mcp-dummies`,
`apps/mcp-rag`, `pnpm-workspace.yaml` (see `git log` on the branch)

## What to verify

The gateway can take PII out of tool results (`redactPii`, off by default), and the
gateway, dummies and mcp-rag refuse some requests they used to mishandle. Tests cover
this with SDK clients; a person should check that a real MCP client still works through
the gateway with redaction on.

## Steps

1. `pnpm --filter mcp-dummies build && pnpm --filter mcp-dummies start`
2. Copy `apps/mcp-gateway/gateway.config.json`, add `"redactPii": true`, and in another
   terminal run `GATEWAY_CONFIG=/path/to/the/copy.json pnpm --filter mcp-gateway dev`.
3. Connect an MCP client to `http://127.0.0.1:3500/servers/core/mcp` and call `echo` with
   an email address of your choosing as `text`.
4. Call `add` and `mixed_content` the same way.
5. Stop the gateway, start it without `GATEWAY_CONFIG`, and repeat step 3.

## Pass criteria

- Step 3 returns `[EMAIL_1]` instead of the address.
- Step 4 returns the normal sum, and the image and other content arrive intact.
- Step 5 returns the address unchanged.
