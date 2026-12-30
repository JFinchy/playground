/**
 * What /mcp knows about its upstreams: which protocol era each speaks, and how to
 * put a request to it either way. Only the era is remembered between requests.
 */
import type { UpstreamConfig } from "./config.js";
import { openHop } from "./hop.js";
import { LegacyBridge } from "./legacy.js";
import type { Tracer } from "./trace.js";

export const MODERN = "2026-07-28";

export interface Reply {
  /** A notification, or the response. Undefined for a keep-alive comment. */
  message: any;
  raw?: string;
  status: number;
}

export class UpstreamUnavailable extends Error {}

/** Values that cannot go in a header as they are travel base64-wrapped (SEP-2243). */
export function headerValue(value: string): string {
  const safe = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(value) && !value.startsWith("=?base64?");
  return safe ? value : `=?base64?${Buffer.from(value).toString("base64")}?=`;
}

export function modernHeaders(incoming: Record<string, string>, method: string, name?: string): Record<string, string> {
  const params = Object.fromEntries(Object.entries(incoming).filter(([key]) => key.startsWith("mcp-param-")));
  return {
    ...params,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": MODERN,
    "mcp-method": method,
    ...(name !== undefined && { "mcp-name": headerValue(name) }),
  };
}

export class UpstreamPool {
  private readonly eras = new Map<string, "modern" | "legacy">();
  readonly bridge: LegacyBridge;

  constructor(
    private readonly tracer: Tracer,
    private readonly timeoutMs: number,
  ) {
    this.bridge = new LegacyBridge(tracer);
  }

  /** server/discover, or for a 2025 server the result of its initialize handshake. */
  async discover(upstream: UpstreamConfig, meta: any, signal: AbortSignal): Promise<any> {
    const request = { jsonrpc: "2.0", id: "gateway-discover", method: "server/discover", params: { _meta: meta } };
    const hop = await openHop({
      tracer: this.tracer,
      route: "aggregated",
      upstream,
      headers: modernHeaders({}, "server/discover"),
      message: request,
      signal,
    });
    let reply: any;
    for await (const { message } of hop.frames) if (message?.result || message?.error) reply = message;
    if (reply?.result?.supportedVersions?.includes(MODERN)) {
      this.eras.set(upstream.name, "modern");
      return reply.result;
    }
    if ((hop.response.statusCode ?? 500) >= 500) throw new UpstreamUnavailable(`HTTP ${hop.response.statusCode}`);
    const session = await this.bridge.open(upstream, meta, signal);
    this.bridge.close(session);
    this.eras.set(upstream.name, "legacy");
    return session.initialize;
  }

  async era(upstream: UpstreamConfig, meta: any, signal: AbortSignal): Promise<"modern" | "legacy"> {
    // The call that follows may run as long as it likes; finding out who we are calling may not.
    if (!this.eras.has(upstream.name)) {
      await this.discover(upstream, meta, AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]));
    }
    return this.eras.get(upstream.name)!;
  }

  /** Sends one request and yields what comes back: notifications, then the response. */
  async *send(
    upstream: UpstreamConfig,
    message: any,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): AsyncGenerator<Reply> {
    try {
      if ((await this.era(upstream, message.params?._meta, signal)) === "legacy") {
        for await (const reply of this.bridge.request(upstream, message, signal)) yield { message: reply, status: 200 };
        return;
      }
      const hop = await openHop({ tracer: this.tracer, route: "aggregated", upstream, headers, message, signal });
      const status = hop.response.statusCode ?? 502;
      for await (const frame of hop.frames) yield { message: frame.message, raw: frame.raw, status };
    } catch (error) {
      // It may come back as something else, so ask again next time.
      if (!signal.aborted) this.eras.delete(upstream.name);
      throw error;
    }
  }

  /** `send` for callers that only want the response. */
  async ask(upstream: UpstreamConfig, message: any, headers: Record<string, string>, signal: AbortSignal): Promise<any> {
    let response: any;
    for await (const reply of this.send(upstream, message, headers, signal)) {
      if (reply.message?.result || reply.message?.error) response = reply.message;
    }
    if (!response) throw new UpstreamUnavailable("no response");
    return response;
  }
}
