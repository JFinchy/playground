import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, InMemoryServerEventBus, type McpServer, type ServerNotifier } from "@modelcontextprotocol/server";

export interface Endpoint {
  handle(req: IncomingMessage, res: ServerResponse): void | Promise<void>;
  close(): Promise<void>;
}

/**
 * A 2026-07-28 endpoint: a fresh server per request (2025 clients go through the
 * SDK's stateless fallback). `notify` reaches open subscriptions/listen streams.
 */
export function statelessEndpoint(factory: (notify: ServerNotifier) => McpServer): Endpoint {
  const handler = createMcpHandler(() => factory(handler.notify), {
    bus: new InMemoryServerEventBus(),
    onerror: (error) => console.error("[mcp-dummies]", error.message),
  });
  const node = toNodeHandler(handler);
  return { handle: (req, res) => node(req, res), close: () => handler.close() };
}

export interface Listening {
  url: string;
  close(): Promise<void>;
}

/** The SDK's own limit on a request body. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Serves one endpoint at /mcp on loopback only: these servers have no auth. */
export async function listen(endpoint: Endpoint, port: number): Promise<Listening> {
  const server = createServer((req, res) => {
    // Split, not parsed: `new URL` throws on a path such as "//", which would end the process.
    if ((req.url ?? "/").split("?")[0] !== "/mcp") {
      res.writeHead(404).end("POST /mcp");
      return;
    }
    // Streamable HTTP requires Origin validation, against DNS rebinding.
    const { origin } = req.headers;
    if (origin !== undefined && !LOOPBACK_ORIGIN.test(origin)) {
      res.writeHead(403).end("Origin not allowed");
      return;
    }
    // The SDK refuses an oversized body before reading it and closes the socket, so the
    // client mostly sees a reset instead of the 413. Read it through, then answer.
    if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) {
      req.resume().once("end", () => res.writeHead(413).end("Request body too large"));
      return;
    }
    void endpoint.handle(req, res);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    async close() {
      await endpoint.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
