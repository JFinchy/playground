import express from "express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { BACKENDS, getAdapter } from "./adapters.js";
import { basketCount } from "./cart.js";
import { access, errorReply, jsonBody, portTaken } from "./guard.js";
import { clearFrames, frameCount, getFrames, recordAll, tapResponse } from "./trace.js";
import { createServer } from "./server.js";

const port = Number(process.env.PORT ?? 3005);
// Loopback only unless asked: there is no authentication.
const host = process.env.HOST ?? "127.0.0.1";
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);

const app = express();
app.use(access(host, allowedOrigins));
app.post("/mcp", jsonBody);

// Stateless MCP: the factory builds a fresh server for every request, so nothing
// leaks between callers. Cart state lives behind explicit handles instead (see
// cart.ts). One entry point serves protocol 2026-07-28 and, through the SDK's
// stateless fallback, 2025 clients that still send `initialize`.
const handler = createMcpHandler(() => createServer(), {
  onerror: (err) => console.error("MCP request failed:", err),
});

const mcp = toNodeHandler({
  fetch: async (request, options) => tapResponse(await handler.fetch(request, options)),
});

app.all("/mcp", (req, res) => {
  if (req.body !== undefined) recordAll("in", req.body);
  void mcp(req, res, req.body);
});

app.get("/healthz", async (_req, res) => {
  const backends = await Promise.all(
    BACKENDS.map(async (b) => ({ backend: b, healthy: await getAdapter(b).health() })),
  );
  res.json({
    status: "ok",
    service: "mcp-techstore",
    baskets: basketCount(),
    frames: frameCount(),
    backends,
  });
});

// The protocol tap. This is a learning tool: it exists so you can watch
// server/discover (or a 2025 client's initialize), tools/list and tools/call on the wire.
app.get("/trace", (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  const frames = getFrames(Number.isFinite(limit) ? limit : undefined);

  if (req.query.format === "text") {
    res.type("text/plain").send(
      frames
        .map((f) => {
          const arrow = f.direction === "in" ? "-->" : "<--";
          const label = f.method ?? f.kind;
          return `#${f.seq} ${f.ts} ${arrow} ${label}\n${JSON.stringify(f.payload, null, 2)}`;
        })
        .join("\n\n") || "(no frames yet — call /mcp first)",
    );
    return;
  }

  res.json({ count: frames.length, total: frameCount(), frames });
});

app.delete("/trace", (_req, res) => {
  clearFrames();
  res.status(204).end();
});

// `/mcp` is POST-only, so a browser hitting the root would otherwise get a bare
// Express 404. Explain what this server is and how to reach it instead.
const ROUTES = [
  { method: "POST", path: "/mcp", note: "MCP endpoint (Streamable HTTP). Not browsable — POST JSON-RPC here." },
  { method: "GET", path: "/trace?format=text", note: "Raw JSON-RPC frames, both directions." },
  { method: "GET", path: "/trace", note: "Same, as JSON. Accepts ?limit=N." },
  { method: "DELETE", path: "/trace", note: "Clear the frame buffer." },
  { method: "GET", path: "/healthz", note: "Service status + backend reachability." },
];

const LIST_TOOLS_CURL = `curl -s -X POST http://localhost:${port}/mcp \\
  -H 'Content-Type: application/json' \\
  -H 'Accept: application/json, text/event-stream' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

app.get("/", (req, res) => {
  if (req.accepts(["html", "json"]) === "json") {
    res.json({ service: "mcp-techstore", mcpEndpoint: "/mcp", routes: ROUTES });
    return;
  }

  const rows = ROUTES.map(
    (r) =>
      `<tr><td><code>${r.method}</code></td><td><a href="${r.path}"><code>${r.path}</code></a></td><td>${r.note}</td></tr>`,
  ).join("");

  res.type("html").send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>mcp-techstore</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 15px/1.6 ui-sans-serif, system-ui, sans-serif; max-width: 44rem; margin: 3rem auto; padding: 0 1.25rem; }
  h1 { font-size: 1.3rem; margin-bottom: .25rem; }
  p.lede { color: #71717a; margin-top: 0; }
  table { border-collapse: collapse; width: 100%; margin: 1.25rem 0; }
  td, th { text-align: left; padding: .4rem .6rem; border-bottom: 1px solid #8884; vertical-align: top; }
  td:first-child { white-space: nowrap; opacity: .7; }
  pre { background: #8881; padding: .85rem; border-radius: 6px; overflow-x: auto; font-size: 13px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
</style></head><body>
<h1>mcp-techstore</h1>
<p class="lede">An MCP server for the TechStore playground. It is a <em>consumer</em> of
<code>api-rest</code>, <code>api-trpc</code>, <code>api-graphql</code> and <code>api-grpc</code> — not a backend.</p>

<table><tr><th>Method</th><th>Path</th><th></th></tr>${rows}</table>

<p><strong>There is no browsable UI here.</strong> The MCP endpoint speaks JSON-RPC over POST,
so opening it in a browser will not work. List the tools:</p>
<pre>${LIST_TOOLS_CURL}</pre>

<p>Then watch what just happened on the wire at
<a href="/trace?format=text"><code>/trace?format=text</code></a>.</p>

<p>The cart panel (<code>ui://techstore/cart.html</code>) is an MCP App — it renders inside an
MCP host's conversation, not as a page on this server.</p>
</body></html>`);
});

app.use(errorReply);

if (await portTaken(host, port)) {
  console.error(`Cannot listen on ${host}:${port}: EADDRINUSE, something already answers localhost:${port}`);
  process.exit(1);
}

app.listen(port, host, (error?: Error) => {
  // Express passes a failed bind here; ignored, it reads as a successful start.
  if (error) {
    console.error(`Cannot listen on ${host}:${port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`MCP TechStore  http://localhost:${port}/  (start here)`);
  console.log(`  mcp endpoint    http://localhost:${port}/mcp  (2026-07-28 and 2025 clients)`);
  console.log(`  protocol trace  http://localhost:${port}/trace?format=text`);
  console.log(`  health          http://localhost:${port}/healthz`);
});
