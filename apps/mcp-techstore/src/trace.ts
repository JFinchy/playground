export type Direction = "in" | "out";

export interface TraceFrame {
  seq: number;
  ts: string;
  direction: Direction;
  kind: "request" | "response" | "notification" | "error" | "unknown";
  method?: string;
  id?: string | number | null;
  payload: unknown;
}

const MAX_FRAMES = 500;

const frames: TraceFrame[] = [];

// seq is monotonic for the lifetime of the process and is never renumbered when
// the ring buffer evicts. A gap between the first visible seq and 1 is exactly
// how a reader knows frames were dropped.
let nextSeq = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function deriveKind(frame: Record<string, unknown>): TraceFrame["kind"] {
  if ("method" in frame) {
    return "id" in frame && frame.id !== undefined ? "request" : "notification";
  }
  if ("result" in frame) {
    return "response";
  }
  if ("error" in frame) {
    return "error";
  }
  return "unknown";
}

function readId(value: unknown): string | number | null | undefined {
  if (typeof value === "string" || typeof value === "number" || value === null) {
    return value;
  }
  return undefined;
}

function snapshot(payload: unknown): unknown {
  // Detach from the transport's buffers so a later mutation cannot rewrite
  // history, but fall back to the live reference rather than dropping a frame
  // when the payload is not structured-cloneable (functions, class instances).
  try {
    return structuredClone(payload);
  } catch {
    return payload;
  }
}

function push(frame: TraceFrame): void {
  frames.push(frame);
  while (frames.length > MAX_FRAMES) {
    frames.shift();
  }
}

export function record(direction: Direction, payload: unknown): void {
  // This sits in the transport hot path: tracing must never break the server.
  try {
    const stored = snapshot(payload);
    const frame: TraceFrame = {
      seq: nextSeq++,
      ts: new Date().toISOString(),
      direction,
      kind: "unknown",
      payload: stored,
    };

    if (isRecord(stored)) {
      frame.kind = deriveKind(stored);

      if (typeof stored.method === "string") {
        frame.method = stored.method;
      }

      const id = readId(stored.id);
      if (id !== undefined) {
        frame.id = id;
      }
    }

    push(frame);
  } catch {
    try {
      push({
        seq: nextSeq++,
        ts: new Date().toISOString(),
        direction,
        kind: "unknown",
        payload,
      });
    } catch {
      // Nothing further to do; losing a trace frame must not surface an error.
    }
  }
}

/** A request or response body is one JSON-RPC message, or a batch of them. */
export function recordAll(direction: Direction, body: unknown): void {
  for (const message of Array.isArray(body) ? body : [body]) record(direction, message);
}

function recordText(text: string): void {
  if (!text.trim()) return;
  try {
    recordAll("out", JSON.parse(text));
  } catch {
    record("out", text);
  }
}

/**
 * Records what a response carries while it streams to the client. The SDK has no
 * send hook, so this reads the HTTP body: plain JSON once it ends, or each
 * `data:` line of an event stream as it arrives (those can stay open for good).
 */
export function tapResponse(response: Response): Response {
  if (!response.body) return response;
  const events = response.headers.get("content-type")?.includes("text/event-stream") ?? false;
  const decoder = new TextDecoder();
  let pending = "";

  const tap = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      pending += decoder.decode(chunk, { stream: true });
      if (!events) return;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data:")) recordText(line.slice(5));
      }
    },
    flush() {
      if (!events) recordText(pending + decoder.decode());
    },
  });

  return new Response(response.body.pipeThrough(tap), response);
}

export function getFrames(limit?: number): TraceFrame[] {
  if (limit === undefined || !Number.isFinite(limit) || limit >= frames.length) {
    return frames.slice();
  }
  if (limit <= 0) {
    return [];
  }
  return frames.slice(frames.length - Math.trunc(limit));
}

export function clearFrames(): void {
  // Only the buffer is cleared; seq keeps counting so a reader watching a live
  // stream can still tell that earlier frames existed.
  frames.length = 0;
}

export function frameCount(): number {
  return frames.length;
}
