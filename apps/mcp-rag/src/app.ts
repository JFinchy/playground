import express, { type Express } from "express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Rag } from "./rag.js";
import { createServer } from "./server.js";

export function createApp(rag: Rag): Express {
  const app = express();
  app.use(express.json());

  // Stateless MCP, as in mcp-techstore: a fresh server per request. One entry point serves
  // protocol 2026-07-28 and, through the SDK's stateless fallback, 2025 clients.
  const handler = createMcpHandler(() => createServer(rag), {
    onerror: (err) => console.error("MCP request failed:", err),
  });
  const mcp = toNodeHandler(handler);

  app.all("/mcp", (req, res) => void mcp(req, res, req.body));

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok", service: "mcp-rag", ...rag.stats });
  });

  app.get("/", (_req, res) => {
    res.json({ service: "mcp-rag", mcpEndpoint: "POST /mcp", health: "GET /healthz" });
  });

  return app;
}
