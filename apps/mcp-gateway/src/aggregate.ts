/**
 * /mcp: every upstream behind one 2026-07-28 server, under namespaced names.
 *
 * The gateway answers discovery, lists and listen itself by asking all upstreams,
 * and routes everything else to the one its name, URI or task id names. It forwards
 * the client's `_meta` envelope as it is, so an upstream decides what to offer from
 * what this client can do, not from what the gateway can.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { classifyInboundRequest, SERVER_INFO_META_KEY } from "@modelcontextprotocol/server";
import type { GatewayConfig, UpstreamConfig } from "./config.js";
import { cancellation, rpcError, rpcResult, sendJson, write } from "./http.js";
import { qualifyListItem, qualifyResult, qualifyUri, resolveName, resolveUri, type Target, type Upstreams } from "./namespace.js";
import { blockedMessage, filterTools, isBlockedCall } from "./policy.js";
import type { Redact } from "./redact.js";
import { encodeEvent } from "./sse.js";
import { listen } from "./subscriptions.js";
import type { Tracer } from "./trace.js";
import { forwardHeaders } from "./upstream.js";
import { MODERN, modernHeaders, type UpstreamPool } from "./upstreams.js";

const LISTS: Record<string, string> = {
  "tools/list": "tools",
  "prompts/list": "prompts",
  "resources/list": "resources",
  "resources/templates/list": "resourceTemplates",
};

/** The body field the Mcp-Name header mirrors. */
const NAMED: Record<string, string> = {
  "tools/call": "name",
  "prompts/get": "name",
  "resources/read": "uri",
  "tasks/get": "taskId",
  "tasks/update": "taskId",
  "tasks/cancel": "taskId",
};

const UNAVAILABLE = "dev.techstore.gateway/unavailable";

const INSTRUCTIONS =
  "This is a gateway over several MCP servers. Tools and prompts are named <server>__<name>. " +
  "Resource URIs are <server>+<uri>, or ui://<server>/<path> for app views.";

function decodeHeader(value: string): string {
  const wrapped = /^=\?base64\?(.*)\?=$/s.exec(value);
  return wrapped ? Buffer.from(wrapped[1]!, "base64").toString("utf8") : value;
}

/** Capabilities of several servers as one: a flag set by any of them is set. */
function union(a: any, b: any): any {
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return a || b;
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) out[key] = key in out ? union(out[key], value) : value;
  return out;
}

/** The gateway holds no standing 2025 session, so it cannot relay that era's change notifications. */
function withoutPushes(capabilities: any = {}): any {
  const out = structuredClone(capabilities);
  for (const value of Object.values<any>(out)) {
    delete value?.listChanged;
    delete value?.subscribe;
  }
  return out;
}

/** Lowest ttl wins, and one private or missing answer makes the merged one private. */
function cacheHints(results: any[], partial: boolean) {
  if (partial || results.length === 0) return { ttlMs: 0, cacheScope: "private" };
  return {
    ttlMs: Math.min(...results.map((result) => result.ttlMs ?? 0)),
    cacheScope: results.every((result) => result.cacheScope === "public") ? "public" : "private",
  };
}

const resultMeta = (unavailable: string[]) => ({
  [SERVER_INFO_META_KEY]: { name: "mcp-gateway", version: "0.0.0" },
  ...(unavailable.length && { [UNAVAILABLE]: unavailable }),
});

export class Aggregator {
  private readonly upstreams: Upstreams;

  constructor(
    config: GatewayConfig,
    private readonly pool: UpstreamPool,
    private readonly tracer: Tracer,
    private readonly timeoutMs: number,
    private readonly redact?: Redact,
  ) {
    this.upstreams = new Map(config.upstreams.map((upstream) => [upstream.name, upstream]));
  }

  private deadline(signal: AbortSignal): AbortSignal {
    return AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]);
  }

  async handle(req: IncomingMessage, res: ServerResponse, message: any): Promise<void> {
    const headers = forwardHeaders(req.headers);
    const route = classifyInboundRequest({
      httpMethod: "POST",
      protocolVersionHeader: headers["mcp-protocol-version"],
      mcpMethodHeader: headers["mcp-method"],
      mcpNameHeader: headers["mcp-name"],
      body: message,
    });
    if (route.kind === "reject") {
      return sendJson(res, route.httpStatus, rpcError(message?.id, route.code, route.message, route.data));
    }
    // Nothing to do with a notification: cancelling is closing the stream.
    if (message.id === undefined && typeof message.method === "string") {
      res.writeHead(202).end();
      return;
    }
    const version = route.kind === "modern" ? message.params._meta["io.modelcontextprotocol/protocolVersion"] : undefined;
    if (version !== MODERN) {
      const data = { supported: [MODERN], requested: version ?? message.params?.protocolVersion ?? "unknown" };
      const why = `/mcp speaks ${MODERN} only; 2025 clients can use /servers/<name>/mcp`;
      return sendJson(res, 400, rpcError(message.id, -32022, why, data));
    }

    const { method, id, params } = message;
    // The gateway rewrites Mcp-Name before an upstream sees it, so it has to check it here.
    const field = Object.hasOwn(NAMED, method) ? NAMED[method] : undefined;
    if (field && decodeHeader(headers["mcp-name"] ?? "") !== params[field]) {
      return sendJson(res, 400, rpcError(id, -32020, `Mcp-Name header does not match params.${field}`));
    }

    const signal = cancellation(res);
    if (method === "server/discover") return this.discover(res, message, signal);
    if (Object.hasOwn(LISTS, method)) return this.list(res, message, headers, signal);
    if (method === "subscriptions/listen") {
      const context = { upstreams: this.upstreams, pool: this.pool, tracer: this.tracer, timeoutMs: this.timeoutMs };
      return listen(context, res, message, headers, signal);
    }
    return this.forward(req, res, message, headers, signal);
  }

  private async discover(res: ServerResponse, message: any, signal: AbortSignal): Promise<void> {
    const all = [...this.upstreams.values()];
    const settled = await Promise.allSettled(
      all.map((upstream) => this.pool.discover(upstream, message.params._meta, this.deadline(signal))),
    );
    let capabilities: any = {};
    const instructions = [INSTRUCTIONS];
    const results: any[] = [];
    const unavailable: string[] = [];
    settled.forEach((outcome, i) => {
      const { name } = all[i]!;
      if (outcome.status === "rejected") return void unavailable.push(name);
      const result = outcome.value;
      results.push(result);
      capabilities = union(capabilities, "protocolVersion" in result ? withoutPushes(result.capabilities) : result.capabilities);
      if (result.instructions) instructions.push(`## ${name}\n${result.instructions}`);
    });
    sendJson(
      res,
      200,
      rpcResult(message.id, {
        resultType: "complete",
        supportedVersions: [MODERN],
        capabilities,
        instructions: instructions.join("\n\n"),
        ...cacheHints(results, unavailable.length > 0),
        _meta: resultMeta(unavailable),
      }),
    );
  }

  /**
   * One gateway page is one page from each upstream that still has one, asked in
   * parallel. The cursor holds their cursors, so nothing is drained or remembered.
   */
  private async list(
    res: ServerResponse,
    message: any,
    incoming: Record<string, string>,
    signal: AbortSignal,
  ): Promise<void> {
    const { method, id, params } = message;
    const key = LISTS[method]!;
    let targets: [UpstreamConfig, string | undefined][] = [...this.upstreams.values()].map((u) => [u, undefined]);
    const invalid = () => sendJson(res, 200, rpcError(id, -32602, "Invalid cursor"));

    if (params.cursor !== undefined) {
      // `Buffer.from` would take `{"length": n}` as an array and allocate it.
      if (typeof params.cursor !== "string") return invalid();
      try {
        const decoded = JSON.parse(Buffer.from(params.cursor, "base64url").toString("utf8"));
        const entries = Object.entries<unknown>(decoded.c);
        if (decoded.m !== method || entries.length === 0) return invalid();
        targets = entries.map(([name, cursor]) => {
          const upstream = this.upstreams.get(name);
          if (!upstream || typeof cursor !== "string") throw new Error("foreign cursor");
          return [upstream, cursor];
        });
      } catch {
        return invalid();
      }
    }

    const { cursor: _, ...rest } = params;
    const settled = await Promise.allSettled(
      targets.map(([upstream, cursor]) =>
        this.pool.ask(
          upstream,
          { ...message, params: { ...rest, ...(cursor !== undefined && { cursor }) } },
          modernHeaders(incoming, method),
          this.deadline(signal),
        ),
      ),
    );

    const items: unknown[] = [];
    const next: Record<string, string> = {};
    const results: any[] = [];
    const unavailable: string[] = [];
    let badCursor = false;
    settled.forEach((outcome, i) => {
      const [upstream, cursor] = targets[i]!;
      if (outcome.status === "rejected") return void unavailable.push(upstream.name);
      const reply = outcome.value;
      if (reply.error) {
        if (reply.error.code === -32602 && cursor !== undefined) badCursor = true;
        // -32601: a server without this capability, which is not a fault.
        else if (reply.error.code !== -32601) unavailable.push(upstream.name);
        return;
      }
      filterTools(upstream, reply);
      results.push(reply.result);
      for (const item of reply.result[key] ?? []) items.push(qualifyListItem[key]!(upstream, item));
      if (typeof reply.result.nextCursor === "string") next[upstream.name] = reply.result.nextCursor;
    });
    if (badCursor) return invalid();

    sendJson(
      res,
      200,
      rpcResult(id, {
        resultType: "complete",
        [key]: items,
        ...(Object.keys(next).length && {
          nextCursor: Buffer.from(JSON.stringify({ m: method, c: next })).toString("base64url"),
        }),
        ...cacheHints(results, unavailable.length > 0),
        _meta: resultMeta(unavailable),
      }),
    );
  }

  /** Which upstream a request belongs to, and its params in that upstream's names. */
  private target(method: string, params: any): { target?: Target; params: any; name?: string; missing: string } | undefined {
    const byField = (field: string, resolve: typeof resolveName, missing: string) => {
      const target = resolve(this.upstreams, params[field]);
      return { target, params: target && { ...params, [field]: target.local }, name: target?.local, missing };
    };
    switch (method) {
      case "tools/call":
        return byField("name", resolveName, `Unknown tool: ${params.name}`);
      case "prompts/get":
        return byField("name", resolveName, `Unknown prompt: ${params.name}`);
      case "resources/read":
        return byField("uri", resolveUri, `Resource not found: ${params.uri}`);
      case "tasks/get":
      case "tasks/update":
      case "tasks/cancel":
        return byField("taskId", resolveName, `Unknown task: ${params.taskId}`);
      case "completion/complete": {
        const prompt = params.ref?.type === "ref/prompt";
        const field = prompt ? "name" : "uri";
        const target = (prompt ? resolveName : resolveUri)(this.upstreams, params.ref?.[field]);
        return {
          target,
          params: target && { ...params, ref: { ...params.ref, [field]: target.local } },
          missing: "Unknown completion reference",
        };
      }
      default:
        return undefined;
    }
  }

  private async forward(
    req: IncomingMessage,
    res: ServerResponse,
    message: any,
    incoming: Record<string, string>,
    signal: AbortSignal,
  ): Promise<void> {
    const { method, id } = message;
    const routed = this.target(method, message.params);
    if (!routed) return sendJson(res, 404, rpcError(id, -32601, `Method not found: ${method}`));
    const { target } = routed;
    if (!target) return sendJson(res, 200, rpcError(id, -32602, routed.missing));

    const { upstream } = target;
    const request = { ...message, params: routed.params };
    if (isBlockedCall(upstream, request)) {
      const traceparent = message.params._meta?.traceparent ?? req.headers.traceparent;
      this.tracer.start({ upstream, route: "aggregated", httpMethod: "POST", message: request, traceparent }).finish("blocked");
      return sendJson(res, 200, rpcError(id, -32602, blockedMessage(message.params.name)));
    }

    const stream = () => {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
    };
    const fail = (why: string) => {
      // The reply may already be complete when the upstream breaks off.
      if (res.writableEnded) return;
      const error = rpcError(id, -32603, why);
      if (res.headersSent) res.end(encodeEvent(error));
      else sendJson(res, 200, error);
    };

    try {
      const replies = this.pool.send(upstream, request, modernHeaders(incoming, method, routed.name), signal);
      let answered = false;
      let failed: number | undefined;
      for await (const { message: reply, raw, status } of replies) {
        if (status >= 400) failed = status;
        if (!reply) {
          if (res.headersSent && raw?.startsWith(":")) await write(res, raw);
        } else if (reply.method) {
          if (!res.headersSent) stream();
          await write(res, encodeEvent(reply));
        } else if (reply.result || reply.error) {
          answered = true;
          const out = { ...reply, id };
          if (reply.result) out.result = qualifyResult(upstream, reply.result);
          if (typeof reply.error?.data?.uri === "string") {
            out.error = { ...reply.error, data: { ...reply.error.data, uri: qualifyUri(upstream, reply.error.data.uri) } };
          }
          let safe: unknown = out;
          try {
            if (this.redact) safe = this.redact(out, method);
          } catch {
            fail("The gateway withheld a result it could not redact");
            continue;
          }
          if (res.headersSent) await write(res, encodeEvent(safe));
          else sendJson(res, status, safe);
        }
      }
      const what = failed ? `answered HTTP ${failed}` : "gave no answer";
      if (!answered) fail(`Upstream "${upstream.name}" ${what}`);
      else if (!res.writableEnded) res.end();
    } catch {
      if (!signal.aborted) fail(`Upstream "${upstream.name}" is unavailable`);
    }
  }
}
