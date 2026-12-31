/** One traced exchange with an upstream, read as a sequence of JSON-RPC messages. */
import type { IncomingMessage } from "node:http";
import type { UpstreamConfig } from "./config.js";
import { messageOf, sseBlocks } from "./sse.js";
import type { Outcome, Route, Span, Tracer } from "./trace.js";
import { exchange, isEventStream, readAll } from "./upstream.js";

export interface Frame {
  /** The event block, or the whole body, exactly as received. */
  raw: string;
  /** Undefined for keep-alives, empty bodies and anything that is not JSON. */
  message: any;
}

export interface Hop {
  response: IncomingMessage;
  /** Replaceable: a resumed 2025 call is read on behalf of a new downstream request. */
  span: Span;
  frames: AsyncGenerator<Frame>;
}

export interface HopRequest {
  tracer: Tracer;
  route: Route;
  upstream: UpstreamConfig;
  httpMethod?: string;
  headers: Record<string, string>;
  message?: unknown;
  signal?: AbortSignal;
  traceparent?: string;
}

const abortOutcome = (signal: AbortSignal | undefined): Outcome | undefined => {
  if (!signal?.aborted) return undefined;
  return (signal.reason as Error | undefined)?.name === "TimeoutError" ? "timeout" : "cancelled";
};

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function openHop(request: HopRequest): Promise<Hop> {
  const { tracer, route, upstream, headers, message, signal, httpMethod = "POST" } = request;
  const traceparent = (message as any)?.params?._meta?.traceparent ?? request.traceparent;
  const span = tracer.start({ upstream, route, httpMethod, message, traceparent });
  const body = message === undefined ? undefined : JSON.stringify(message);
  span.requestBytes = body === undefined ? 0 : Buffer.byteLength(body);

  let response: IncomingMessage;
  try {
    response = await exchange(upstream.url, {
      method: httpMethod,
      headers: { ...headers, "accept-encoding": "identity" },
      body,
      signal,
    });
  } catch (error) {
    span.finish(abortOutcome(signal) ?? "unavailable");
    throw error;
  }
  span.httpStatus = response.statusCode;

  async function* frames(): AsyncGenerator<Frame> {
    let broken: Outcome | undefined;
    try {
      if (isEventStream(response)) {
        for await (const raw of sseBlocks(response, (n) => (hop.span.responseBytes += n))) {
          const received = messageOf(raw);
          hop.span.observe(received);
          yield { raw, message: received };
        }
      } else {
        const bytes = await readAll(response);
        hop.span.responseBytes += bytes.length;
        const raw = bytes.toString("utf8");
        const received = parse(raw);
        hop.span.observe(received);
        yield { raw, message: received };
      }
    } catch (error) {
      broken = "unavailable";
      throw error;
    } finally {
      hop.span.finish(abortOutcome(signal) ?? broken);
    }
  }

  const hop: Hop = { response, span, frames: frames() };
  return hop;
}
