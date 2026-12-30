/** Who may call this server, and what it will read. There is no authentication. */
import { connect } from "node:net";
import cors from "cors";
import express, { type ErrorRequestHandler, type RequestHandler, type Response } from "express";
import { isJsonContentType } from "@modelcontextprotocol/server";

/** Tool arguments are tiny; this leaves a long one room to reach the tool and be answered there. */
const MAX_BODY = "1mb";
/** No MCP message nests this far, and re-serializing a very deep one overflows the stack. */
const MAX_DEPTH = 128;
const LOOPBACK_BINDS = new Set(["127.0.0.1", "::1", "localhost"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function refuse(res: Response, status: number, message: string, code = -32600): void {
  res.status(status).json({ jsonrpc: "2.0", id: null, error: { code, message } });
}

/**
 * Against drive-by pages and DNS rebinding, on every route. Only a page served from this
 * machine, or from an origin named in `allowedOrigins`, is let through and given CORS
 * headers. A browser omits Origin on a same-origin GET, so on a loopback bind the Host
 * header is checked too: that is what protects /trace.
 */
export function access(bind: string, allowedOrigins: string[]): RequestHandler[] {
  const loopbackBind = LOOPBACK_BINDS.has(bind);
  const check: RequestHandler = (req, res, next) => {
    const { origin, host = "" } = req.headers;
    if (origin !== undefined && !LOOPBACK_ORIGIN.test(origin) && !allowedOrigins.includes(origin)) {
      return refuse(res, 403, "Origin not allowed");
    }
    if (loopbackBind && !LOOPBACK_HOSTS.has(host.replace(/:\d+$/, "").toLowerCase())) {
      return refuse(res, 403, "Host not allowed");
    }
    next();
  };
  // Reflects the origin, which by now is one that passed.
  return [check, cors({ origin: true })];
}

const answers = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port, timeout: 1_000 });
    const done = (taken: boolean) => (socket.destroy(), resolve(taken));
    socket.once("connect", () => done(true)).once("error", () => done(false)).once("timeout", () => done(false));
  });

/**
 * Whether `localhost:port` is already someone's. Binding one loopback address does not
 * say: macOS allows it beside a server on every address, or on the other loopback, and
 * clients of `localhost` then reach either one.
 */
export async function portTaken(bind: string, port: number): Promise<boolean> {
  if (!LOOPBACK_BINDS.has(bind)) return false;
  return (await Promise.all(["127.0.0.1", "::1"].map((host) => answers(host, port)))).includes(true);
}

/** Walks with its own stack, so the check cannot overflow the one it protects. */
function tooDeep(body: unknown): boolean {
  const pending: [unknown, number][] = [[body, 1]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [value, depth] = next;
    if (typeof value !== "object" || value === null) continue;
    if (depth > MAX_DEPTH) return true;
    for (const child of Object.values(value)) pending.push([child, depth + 1]);
  }
  return false;
}

/**
 * Reads a POST body here, so the SDK never reads one itself: its type check comes first,
 * then every body that passes it is parsed, bounded in size and depth.
 */
export const jsonBody: RequestHandler[] = [
  (req, res, next) => {
    if (isJsonContentType(req.headers["content-type"])) return next();
    refuse(res, 415, "Content-Type must be application/json");
  },
  express.json({ limit: MAX_BODY, type: () => true }),
  (req, res, next) => {
    if (tooDeep(req.body)) return refuse(res, 400, "Request nested too deeply");
    next();
  },
];

/** In place of express's HTML error page, which carries a stack trace and absolute paths. */
export const errorReply: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error?.status >= 400 && error.status < 500 ? (error.status as number) : 500;
  if (status === 500) {
    console.error(error);
    return refuse(res, 500, "Internal error", -32603);
  }
  if (status === 413) return refuse(res, 413, "Request body too large");
  if (status === 400) return refuse(res, 400, "Parse error", -32700);
  refuse(res, status, "Request body could not be read");
};
