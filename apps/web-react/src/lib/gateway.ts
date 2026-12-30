/**
 * What the dashboard reads from mcp-gateway's /traces and /metrics, and what it works out
 * from them. No React here: e2e/gateway.test.ts holds this to the gateway's own Tracer.
 */

/** How many of the newest hops are fetched, for the overall percentiles and the lists. */
const TRACE_LIMIT = 500;
const TIMEOUT_MS = 5_000;

interface GatewaySpan {
  spanId: string;
  name: string;
  startTimeUnixNano: string;
  durationMs: number;
  status: { code: string };
  attributes: Record<string, string | number>;
}

interface GatewaySeries {
  upstream: string;
  method: string;
  tool?: string;
  count: number;
  outcomes: Record<string, number>;
  durationMs: { p50: number; p95: number; max: number };
  requestBytes: number;
  responseBytes: number;
}

export interface GatewaySnapshot {
  since: string;
  series: GatewaySeries[];
  spans: GatewaySpan[];
}

export class GatewayError extends Error {
  constructor(
    /** `down`: nothing is listening. `unreadable`: something answered, but not with traces. */
    readonly kind: "down" | "unreadable",
    message: string,
  ) {
    super(message);
  }
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** The parts of the two replies and of an error that are looked at before they are trusted. */
interface Reply {
  spans?: GatewaySpan[];
  series?: GatewaySeries[];
  since?: string;
  error?: { message?: unknown };
}

async function read(fetcher: Fetcher, path: string): Promise<Reply | undefined> {
  let response: Response;
  let text: string;
  try {
    response = await fetcher(`/gateway-api/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await response.text();
  } catch (error) {
    if ((error as Error).name === "TimeoutError") {
      throw new GatewayError("unreadable", `No answer within ${TIMEOUT_MS / 1000} seconds.`);
    }
    throw new GatewayError("down", "The request did not get through.");
  }
  let body: Reply | undefined;
  try {
    body = JSON.parse(text) as Reply;
  } catch {
    // A proxy with nothing behind it answers 5xx without JSON; the gateway's own errors are JSON.
    if (response.status >= 500) throw new GatewayError("down", "Nothing answered behind the proxy.");
    body = undefined;
  }
  if (!response.ok) {
    const why = body?.error?.message;
    throw new GatewayError("unreadable", `HTTP ${response.status}${typeof why === "string" ? `: ${why}` : ""}.`);
  }
  return body;
}

export async function getGatewaySnapshot(
  fetcher: Fetcher = (url, init) => fetch(url, init),
): Promise<GatewaySnapshot> {
  const [traces, metrics] = await Promise.all([
    read(fetcher, `traces?limit=${TRACE_LIMIT}`),
    read(fetcher, "metrics"),
  ]);
  if (!Array.isArray(traces?.spans) || !Array.isArray(metrics?.series)) {
    throw new GatewayError("unreadable", "The answer is not the gateway's traces and metrics.");
  }
  return { since: metrics.since ?? "", series: metrics.series, spans: traces.spans };
}

/** The outcomes the gateway gives an ERROR status (apps/mcp-gateway/src/trace.ts). */
const FAILED = new Set(["tool_error", "rpc_error", "http_error", "unavailable", "timeout", "blocked"]);

/** Nearest rank, as the gateway takes them. Undefined with nothing to rank. */
export function percentile(values: number[], p: number): number | undefined {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

/** One upstream, method and tool. */
export interface CallRow {
  upstream: string;
  call: string;
  count: number;
  failed: number;
  p50: number;
  p95: number;
  max: number;
  averageRequestBytes: number;
  averageResponseBytes: number;
}

export interface HopRow {
  id: string;
  at: number;
  upstream: string;
  route: string;
  call: string;
  outcome: string;
  errorCode?: string;
  failed: boolean;
  durationMs: number;
  requestBytes: number;
  responseBytes: number;
}

const hopRow = ({ spanId, name, startTimeUnixNano, durationMs, status, attributes }: GatewaySpan): HopRow => ({
  id: spanId,
  at: Number(BigInt(startTimeUnixNano) / 1_000_000n),
  upstream: String(attributes["gateway.upstream"]),
  route: String(attributes["gateway.route"]),
  call: name,
  outcome: String(attributes["gateway.outcome"]),
  errorCode: attributes["rpc.response.status_code"]?.toString(),
  failed: status.code === "ERROR",
  durationMs,
  requestBytes: Number(attributes["gateway.request.size"]),
  responseBytes: Number(attributes["gateway.response.size"]),
});

/** Totals come from /metrics (every hop since the start); the lists from the newest spans. */
export function summarise({ since, series, spans }: GatewaySnapshot) {
  const calls: CallRow[] = series
    .map((s) => ({
      upstream: s.upstream,
      call: s.tool === undefined ? s.method : `${s.method} ${s.tool}`,
      count: s.count,
      failed: Object.entries(s.outcomes).reduce((sum, [outcome, n]) => sum + (FAILED.has(outcome) ? n : 0), 0),
      p50: s.durationMs.p50,
      p95: s.durationMs.p95,
      max: s.durationMs.max,
      averageRequestBytes: Math.round(s.requestBytes / s.count),
      averageResponseBytes: Math.round(s.responseBytes / s.count),
    }))
    .sort((a, b) => b.p95 - a.p95);
  const recent = spans.map(hopRow).reverse();
  const durations = recent.map((hop) => hop.durationMs);
  const total = (of: (s: GatewaySeries) => number) => series.reduce((sum, s) => sum + of(s), 0);

  return {
    since,
    hops: total((s) => s.count),
    failed: calls.reduce((sum, row) => sum + row.failed, 0),
    requestBytes: total((s) => s.requestBytes),
    responseBytes: total((s) => s.responseBytes),
    sampled: recent.length,
    p50: percentile(durations, 0.5),
    p95: percentile(durations, 0.95),
    calls,
    recent,
    failures: recent.filter((hop) => hop.failed),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function formatMs(ms: number | undefined): string {
  if (ms === undefined) return "–";
  if (ms >= 1000) return `${Math.round(ms).toLocaleString("en-US")} ms`;
  return `${ms.toFixed(ms < 1 ? 2 : 1)} ms`;
}
