import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { isJsonContentType } from "@modelcontextprotocol/server";
import { Aggregator } from "./aggregate.js";
import { parseConfig, type GatewayConfig } from "./config.js";
import { rpcError, sendJson } from "./http.js";
import { passthrough } from "./passthrough.js";
import { Tracer } from "./trace.js";
import { UpstreamPool } from "./upstreams.js";

export interface Gateway {
  url: string;
  address: string;
  port: number;
  close(): Promise<void>;
}

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

async function readBody(req: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function startGateway(
  input: GatewayConfig,
  { port = 3500, host = "127.0.0.1" }: { port?: number; host?: string } = {},
): Promise<Gateway> {
  const config = parseConfig(input);
  const upstreams = new Map(config.upstreams.map((upstream) => [upstream.name, upstream]));
  const tracer = new Tracer(config.maxTraces);
  const timeoutMs = config.listTimeoutMs ?? 5_000;
  const pool = new UpstreamPool(tracer, timeoutMs);
  const aggregator = new Aggregator(config, pool, tracer, timeoutMs);
  const loopbackOnly = host === "127.0.0.1" || host === "::1" || host === "localhost";

  /**
   * Against DNS rebinding and drive-by pages. A browser omits Origin on a same-origin
   * GET, so on a loopback bind the Host header is checked too: that is what protects /traces.
   */
  function refused(req: IncomingMessage): string | undefined {
    const { origin, host: hostHeader } = req.headers;
    if (origin !== undefined && !LOOPBACK_ORIGIN.test(origin) && !config.allowedOrigins?.includes(origin)) {
      return "Origin not allowed";
    }
    if (loopbackOnly && !LOOPBACK_HOSTS.has((hostHeader ?? "").replace(/:\d+$/, "").toLowerCase())) {
      return "Host not allowed";
    }
    return undefined;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const why = refused(req);
    if (why) return sendJson(res, 403, rpcError(null, -32600, why));

    const { pathname, searchParams } = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && pathname === "/traces") {
      const spans = tracer.traces({
        limit: Number(searchParams.get("limit")),
        upstream: searchParams.get("upstream") ?? undefined,
        traceId: searchParams.get("traceId") ?? undefined,
      });
      return sendJson(res, 200, { spans });
    }
    if (req.method === "GET" && pathname === "/metrics") return sendJson(res, 200, tracer.metrics());
    if (req.method === "GET" && pathname === "/") {
      return sendJson(res, 200, {
        service: "mcp-gateway",
        mcpEndpoint: "/mcp",
        upstreams: config.upstreams.map(({ name }) => ({ name, mcpEndpoint: `/servers/${name}/mcp` })),
        traces: "/traces",
        metrics: "/metrics",
      });
    }

    const route = /^\/servers\/([^/]+)\/mcp$/.exec(pathname);
    const upstream = route ? upstreams.get(route[1]!) : undefined;
    if (!upstream && pathname !== "/mcp") return sendJson(res, 404, rpcError(null, -32601, "Not found"));
    // /mcp is stateless: no session to GET a stream from or DELETE.
    const methods = upstream ? ["POST", "GET", "DELETE"] : ["POST"];
    if (!methods.includes(req.method ?? "")) {
      res.writeHead(405, { allow: methods.join(", ") }).end();
      return;
    }

    let message: unknown;
    if (req.method === "POST") {
      if (!isJsonContentType(req.headers["content-type"])) {
        return sendJson(res, 415, rpcError(null, -32600, "Content-Type must be application/json"));
      }
      const body = await readBody(req);
      if (body === undefined) return sendJson(res, 413, rpcError(null, -32600, "Request body too large"));
      try {
        message = JSON.parse(body);
      } catch {
        return sendJson(res, 400, rpcError(null, -32700, "Parse error"));
      }
      // A batch could carry a blocked call past the checks, and no current protocol version has them.
      if (typeof message !== "object" || message === null || Array.isArray(message)) {
        return sendJson(res, 400, rpcError(null, -32600, "Expected a single JSON-RPC message"));
      }
    }
    if (upstream) await passthrough(tracer, upstream, req, res, message);
    else await aggregator.handle(req, res, message);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error("[mcp-gateway]", error);
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, rpcError(null, -32603, "Internal error"));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const bound = server.address() as AddressInfo;

  return {
    url: `http://${host.includes(":") ? `[${host}]` : host}:${bound.port}`,
    address: bound.address,
    port: bound.port,
    async close() {
      pool.bridge.shutdown();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
