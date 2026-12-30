/**
 * OTLP/HTTP export of the hops /traces keeps. Loaded only when `otlpTracesUrl` is set.
 * The SDK is used directly, with no global provider and no instrumentation: the spans
 * are the recorded ones, with their ids and times, not new measurements.
 */
import { ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, TraceFlags, type HrTime } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { defaultResource, resourceFromAttributes } from "@opentelemetry/resources";
import { AlwaysOnSampler, BatchSpanProcessor, TracerProvider, type SpanExporter } from "@opentelemetry/sdk-trace";
import type { SpanRecord } from "./trace.js";

export interface HopExporter {
  record(span: SpanRecord): void;
  /** Sends what is queued, then stops. Never rejects. */
  shutdown(): Promise<void>;
}

/** Per request, retries included, so a dead collector cannot hold up shutdown for long. */
const TIMEOUT_MS = 3_000;

const hrTime = (unixNanos: string): HrTime => {
  const nanos = BigInt(unixNanos);
  return [Number(nanos / 1_000_000_000n), Number(nanos % 1_000_000_000n)];
};

/** The SDK drops a failed batch silently; say so once for each outage. */
function reporting(exporter: SpanExporter, url: string): SpanExporter {
  let failing = false;
  return {
    export(spans, done) {
      exporter.export(spans, (result) => {
        // ExportResultCode.SUCCESS is 0.
        if (result.code !== 0 && !failing) {
          console.warn(`[mcp-gateway] OTLP export to ${url} failed: ${result.error?.message ?? "unknown error"}`);
        }
        failing = result.code !== 0;
        done(result);
      });
    },
    shutdown: () => exporter.shutdown(),
  };
}

export function createHopExporter(url: string): HopExporter {
  // The SDK makes its own ids unless told: these hand it the recorded ones.
  let current: SpanRecord;
  const processor = new BatchSpanProcessor({
    exporter: reporting(new OTLPTraceExporter({ url, timeoutMillis: TIMEOUT_MS }), url),
  });
  const provider = new TracerProvider({
    resource: defaultResource().merge(resourceFromAttributes({ "service.name": "mcp-gateway" })),
    // Every hop /traces shows, whether or not the caller sampled its own trace.
    sampler: new AlwaysOnSampler(),
    idGenerator: { generateTraceId: () => current.traceId, generateSpanId: () => current.spanId },
    spanProcessors: [processor],
  });
  const tracer = provider.getTracer("mcp-gateway");

  return {
    record(span) {
      current = span;
      const parent = span.parentSpanId
        ? trace.setSpanContext(ROOT_CONTEXT, {
            traceId: span.traceId,
            spanId: span.parentSpanId,
            traceFlags: TraceFlags.SAMPLED,
            isRemote: true,
          })
        : ROOT_CONTEXT;
      const exported = tracer.startSpan(
        span.name,
        { kind: SpanKind.CLIENT, startTime: hrTime(span.startTimeUnixNano), attributes: span.attributes },
        parent,
      );
      if (span.status.code === "ERROR") exported.setStatus({ code: SpanStatusCode.ERROR });
      exported.end(hrTime(span.endTimeUnixNano));
    },
    // The failure has been reported already.
    shutdown: () => provider.shutdown().catch(() => {}),
  };
}
