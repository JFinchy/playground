/** Writing replies downstream. */
import type { ServerResponse } from "node:http";

export function sendJson(res: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value));
}

export const rpcError = (id: unknown, code: number, message: string, data?: unknown) => ({
  jsonrpc: "2.0" as const,
  id: id ?? null,
  error: { code, message, ...(data !== undefined && { data }) },
});

export const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: "2.0" as const, id, result });

/** Resolves when the chunk is accepted, so a slow client slows the upstream instead of filling memory. */
export async function write(res: ServerResponse, chunk: string): Promise<void> {
  if (res.writableEnded || res.destroyed || res.write(chunk)) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      res.off("drain", done).off("close", done);
      resolve();
    };
    res.on("drain", done).on("close", done);
  });
}

/** Aborts when the client goes away before the reply is finished: that is how MCP cancels. */
export function cancellation(res: ServerResponse): AbortSignal {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) controller.abort();
  });
  return controller.signal;
}
