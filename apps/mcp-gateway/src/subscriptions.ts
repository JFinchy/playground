/**
 * subscriptions/listen on /mcp: one stream downstream, one per upstream behind it.
 * Each upstream gets the client's request id as its subscription id, and only the
 * resource URIs that are its own.
 *
 * If an upstream stream breaks, the downstream one is cut without a result, so the
 * client listens again instead of silently missing that upstream's notifications.
 * 2025 upstreams are left out: the bridge holds no standing session to hear them on.
 */
import type { ServerResponse } from "node:http";
import type { UpstreamConfig } from "./config.js";
import { openHop, type Frame, type Hop } from "./hop.js";
import { rpcError, sendJson, write } from "./http.js";
import { qualifyUri, resolveUri, type Upstreams } from "./namespace.js";
import { encodeEvent } from "./sse.js";
import type { Tracer } from "./trace.js";
import { modernHeaders, type UpstreamPool } from "./upstreams.js";

const SUBSCRIPTION_ID = "io.modelcontextprotocol/subscriptionId";
const CHANGES = ["toolsListChanged", "promptsListChanged", "resourcesListChanged"] as const;
const KEEP_ALIVE_MS = 15_000;

interface Leg {
  upstream: UpstreamConfig;
  hop: Hop;
  honored: any;
}

export interface ListenContext {
  upstreams: Upstreams;
  pool: UpstreamPool;
  tracer: Tracer;
  timeoutMs: number;
}

export async function listen(
  { upstreams, pool, tracer, timeoutMs }: ListenContext,
  res: ServerResponse,
  message: any,
  incoming: Record<string, string>,
  signal: AbortSignal,
): Promise<void> {
  const filter = message.params?.notifications;
  if (typeof filter !== "object" || filter === null) {
    return sendJson(res, 200, rpcError(message.id, -32602, "Invalid params: 'notifications' is required"));
  }
  const uris: unknown[] = Array.isArray(filter.resourceSubscriptions) ? filter.resourceSubscriptions : [];

  async function open(upstream: UpstreamConfig): Promise<Leg | undefined> {
    const own = uris.flatMap((uri) => {
      const target = resolveUri(upstreams, uri);
      return target?.upstream === upstream ? [target.local] : [];
    });
    const wanted = {
      ...Object.fromEntries(CHANGES.filter((key) => filter[key] === true).map((key) => [key, true])),
      ...(own.length && { resourceSubscriptions: own }),
    };
    if (Object.keys(wanted).length === 0) return undefined;

    // The deadline covers only the acknowledgement; the stream then lives as long as the client.
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(new DOMException("no acknowledgement", "TimeoutError")), timeoutMs);
    try {
      const both = AbortSignal.any([signal, late.signal]);
      if ((await pool.era(upstream, message.params._meta, both)) === "legacy") return undefined;
      const hop = await openHop({
        tracer,
        route: "aggregated",
        upstream,
        headers: modernHeaders(incoming, message.method),
        message: { ...message, params: { ...message.params, notifications: wanted } },
        signal: both,
      });
      for (;;) {
        const { value, done } = await hop.frames.next();
        if (done) return undefined;
        if (value.message?.method === "notifications/subscriptions/acknowledged") {
          return { upstream, hop, honored: value.message.params.notifications ?? {} };
        }
        if (value.message?.error) {
          await hop.frames.return(undefined);
          return undefined;
        }
      }
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  const legs = (await Promise.all([...upstreams.values()].map(open))).filter((leg) => leg !== undefined);
  if (signal.aborted) {
    // Reading is what closes a span, so close the ones that will never be read.
    for (const { hop } of legs) void hop.frames.return(undefined);
    return;
  }

  const stamp = { [SUBSCRIPTION_ID]: message.id };
  const honored: any = {};
  for (const { upstream, honored: part } of legs) {
    for (const key of CHANGES) if (part[key]) honored[key] = true;
    for (const uri of part.resourceSubscriptions ?? []) {
      (honored.resourceSubscriptions ??= []).push(qualifyUri(upstream, uri));
    }
  }

  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
  await write(
    res,
    encodeEvent({
      jsonrpc: "2.0",
      method: "notifications/subscriptions/acknowledged",
      params: { notifications: honored, _meta: stamp },
    }),
  );
  const keepAlive = setInterval(() => void write(res, ": keepalive\n\n"), KEEP_ALIVE_MS);
  let closing = false;

  async function forward({ upstream, hop }: Leg, frame: Frame): Promise<boolean> {
    const note = frame.message;
    if (note?.result || note?.error) return true;
    if (!note?.method) return false;
    const params = { ...note.params, _meta: { ...note.params?._meta, ...stamp } };
    if (typeof params.uri === "string") params.uri = qualifyUri(upstream, params.uri);
    await write(res, encodeEvent({ ...note, params }));
    return false;
  }

  async function pump(leg: Leg): Promise<void> {
    try {
      let finished = false;
      // To the end of the stream even after the result, so the span closes complete.
      for await (const frame of leg.hop.frames) finished = (await forward(leg, frame)) || finished;
      if (!finished) throw new Error("stream ended without a result");
    } catch {
      if (!signal.aborted && !closing) {
        closing = true;
        res.destroy();
      }
    }
  }

  try {
    await Promise.all(legs.map(pump));
    if (!signal.aborted && !closing) {
      res.end(encodeEvent({ jsonrpc: "2.0", id: message.id, result: { resultType: "complete", _meta: stamp } }));
    }
  } finally {
    clearInterval(keepAlive);
  }
}
