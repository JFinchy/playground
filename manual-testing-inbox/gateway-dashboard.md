# Gateway traces and metrics in the dashboard

Branch: `JFinchy/swarm-dashboard`
Files changed: see `git log` on the branch (`apps/mcp-gateway/src/otel.ts`,
`apps/web-react/src/components/GatewayDashboard.tsx`, `apps/web-react/vite.config.ts`, `e2e/`)

## What to verify

web-react has a **Dashboard → MCP gateway** view of the gateway's hops, and the gateway can
export them over OTLP. The export has only met a collector double, and nobody has judged
whether the view is useful or how it reads with a screen reader.

## Steps

1. `pnpm dev` (storefront and APIs). Open http://localhost:4000, click **Dashboard**, then
   **MCP gateway**, with no gateway running.
2. In two more terminals: `pnpm dev:dummies` and `pnpm --filter mcp-gateway dev`. Press
   **Try again**.
3. Make one call that works and one that fails:
   ```sh
   for tool in echo fail; do curl -s http://127.0.0.1:3500/servers/core/mcp \
     -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
     -H 'mcp-protocol-version: 2026-07-28' -H 'mcp-method: tools/call' -H "mcp-name: $tool" \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"'$tool'","arguments":{"text":"hi"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'; echo; done
   ```
4. Stop the gateway with Ctrl-C while the view is open. Wait ten seconds, then click **Shop**
   and add something to the cart.
5. Export to a real collector. Any OTLP/HTTP one will do; with Docker, Jaeger is one (this
   command has not been run):
   ```sh
   docker run --rm -p 127.0.0.1:4318:4318 -p 127.0.0.1:16686:16686 jaegertracing/jaeger:latest
   ```
   Then, from the repository root:
   ```sh
   node -e 'const c=require("./apps/mcp-gateway/gateway.config.json");c.otlpTracesUrl="http://127.0.0.1:4318/v1/traces";require("fs").writeFileSync("gateway.otel.json",JSON.stringify(c,null,2))'
   GATEWAY_CONFIG=$PWD/gateway.otel.json pnpm --filter mcp-gateway dev
   ```
   Repeat step 3, open http://localhost:16686 and pick service `mcp-gateway`. Delete
   `gateway.otel.json` afterwards.

## Pass criteria

- Step 1: "The MCP gateway is not running", with a **Try again** button.
- Steps 2-3: hops, p50/p95, failures and sizes appear and refresh about every 5 seconds.
  No token or cost figures anywhere.
- Step 4: the view says the gateway is not running; the shop and cart work as before.
- Step 5: the same spans, with the same trace ids as `http://127.0.0.1:3500/traces`, failed
  ones marked as errors.
