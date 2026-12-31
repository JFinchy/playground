import express, { type Express } from "express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Rag } from "./rag.js";
import { createServer } from "./server.js";

/** The SDK's own limit on a request body. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function createApp(rag: Rag): Express {
  const app = express();

  // Stateless MCP, as in mcp-techstore: a fresh server per request. One entry point serves
  // protocol 2026-07-28 and, through the SDK's stateless fallback, 2025 clients.
  const handler = createMcpHandler(() => createServer(rag), {
    onerror: (err) => console.error("MCP request failed:", err),
  });
  const mcp = toNodeHandler(handler);

  app.all("/mcp", (req, res) => {
    // Streamable HTTP requires Origin validation, against DNS rebinding.
    const { origin } = req.headers;
    if (origin !== undefined && !LOOPBACK_ORIGIN.test(origin)) {
      res.status(403).json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Origin not allowed" } });
      return;
    }
    // The SDK refuses an oversized body before reading it and closes the socket, so the
    // client mostly sees a reset instead of the 413. Read it through, then answer.
    if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) {
      req.resume().once("end", () => {
        res.status(413).json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body too large" } });
      });
      return;
    }
    // The SDK reads the body itself: it bounds the size (4 MiB) and answers a bad one
    // in JSON-RPC, where express.json() answered with an HTML page holding a stack trace.
    void mcp(req, res);
  });

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok", service: "mcp-rag", ...rag.stats });
  });

  app.get("/", (_req, res) => {
    res.json({ service: "mcp-rag", mcpEndpoint: "POST /mcp", health: "GET /healthz" });
  });

  return app;
}
