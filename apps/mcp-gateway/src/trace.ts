/**
 * One span per HTTP exchange with an upstream, held in memory. The record mirrors an
 * OpenTelemetry span (hex ids, unix nanos, status, flat attributes), so the exporter in
 * otel.ts is a mapping and not a redesign. Names and sizes only: no arguments, results, URIs or
 * error messages, any of which can carry what the user typed.
 */
import { randomBytes } from "node:crypto";

export type Route = "passthrough" | "aggregated";

export type Outcome =
  | "ok"
  | "input_required"
  | "task"
  | "tool_error"
  | "rpc_error"
  | "http_error"
  | "unavailable"
  | "timeout"
  | "cancelled"
  | "blocked";

const ERRORS = new Set<Outcome>(["tool_error", "rpc_error", "http_error", "unavailable", "timeout", "blocked"]);

export interface SpanRecord {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: "CLIENT";
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  durationMs: number;
  status: { code: "UNSET" | "ERROR" };
  attributes: Record<string, string | number>;
}

interface Series {
  upstream: string;
  method: string;
  tool?: string;
  count: number;
  outcomes: Partial<Record<Outcome, number>>;
  totalMs: number;
  minMs: number;
  maxMs: number;
  recentMs: number[];
  requestBytes: number;
  responseBytes: number;
}

const MAX_SERIES = 500;
const SAMPLES = 500;
const TRACEPARENT = /^00-(?!0{32})([0-9a-f]{32})-(?!0{16})([0-9a-f]{16})-[0-9a-f]{2}$/;

/** Names come from clients, so they are cut before they are kept. */
const clip = (value: unknown): string | undefined => (typeof value === "string" ? value.slice(0, 128) : undefined);

const nanos = (ms: number): string => String(BigInt(Math.round(ms * 1000)) * 1000n);
const now = (): number => performance.timeOrigin + performance.now();

export interface SpanStart {
  upstream: { name: string; url: string };
  route: Route;
  httpMethod: string;
  message?: any;
  traceparent?: string;
}

export class Span {
  requestBytes = 0;
  responseBytes = 0;
  httpStatus?: number;
  /** The id whose response decides the outcome. */
  expectId: unknown;
  private observed?: Outcome;
  private errorCode?: number;
  private done = false;
  private readonly start = now();
  private readonly method: string;
  private readonly tool?: string;

  constructor(
    private readonly tracer: Tracer,
    private readonly info: SpanStart,
  ) {
    const { message, httpMethod } = info;
    this.expectId = message?.id;
    const isReply = message !== undefined && ("result" in message || "error" in message);
    this.method =
      clip(message?.method) ?? (isReply ? "(response)" : httpMethod === "GET" ? "(stream)" : "(session end)");
    if (this.method === "tools/call") this.tool = clip(message.params?.name);
  }

  observe(message: any): void {
    if (this.expectId === undefined || message?.id !== this.expectId) return;
    if (message.error) {
      this.observed = "rpc_error";
      this.errorCode = message.error.code;
    } else if (message.result) {
      const { isError, resultType } = message.result;
      this.observed = isError ? "tool_error" : resultType === "input_required" || resultType === "task" ? resultType : "ok";
    }
  }

  /** Idempotent. What the upstream answered wins over how the connection ended. */
  finish(fallback?: Outcome): void {
    if (this.done) return;
    this.done = true;
    const status = this.httpStatus;
    const outcome = this.observed ?? fallback ?? (status === undefined || status < 400 ? "ok" : "http_error");
    const end = now();
    // Straight from the client's `_meta`: anything but a string would make `exec` throw.
    const parent = TRACEPARENT.exec(clip(this.info.traceparent) ?? "");
    const url = new URL(this.info.upstream.url);
    const version = this.info.message?.params?._meta?.["io.modelcontextprotocol/protocolVersion"];

    const attributes: Record<string, string | number> = {
      "gateway.upstream": this.info.upstream.name,
      "gateway.route": this.info.route,
      "gateway.outcome": outcome,
      "gateway.request.size": this.requestBytes,
      "gateway.response.size": this.responseBytes,
      "mcp.method.name": this.method,
      "http.request.method": this.info.httpMethod,
      "server.address": url.hostname,
      "server.port": Number(url.port || (url.protocol === "https:" ? 443 : 80)),
    };
    if (this.tool !== undefined) attributes["gen_ai.tool.name"] = this.tool;
    if (clip(version)) attributes["mcp.protocol.version"] = clip(version)!;
    if (status !== undefined) attributes["http.response.status_code"] = status;
    if (this.errorCode !== undefined) attributes["rpc.response.status_code"] = String(this.errorCode);
    if (ERRORS.has(outcome)) attributes["error.type"] = this.errorCode === undefined ? outcome : String(this.errorCode);

    this.tracer.record(
      {
        traceId: parent?.[1] ?? randomBytes(16).toString("hex"),
        spanId: randomBytes(8).toString("hex"),
        ...(parent && { parentSpanId: parent[2] }),
        name: this.tool === undefined ? this.method : `${this.method} ${this.tool}`,
        kind: "CLIENT",
        startTimeUnixNano: nanos(this.start),
        endTimeUnixNano: nanos(end),
        durationMs: Number((end - this.start).toFixed(3)),
        status: { code: ERRORS.has(outcome) ? "ERROR" : "UNSET" },
        attributes,
      },
      { upstream: this.info.upstream.name, method: this.method, tool: this.tool, outcome },
    );
  }
}

export class Tracer {
  private readonly spans: SpanRecord[] = [];
  private readonly series = new Map<string, Series>();
  private readonly since = new Date().toISOString();

  constructor(
    private readonly maxSpans = 1000,
    private readonly onSpan?: (span: SpanRecord) => void,
  ) {}

  start(info: SpanStart): Span {
    return new Span(this, info);
  }

  record(span: SpanRecord, of: { upstream: string; method: string; tool?: string; outcome: Outcome }): void {
    this.spans.push(span);
    if (this.spans.length > this.maxSpans) this.spans.shift();
    this.onSpan?.(span);

    let { method, tool } = of;
    let key = JSON.stringify([of.upstream, method, tool]);
    if (!this.series.has(key) && this.series.size >= MAX_SERIES) {
      // Invented tool names must not grow memory without bound.
      [method, tool] = ["(other)", undefined];
      key = JSON.stringify([of.upstream, method]);
    }
    let series = this.series.get(key);
    if (!series) {
      series = {
        upstream: of.upstream,
        method,
        tool,
        count: 0,
        outcomes: {},
        totalMs: 0,
        minMs: Infinity,
        maxMs: 0,
        recentMs: [],
        requestBytes: 0,
        responseBytes: 0,
      };
      this.series.set(key, series);
    }
    series.count += 1;
    series.outcomes[of.outcome] = (series.outcomes[of.outcome] ?? 0) + 1;
    series.totalMs += span.durationMs;
    series.minMs = Math.min(series.minMs, span.durationMs);
    series.maxMs = Math.max(series.maxMs, span.durationMs);
    series.recentMs.push(span.durationMs);
    if (series.recentMs.length > SAMPLES) series.recentMs.shift();
    series.requestBytes += span.attributes["gateway.request.size"] as number;
    series.responseBytes += span.attributes["gateway.response.size"] as number;
  }

  /** Newest last. */
  traces({ limit, upstream, traceId }: { limit?: number; upstream?: string; traceId?: string } = {}): SpanRecord[] {
    const found = this.spans.filter(
      (span) =>
        (!upstream || span.attributes["gateway.upstream"] === upstream) && (!traceId || span.traceId === traceId),
    );
    return limit && limit > 0 ? found.slice(-limit) : found;
  }

  metrics() {
    return {
      since: this.since,
      series: [...this.series.values()].map(({ totalMs, minMs, maxMs, recentMs, ...series }) => {
        const sorted = [...recentMs].sort((a, b) => a - b);
        const rank = (p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
        return {
          ...series,
          durationMs: {
            avg: Number((totalMs / series.count).toFixed(3)),
            min: minMs,
            max: maxMs,
            p50: rank(0.5),
            p95: rank(0.95),
          },
        };
      }),
    };
  }
}
