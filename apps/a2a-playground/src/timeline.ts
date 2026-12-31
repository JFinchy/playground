/** Merging spans from every source that has them, and reading one conversation in order. */
import { hopOf, type SpanRecord } from "./trace.js";

export interface Collected {
  spans: SpanRecord[];
  unavailable: string[];
}

/** `sources` are base URLs that answer GET /traces: each agent, and mcp-gateway as it is. */
export async function collectSpans(sources: string[], traceId?: string): Promise<Collected> {
  const unavailable: string[] = [];
  const found = await Promise.all(
    sources.map(async (source) => {
      try {
        const query = traceId ? `?traceId=${encodeURIComponent(traceId)}` : "";
        const response = await fetch(`${source}/traces${query}`, { signal: AbortSignal.timeout(2_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return ((await response.json()) as { spans: SpanRecord[] }).spans;
      } catch {
        unavailable.push(source);
        return [];
      }
    }),
  );
  const spans = found.flat().sort((a, b) => Number(BigInt(a.startTimeUnixNano) - BigInt(b.startTimeUnixNano)));
  return { spans, unavailable };
}

export interface Row {
  span: SpanRecord;
  depth: number;
  offsetMs: number;
}

/** Each hop under the one that caused it, siblings in the order they started. */
export function rows(spans: SpanRecord[]): Row[] {
  const ids = new Set(spans.map((span) => span.spanId));
  const children = new Map<string, SpanRecord[]>();
  for (const span of spans) {
    const parent = span.parentSpanId && ids.has(span.parentSpanId) ? span.parentSpanId : "";
    children.set(parent, [...(children.get(parent) ?? []), span]);
  }
  const start = Math.min(...spans.map((span) => Number(BigInt(span.startTimeUnixNano) / 1_000_000n)));
  const walk = (parent: string, depth: number): Row[] =>
    (children.get(parent) ?? []).flatMap((span) => [
      { span, depth, offsetMs: Number(BigInt(span.startTimeUnixNano) / 1_000_000n) - start },
      ...walk(span.spanId, depth + 1),
    ]);
  return walk("", 0);
}

export const bytes = (n: number): string => (n < 1024 ? `${n}B` : `${(n / 1024).toFixed(1)}kB`);

export function renderTimeline(spans: SpanRecord[]): string {
  return rows(spans)
    .map(({ span, depth, offsetMs }) => {
      const hop = hopOf(span);
      const who = `${"  ".repeat(depth)}${hop.caller} → ${hop.callee}`;
      const what = hop.tool ? `${hop.method} ${hop.tool}` : hop.method;
      return [
        `+${offsetMs}ms`.padEnd(9),
        who.padEnd(40),
        what.padEnd(32),
        hop.outcome.padEnd(15),
        `${span.durationMs.toFixed(1)}ms`.padStart(9),
        `  sent ${bytes(hop.requestBytes)}, got ${bytes(hop.responseBytes)}`,
      ].join(" ");
    })
    .join("\n");
}
