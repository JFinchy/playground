import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createHttp2Server, type Http2ServerRequest, type Http2ServerResponse, type ServerHttp2Session } from "node:http2";
import { createServer as createTcpServer, type AddressInfo, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { Code, ConnectError, cors as connectCors, type Interceptor } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { Prisma } from "@techstore/db";
import cors from "cors";
import { mayCall } from "./access.js";
import { TechStoreService } from "./gen/techstore/v1/techstore_pb.js";
import { assertPortFree, LOOPBACK_BINDS } from "./port.js";
import { createService } from "./service.js";

/** What every HTTP/2 connection starts with; no HTTP/1.1 request does. */
const HTTP2_PREFACE = Buffer.from("PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n");
const SNIFF_TIMEOUT_MS = 10_000;
const SHUTDOWN_GRACE_MS = 2_000;

/** Reads just enough of a new connection to tell which HTTP version it speaks. */
function sniff(socket: Socket, route: (isHttp2: boolean) => void): void {
  let head = Buffer.alloc(0);
  const drop = () => socket.destroy();
  const onData = (chunk: Buffer) => {
    head = Buffer.concat([head, chunk]);
    const length = Math.min(head.length, HTTP2_PREFACE.length);
    const matches = head.subarray(0, length).equals(HTTP2_PREFACE.subarray(0, length));
    if (matches && length < HTTP2_PREFACE.length) return;

    socket.off("data", onData).off("end", drop).off("timeout", drop);
    socket.setTimeout(0);
    // Put the bytes back so the chosen server reads the connection from the start.
    socket.pause();
    socket.unshift(head);
    route(matches);
    // A tick later: resuming at once loses the bytes on the HTTP/2 path, which
    // has not started reading yet.
    process.nextTick(() => socket.resume());
  };
  socket.on("data", onData).on("end", drop).on("timeout", drop);
  socket.setTimeout(SNIFF_TIMEOUT_MS);
}

// P1008: gave up waiting for SQLite's lock. "database is locked": SQLite refused without waiting.
const isDatabaseBusy = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  (error.code === "P1008" || String(error.meta?.message).includes("database is locked"));

/** Keeps database and other internal error text out of responses. */
const hideInternalErrors: Interceptor = (next) => async (request) => {
  try {
    return await next(request);
  } catch (error) {
    if (error instanceof ConnectError) throw error;
    console.error(error);
    if (isDatabaseBusy(error)) {
      throw new ConnectError("the database is busy; try again", Code.Unavailable);
    }
    throw new ConnectError("internal error", Code.Internal);
  }
};

export interface ApiServer {
  /**
   * Resolves with the port in use (useful when asked for port 0). Loopback only unless
   * `host` says otherwise: there is no authentication. Rejects when the port is taken.
   */
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
  /** Price streams still running on the server. */
  activeStreams(): number;
}

/**
 * One port for both HTTP versions. gRPC needs HTTP/2, while browsers cannot
 * speak cleartext HTTP/2 and so need HTTP/1.1 for Connect and gRPC-Web. Node
 * has no cleartext server that accepts both, so a TCP server looks at the first
 * bytes of each connection and hands it to an HTTP/1.1 or an HTTP/2 server.
 */
export function createApiServer({ headersTimeoutMs = 60_000 } = {}): ApiServer {
  const shutdown = new AbortController();
  const service = createService();
  const handler = connectNodeAdapter({
    routes: (router) => router.service(TechStoreService, service.impl),
    interceptors: [hideInternalErrors],
    shutdownSignal: shutdown.signal,
    readMaxBytes: 1024 * 1024,
  });
  // Reflects the caller's origin, which by then is one that passed.
  const allowCors = cors({
    origin: true,
    methods: [...connectCors.allowedMethods],
    allowedHeaders: [...connectCors.allowedHeaders],
    exposedHeaders: [...connectCors.exposedHeaders],
  });

  let inFlight = 0;
  let loopbackBind = true;
  const onRequest = (
    request: IncomingMessage | Http2ServerRequest,
    response: ServerResponse | Http2ServerResponse,
  ) => {
    inFlight++;
    response.once("close", () => inFlight--);
    if (!mayCall(request.headers, loopbackBind)) {
      // Connect and gRPC clients both read 403 as PermissionDenied.
      (response as ServerResponse).writeHead(403, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: "permission_denied", message: "not a caller from this machine" }));
      return;
    }
    allowCors(request as IncomingMessage, response as ServerResponse, () => handler(request, response));
  };

  const http1 = createHttpServer(
    { headersTimeout: headersTimeoutMs, connectionsCheckingInterval: Math.min(headersTimeoutMs, 30_000) },
    onRequest,
  );
  const http2 = createHttp2Server(onRequest);
  const sockets = new Set<Socket>();
  const sessions = new Set<ServerHttp2Session>();
  http2.on("session", (session) => {
    sessions.add(session);
    session.once("close", () => sessions.delete(session));
  });

  const tcp = createTcpServer({ allowHalfOpen: true, noDelay: true }, (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    sniff(socket, (isHttp2) => {
      // Node's HTTP/2 does not watch for the client's FIN: it relies on the socket closing
      // itself. Without this, a killed client's connection and session stay until shutdown.
      if (isHttp2) socket.allowHalfOpen = false;
      (isHttp2 ? http2 : http1).emit("connection", socket);
    });
  });

  return {
    async listen(port, host = "127.0.0.1") {
      await assertPortFree(host, port);
      loopbackBind = LOOPBACK_BINDS.has(host);
      return new Promise((resolve, reject) => {
        tcp.once("error", reject);
        tcp.listen(port, host, () => {
          tcp.off("error", reject);
          // Node starts enforcing its HTTP/1.1 header and request timeouts on
          // this event, which a server fed by hand never emits by itself.
          http1.emit("listening");
          resolve((tcp.address() as AddressInfo).port);
        });
      });
    },

    async close() {
      const closed = new Promise<void>((resolve) => tcp.close(() => resolve()));
      // Ends running handlers; their clients get this error.
      shutdown.abort(new ConnectError("server is shutting down", Code.Unavailable));
      for (const session of sessions) session.close();
      http1.close(); // stops the timeout checks
      http1.closeIdleConnections();

      const deadline = Date.now() + SHUTDOWN_GRACE_MS;
      while (inFlight > 0 && Date.now() < deadline) await sleep(10);
      // What is left are idle keep-alive connections and stragglers.
      for (const socket of sockets) socket.destroySoon();
      const force = setTimeout(() => sockets.forEach((socket) => socket.destroy()), SHUTDOWN_GRACE_MS);
      await closed;
      clearTimeout(force);
    },

    activeStreams: service.activeStreams,
  };
}
