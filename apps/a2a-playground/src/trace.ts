/**
 * One span per hop, held in memory, in the same record shape as mcp-gateway's /traces so
 * the two can be merged. Names, ids and sizes only: never a message, argument or result.
 */
import { randomBytes } from "node:crypto";

export type Outcome =
  | "ok"
  | "input_required"
  | "rejected"
  | "cancelled"
  | "failed"
  | "tool_error"
  | "rpc_error"
  | "bad_card"
  | "unavailable"
  | "timeout"
  | "incomplete";

const ERRORS = new Set<string>(["failed", "tool_error", "rpc_error", "http_error", "bad_card", "unavailable", "timeout", "incomplete", "blocked"]);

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

const TRACEPARENT = /^00-(?!0{32})([0-9a-f]{32})-(?!0{16})([0-9a-f]{16})-[0-9a-f]{2}$/;
const nanos = (ms: number): string => String(BigInt(Math.round(ms * 1000)) * 1000n);
const now = (): number => performance.timeOrigin + performance.now();
export const newTraceId = (): string => randomBytes(16).toString("hex");

export interface HopStart {
  caller: string;
  callee: string;
  method: string;
  url: string;
  /** The W3C traceparent of the hop that led to this one. */
  parent?: string;
  /** Used when there is no parent: the first hop of a conversation. */
  traceId?: string;
  attributes?: Record<string, string | number>;
}

export class Hop {
  requestBytes = 0;
  responseBytes = 0;
  readonly traceId: string;
  private readonly spanId = randomBytes(8).toString("hex");
  private readonly parentSpanId?: string;
  private readonly start = now();
  private readonly extra: Record<string, string | number>;
  private done = false;

  constructor(
    private readonly tracer: Tracer,
    private readonly info: HopStart,
  ) {
    const parent = TRACEPARENT.exec(info.parent ?? "");
    this.traceId = parent?.[1] ?? info.traceId ?? newTraceId();
    this.parentSpanId = parent?.[2];
    this.extra = { ...info.attributes };
  }

  get traceparent(): string {
    return `00-${this.traceId}-${this.spanId}-01`;
  }

  set(attributes: Record<string, string | number>): void {
    Object.assign(this.extra, attributes);
  }

  set callee(name: string) {
    this.info.callee = name;
  }

  /** Idempotent: the first outcome stands. */
  finish(outcome: Outcome): void {
    if (this.done) return;
    this.done = true;
    const end = now();
    const { caller, callee, method } = this.info;
    const url = new URL(this.info.url);
    const tool = this.extra["gen_ai.tool.name"];
    this.tracer.record({
      traceId: this.traceId,
      spanId: this.spanId,
      ...(this.parentSpanId && { parentSpanId: this.parentSpanId }),
      name: tool === undefined ? `${method} ${callee}` : `${method} ${tool}`,
      kind: "CLIENT",
      startTimeUnixNano: nanos(this.start),
      endTimeUnixNano: nanos(end),
      durationMs: Number((end - this.start).toFixed(3)),
      status: { code: ERRORS.has(outcome) ? "ERROR" : "UNSET" },
      attributes: {
        ...this.extra,
        "hop.caller": caller,
        "hop.callee": callee,
        "hop.method": method,
        "hop.outcome": outcome,
        "hop.request.size": this.requestBytes,
        "hop.response.size": this.responseBytes,
        "server.address": url.hostname,
        "server.port": Number(url.port || (url.protocol === "https:" ? 443 : 80)),
        ...(ERRORS.has(outcome) && { "error.type": outcome }),
      },
    });
  }
}

export class Tracer {
  private readonly spans: SpanRecord[] = [];

  constructor(private readonly maxSpans = 1000) {}

  start(info: HopStart): Hop {
    return new Hop(this, info);
  }

  record(span: SpanRecord): void {
    this.spans.push(span);
    if (this.spans.length > this.maxSpans) this.spans.shift();
  }

  /** Newest last. */
  traces({ limit, traceId }: { limit?: number; traceId?: string } = {}): SpanRecord[] {
    const found = this.spans.filter((span) => !traceId || span.traceId === traceId);
    return limit && limit > 0 ? found.slice(-limit) : found;
  }
}

/** A span of ours or of the gateway's, read as one hop. */
export function hopOf({ attributes: a }: SpanRecord) {
  const gateway = a["gateway.upstream"] !== undefined;
  const text = (key: string) => (a[key] === undefined ? undefined : String(a[key]));
  return {
    caller: gateway ? "mcp-gateway" : String(a["hop.caller"]),
    callee: String(a[gateway ? "gateway.upstream" : "hop.callee"]),
    method: String(a[gateway ? "mcp.method.name" : "hop.method"]),
    tool: text("gen_ai.tool.name"),
    outcome: String(a[gateway ? "gateway.outcome" : "hop.outcome"]),
    requestBytes: Number(a[gateway ? "gateway.request.size" : "hop.request.size"] ?? 0),
    responseBytes: Number(a[gateway ? "gateway.response.size" : "hop.response.size"] ?? 0),
  };
}

/** Counts, outcomes, latency and sizes per caller, callee, method and tool, over the spans kept. */
export function summarise(spans: SpanRecord[]) {
  const groups = new Map<string, SpanRecord[]>();
  for (const span of spans) {
    const { caller, callee, method, tool } = hopOf(span);
    const key = JSON.stringify([caller, callee, method, tool]);
    groups.set(key, [...(groups.get(key) ?? []), span]);
  }
  return {
    series: [...groups.values()].map((group) => {
      const { caller, callee, method, tool } = hopOf(group[0]!);
      const sorted = group.map((s) => s.durationMs).sort((a, b) => a - b);
      const rank = (p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
      const outcomes: Record<string, number> = {};
      let requestBytes = 0;
      let responseBytes = 0;
      for (const span of group) {
        const hop = hopOf(span);
        outcomes[hop.outcome] = (outcomes[hop.outcome] ?? 0) + 1;
        requestBytes += hop.requestBytes;
        responseBytes += hop.responseBytes;
      }
      return {
        caller,
        upstream: callee,
        method,
        tool,
        count: group.length,
        outcomes,
        durationMs: {
          avg: Number((sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length).toFixed(3)),
          min: sorted[0]!,
          max: sorted.at(-1)!,
          p50: rank(0.5),
          p95: rank(0.95),
        },
        requestBytes,
        responseBytes,
      };
    }),
  };
}
