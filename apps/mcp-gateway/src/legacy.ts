/**
 * A 2025-era upstream behind the stateless /mcp endpoint.
 *
 * Each downstream request gets its own upstream session, opened with that client's
 * capabilities, so one client's roots or log level never leak into another's. When the
 * upstream sends a server-to-client request (roots/list, sampling, elicitation), on
 * the call's stream or on the session's own GET stream, the
 * gateway keeps the upstream streams open, answers the client `input_required`, and
 * carries on reading once the client retries with the response. The retry therefore
 * has to reach this same gateway process.
 */
import { randomBytes } from "node:crypto";
import type { UpstreamConfig } from "./config.js";
import { openHop, type Hop } from "./hop.js";
import { rpcError, rpcResult } from "./http.js";
import type { Tracer } from "./trace.js";

const VERSION = "2025-11-25";
const LOG_LEVEL = "io.modelcontextprotocol/logLevel";
const CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
const CLIENT_INFO = "io.modelcontextprotocol/clientInfo";
const BRIDGED = new Set(["roots/list", "sampling/createMessage", "elicitation/create"]);
const PARKED_TTL_MS = 5 * 60_000;
const MAX_PARKED = 100;
const GET_STREAM_MS = 2_000;
/** Marks the end of the call's own stream. */
const END = Symbol("end of stream");

/** What the upstream says, from either of its streams, in arrival order. */
class Inbox {
  private readonly items: any[] = [];
  private wake?: () => void;

  push(item: unknown): void {
    this.items.push(item);
    this.wake?.();
  }

  async next(): Promise<any> {
    while (this.items.length === 0) await new Promise<void>((resolve) => (this.wake = resolve));
    return this.items.shift();
  }

  /** Feeds a stream in without waiting on it. A broken stream ends like a closed one. */
  follow(hop: Hop, then?: symbol): void {
    void (async () => {
      try {
        for await (const { message } of hop.frames) if (message) this.push(message);
      } catch {
        // Reported by the hop's span.
      }
      if (then) this.push(then);
    })();
  }
}

interface Session {
  upstream: UpstreamConfig;
  headers: Record<string, string>;
  initialize: any;
  /** Whether the client can be asked anything. */
  asks: boolean;
  /** Aborting it drops every stream of the session. */
  life: AbortController;
}

interface Parked {
  session: Session;
  hop: Hop;
  inbox: Inbox;
  /** Id of the request on the upstream stream, and of the server's question. */
  requestId: unknown;
  questionId: unknown;
  key: string;
  /** Method and target the retry has to repeat. */
  binding: string;
  progressToken: unknown;
  logs: boolean;
  timer: NodeJS.Timeout;
}

const bindingOf = (message: any) => `${message.method} ${message.params?.name ?? message.params?.uri ?? ""}`;

export class LegacyBridge {
  private readonly parked = new Map<string, Parked>();

  constructor(private readonly tracer: Tracer) {}

  private hop(session: Pick<Session, "upstream" | "headers">, message: unknown, signal?: AbortSignal, httpMethod?: string) {
    return openHop({
      tracer: this.tracer,
      route: "aggregated",
      upstream: session.upstream,
      headers: session.headers,
      message,
      signal,
      httpMethod,
    });
  }

  private async drain(hop: Hop): Promise<any> {
    let reply: any;
    for await (const { message } of hop.frames) if (message?.result || message?.error) reply = message;
    return reply;
  }

  async open(upstream: UpstreamConfig, meta: any, signal: AbortSignal): Promise<Session> {
    const base = {
      upstream,
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } as Record<string, string>,
    };
    const declared = meta?.[CAPABILITIES] ?? {};
    const capabilities = Object.fromEntries(
      ["roots", "sampling", "elicitation"].flatMap((key) => (declared[key] ? [[key, declared[key]]] : [])),
    );
    const clientInfo = meta?.[CLIENT_INFO] ?? { name: "mcp-gateway", version: "0.0.0" };
    const hop = await this.hop(
      base,
      { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: VERSION, capabilities, clientInfo } },
      signal,
    );
    const reply = await this.drain(hop);
    if (!reply?.result) throw new Error(`initialize failed: HTTP ${hop.response.statusCode}`);

    const id = hop.response.headers["mcp-session-id"];
    const session: Session = {
      ...base,
      headers: {
        ...base.headers,
        "mcp-protocol-version": reply.result.protocolVersion,
        ...(typeof id === "string" && { "mcp-session-id": id }),
      },
      initialize: reply.result,
      asks: Object.keys(capabilities).length > 0,
      life: new AbortController(),
    };
    await this.drain(await this.hop(session, { jsonrpc: "2.0", method: "notifications/initialized" }, signal));
    return session;
  }

  /** The stream a 2025 server uses for whatever it does not tie to a request, sampling among it. */
  private async listen(session: Session, inbox: Inbox): Promise<void> {
    // It can only ask for what this client declared, so there may be nothing to wait for.
    if (!session.headers["mcp-session-id"] || !session.asks) return;
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), GET_STREAM_MS);
    try {
      const signal = AbortSignal.any([session.life.signal, late.signal]);
      const hop = await this.hop(session, undefined, signal, "GET");
      // A server without this stream answers 405; reading it closes the span.
      if (hop.response.statusCode === 200) inbox.follow(hop);
      else await this.drain(hop);
    } catch {
      // Without it only the call's own stream is heard.
    } finally {
      clearTimeout(timer);
    }
  }

  close(session: Session): void {
    session.life.abort();
    if (!session.headers["mcp-session-id"]) return;
    void this.hop(session, undefined, AbortSignal.timeout(2_000), "DELETE")
      .then((hop) => this.drain(hop))
      .catch(() => {});
  }

  /** Yields the notifications and then the one response the client's request should get. */
  async *request(upstream: UpstreamConfig, message: any, signal: AbortSignal): AsyncGenerator<any> {
    const params = message.params ?? {};
    const meta = params._meta ?? {};

    if (params.requestState !== undefined) {
      yield* this.resume(upstream, message, signal);
      return;
    }

    const session = await this.open(upstream, meta, signal);
    const { life } = session;
    const cancel = () => life.abort();
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    let parked = false;
    try {
      const logs = meta[LOG_LEVEL] !== undefined;
      if (logs) {
        const level = { jsonrpc: "2.0", id: "log-level", method: "logging/setLevel", params: { level: meta[LOG_LEVEL] } };
        await this.drain(await this.hop(session, level, life.signal));
      }
      const inbox = new Inbox();
      await this.listen(session, inbox);
      // 2025 servers know nothing of the per-request envelope; progressToken and tracing stay.
      const kept = Object.fromEntries(Object.entries(meta).filter(([key]) => !key.startsWith("io.modelcontextprotocol/")));
      const { _meta: _, inputResponses: __, ...rest } = params;
      const hop = await this.hop(
        session,
        { ...message, params: { ...rest, ...(Object.keys(kept).length && { _meta: kept }) } },
        life.signal,
      );
      inbox.follow(hop, END);
      parked = yield* this.read({
        session,
        hop,
        inbox,
        requestId: message.id,
        binding: bindingOf(message),
        progressToken: meta.progressToken,
        logs,
        message,
      });
    } finally {
      signal.removeEventListener("abort", cancel);
      // The session's signal would take the DELETE down with it, so close() uses its own.
      if (!parked) this.close(session);
    }
  }

  private async *resume(upstream: UpstreamConfig, message: any, signal: AbortSignal): AsyncGenerator<any> {
    const { requestState, inputResponses, _meta: meta } = message.params;
    const call = this.parked.get(requestState);
    const answer = inputResponses?.[call?.key ?? ""];
    if (!call || call.session.upstream !== upstream || call.binding !== bindingOf(message) || !answer) {
      yield rpcError(message.id, -32602, "Invalid or expired requestState, or no matching inputResponses");
      return;
    }
    this.parked.delete(requestState);
    clearTimeout(call.timer);

    const cancel = () => call.session.life.abort();
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    let parked = false;
    try {
      call.hop.span = this.tracer.start({
        upstream,
        route: "aggregated",
        httpMethod: "POST",
        message,
        traceparent: meta?.traceparent,
      });
      call.hop.span.expectId = call.requestId;
      await this.drain(await this.hop(call.session, { jsonrpc: "2.0", id: call.questionId, result: answer }, signal));
      parked = yield* this.read({ ...call, message });
    } finally {
      signal.removeEventListener("abort", cancel);
      if (!parked) {
        call.hop.span.finish("cancelled");
        this.close(call.session);
      }
    }
  }

  /**
   * Reads up to the response, or up to a question for the client. Returns true when it
   * stopped at a question and left the session open.
   */
  private async *read(call: Omit<Parked, "key" | "questionId" | "timer"> & { message: any }): AsyncGenerator<any, boolean> {
    const { hop, inbox, session, message } = call;
    const progressToken = message.params?._meta?.progressToken;
    const answer = async (body: unknown) => this.drain(await this.hop(session, body, session.life.signal));

    for (;;) {
      const received = await inbox.next();
      if (received === END) break;

      if (received.method && received.id !== undefined) {
        const reply = { jsonrpc: "2.0", id: received.id };
        if (received.method === "ping") {
          await answer({ ...reply, result: {} });
        } else if (!BRIDGED.has(received.method)) {
          await answer({ ...reply, error: { code: -32601, message: "Method not supported by the gateway" } });
        } else {
          const state = this.park(call, received.id);
          const { _meta: _, ...ask } = received.params ?? {};
          hop.span.observe({ id: call.requestId, result: { resultType: "input_required" } });
          hop.span.finish();
          yield rpcResult(message.id, {
            resultType: "input_required",
            inputRequests: { [state.key]: { method: received.method, params: ask } },
            requestState: state.id,
          });
          return true;
        }
      } else if (received.method === "notifications/progress") {
        // A resumed call has a new token; the upstream still uses the first one.
        if (progressToken !== undefined) yield { ...received, params: { ...received.params, progressToken } };
      } else if (received.method === "notifications/message") {
        // 2026-07-28: no log notifications unless this request asked for them.
        if (call.logs) yield received;
      } else if (!received.method && (received.id === call.requestId || (received.id === null && received.error))) {
        const result = received.result && { resultType: "complete", ...received.result };
        // Let the call's stream finish so its span closes with its full size.
        while ((await inbox.next()) !== END);
        yield { ...received, id: message.id, ...(result && { result }) };
        return false;
      }
    }
    yield rpcError(message.id, -32603, `Upstream "${session.upstream.name}" closed the stream without answering`);
    return false;
  }

  private park(call: Omit<Parked, "key" | "questionId" | "timer">, questionId: unknown): { id: string; key: string } {
    const id = `legacy:${randomBytes(32).toString("base64url")}`;
    const key = `upstream-${String(questionId)}`;
    const timer = setTimeout(() => this.discard(id), PARKED_TTL_MS);
    timer.unref();
    this.parked.set(id, { ...call, questionId, key, timer });
    const [oldest] = this.parked.keys();
    if (this.parked.size > MAX_PARKED && oldest) this.discard(oldest);
    return { id, key };
  }

  private discard(id: string): void {
    const call = this.parked.get(id);
    if (!call) return;
    this.parked.delete(id);
    clearTimeout(call.timer);
    this.close(call.session);
  }

  shutdown(): void {
    for (const id of [...this.parked.keys()]) this.discard(id);
  }
}
