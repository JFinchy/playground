/**
 * /servers/<name>/mcp: one upstream, under its own names. The gateway reads each
 * message so policy and tracing apply, but keeps no protocol state of its own:
 * sessions, progress tokens, requestState and server-to-client requests all belong
 * to the client and the upstream, and cross unchanged.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { UpstreamConfig } from "./config.js";
import { openHop, type Hop } from "./hop.js";
import { cancellation, rpcError, sendJson, write } from "./http.js";
import { blockedMessage, filterTools, isBlockedCall } from "./policy.js";
import type { Redact } from "./redact.js";
import { encodeEvent, hasData, withMessage } from "./sse.js";
import type { Tracer } from "./trace.js";
import { forwardHeaders, isEventStream } from "./upstream.js";

const RELAYED = ["allow", "cache-control", "content-type", "mcp-protocol-version", "mcp-session-id", "x-accel-buffering"];

export async function passthrough(
  tracer: Tracer,
  upstream: UpstreamConfig,
  req: IncomingMessage,
  res: ServerResponse,
  message: any,
  redact?: Redact,
): Promise<void> {
  const traceparent = req.headers.traceparent as string | undefined;

  if (isBlockedCall(upstream, message)) {
    tracer.start({ upstream, route: "passthrough", httpMethod: "POST", message, traceparent }).finish("blocked");
    // A notification gets no reply, and must not reach the upstream either.
    if (message.id === undefined) res.writeHead(202).end();
    else sendJson(res, 200, rpcError(message.id, -32602, blockedMessage(message.params?.name)));
    return;
  }

  const signal = cancellation(res);
  let hop: Hop;
  try {
    hop = await openHop({
      tracer,
      route: "passthrough",
      upstream,
      httpMethod: req.method!,
      // The body sent on is the gateway's own serialization, so its type is too.
      headers: { ...forwardHeaders(req.headers), ...(message !== undefined && { "content-type": "application/json" }) },
      message,
      signal,
      traceparent,
    });
  } catch {
    if (!signal.aborted) sendJson(res, 502, rpcError(message?.id, -32603, `Upstream "${upstream.name}" is unavailable`));
    return;
  }

  const { response } = hop;
  const headers: Record<string, string> = {};
  for (const name of RELAYED) {
    const value = response.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  const status = response.statusCode ?? 502;

  const withheld = () =>
    rpcError(message?.id, -32603, "The gateway withheld a result it could not redact");

  /**
   * A response with its PII taken out, or `undefined` if it needs no rewriting.
   * Throws when that cannot be told: a body that is not one JSON-RPC message.
   */
  function redacted(reply: any): unknown {
    if (!redact) return undefined;
    if (typeof reply !== "object" || reply === null || Array.isArray(reply)) throw new Error("not a message");
    // Notifications and the server's own requests are not results.
    if (!("result" in reply) && !("error" in reply)) return undefined;
    return redact(reply, message?.method);
  }

  try {
    if (isEventStream(response)) {
      res.writeHead(status, headers);
      res.flushHeaders();
      for await (const frame of hop.frames) {
        const changed = filterTools(upstream, frame.message);
        // Keep-alives and other events that carry nothing.
        if (frame.message === undefined && !(redact && hasData(frame.raw))) {
          await write(res, frame.raw);
          continue;
        }
        try {
          // Re-serialized whenever it was scanned: the client then reads what was scanned.
          const safe = redacted(frame.message);
          const out = safe ?? (changed ? frame.message : undefined);
          await write(res, out === undefined ? frame.raw : withMessage(frame.raw, out));
        } catch {
          // A request gets told. A standing stream has nothing to answer, so the event is dropped.
          if (message?.id !== undefined) await write(res, encodeEvent(withheld()));
        }
      }
      res.end();
    } else {
      for await (const frame of hop.frames) {
        // An error that is not JSON-RPC is a web server's own page, which can carry
        // stack traces and file paths. The status is passed on, the page is not.
        if (status >= 400 && frame.raw && frame.message?.jsonrpc !== "2.0") {
          const error = rpcError(message?.id, -32603, `Upstream "${upstream.name}" answered HTTP ${status}`);
          sendJson(res, status, error, { ...headers, "content-type": "application/json" });
          continue;
        }
        const changed = filterTools(upstream, frame.message);
        let out = changed ? JSON.stringify(frame.message) : frame.raw;
        try {
          const safe = frame.raw ? redacted(frame.message) : undefined;
          if (safe !== undefined) out = JSON.stringify(safe);
        } catch {
          sendJson(res, 200, withheld(), { ...headers, "content-type": "application/json" });
          continue;
        }
        res.writeHead(status, headers).end(out);
      }
    }
  } catch {
    // The upstream broke off, or the client left. Either way the reply cannot be finished.
    res.destroy();
  }
}
