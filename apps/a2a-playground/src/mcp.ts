/**
 * How an agent acts on the store: MCP tool calls, normally through mcp-gateway. The hop's
 * traceparent travels in `_meta`, which the gateway continues, so both sides link up.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Hop, Tracer } from "./trace.js";

/** The tool ran and said no. */
export class ToolError extends Error {
  override name = "ToolError";
}

export class McpTools {
  private connection?: Promise<Client>;
  private readonly inFlight = new Map<string, Hop>();

  constructor(
    private readonly url: string,
    private readonly caller: string,
    /** What the timeline calls the other end. */
    private readonly callee: string,
    private readonly tracer: Tracer,
  ) {}

  private readonly countedFetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const body = typeof init?.body === "string" ? init.body : undefined;
    const traceparent = body?.match(/"traceparent":"([^"]+)"/)?.[1];
    const hop = traceparent ? this.inFlight.get(traceparent) : undefined;
    // Counted before sending: a call that is cancelled or lost has still sent it.
    if (hop) hop.requestBytes += Buffer.byteLength(body!);
    const response = await fetch(input, init);
    if (!hop || !response.body) return response;
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          hop.responseBytes += chunk.byteLength;
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(counted, { status: response.status, statusText: response.statusText, headers: response.headers });
  };

  private connect(): Promise<Client> {
    this.connection ??= (async () => {
      const client = new Client({ name: this.caller, version: "0.1.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
      await client.connect(new StreamableHTTPClientTransport(new URL(this.url), { fetch: this.countedFetch }));
      return client;
    })().catch((error) => {
      this.connection = undefined;
      throw error;
    });
    return this.connection;
  }

  async call(tool: string, args: Record<string, unknown>, { parent, signal }: { parent?: string; signal: AbortSignal }): Promise<any> {
    const hop = this.tracer.start({
      caller: this.caller,
      callee: this.callee,
      method: "tools/call",
      url: this.url,
      parent,
      attributes: { "mcp.method.name": "tools/call", "gen_ai.tool.name": tool },
    });
    this.inFlight.set(hop.traceparent, hop);
    try {
      const client = await this.connect();
      signal.throwIfAborted();
      const result = await client.callTool({ name: tool, arguments: args, _meta: { traceparent: hop.traceparent } }, { signal });
      if (result.isError) {
        hop.finish("tool_error");
        throw new ToolError(result.content.map((block) => (block.type === "text" ? block.text : "")).join("\n"));
      }
      hop.finish("ok");
      return result.structuredContent;
    } catch (error) {
      if (error instanceof ToolError) throw error;
      hop.finish(signal.aborted ? "cancelled" : "unavailable");
      throw new Error(`MCP call ${tool} failed: ${(error as Error).message}`, { cause: error });
    } finally {
      this.inFlight.delete(hop.traceparent);
    }
  }
}
