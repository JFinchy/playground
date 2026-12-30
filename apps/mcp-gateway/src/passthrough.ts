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
import { withMessage } from "./sse.js";
import type { Tracer } from "./trace.js";
import { forwardHeaders, isEventStream } from "./upstream.js";

const RELAYED = ["allow", "cache-control", "content-type", "mcp-protocol-version", "mcp-session-id", "x-accel-buffering"];

export async function passthrough(
  tracer: Tracer,
  upstream: UpstreamConfig,
  req: IncomingMessage,
  res: ServerResponse,
  message: any,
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

  try {
    if (isEventStream(response)) {
      res.writeHead(status, headers);
      res.flushHeaders();
      for await (const frame of hop.frames) {
        const changed = filterTools(upstream, frame.message);
        await write(res, changed ? withMessage(frame.raw, frame.message) : frame.raw);
      }
      res.end();
    } else {
      for await (const frame of hop.frames) {
        const changed = filterTools(upstream, frame.message);
        res.writeHead(status, headers).end(changed ? JSON.stringify(frame.message) : frame.raw);
      }
    }
  } catch {
    // The upstream broke off, or the client left. Either way the reply cannot be finished.
    res.destroy();
  }
}
