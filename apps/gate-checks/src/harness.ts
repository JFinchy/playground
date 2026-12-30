/**
 * Two ways to reach a server, both behind gate's McpHarness interface so that its
 * fuzzer and matchers work on either:
 *
 * - "2025": gate's own createMcpHarness (MCP SDK v1, protocol 2025-11-25, no client
 *   capabilities).
 * - "2026": an adapter over the v2 SDK client, because the gateway's /mcp speaks
 *   2026-07-28 only and gate's harness cannot connect to it.
 */
import { createMcpHarness, type McpHarness, type McpToolCallResult, type McpToolInfo } from "@gate/mcp";
import { Client, ProtocolError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { McpError } from "@modelcontextprotocol/sdk/types.js";

export type Era = "2025" | "2026";

const TIMEOUT_MS = 20_000;

/** A client that can answer whatever a server asks, so that interactive tools run. */
export async function sdkClient(url: string, era: Era) {
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "gate-checks", version: "0.0.0" },
    {
      versionNegotiation: { mode: era === "2026" ? { pin: "2026-07-28" } : "legacy" },
      logger: {},
      capabilities: { elicitation: { form: {}, url: {} }, sampling: {}, roots: {} },
      ...(era === "2026" && { extensions: [tasks] }),
    },
  );
  client.setRequestHandler("elicitation/create", () => ({ action: "decline" as const }));
  client.setRequestHandler("roots/list", () => ({ roots: [{ uri: "file:///work/checks", name: "checks" }] }));
  client.setRequestHandler("sampling/createMessage", () => ({
    model: "stub",
    role: "assistant" as const,
    content: { type: "text" as const, text: "stub answer" },
  }));
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return { client, tasks };
}

/** Every tool on every page. gate's harness reads the first page only. */
export async function allTools(url: string, era: Era): Promise<McpToolInfo[]> {
  const { client } = await sdkClient(url, era);
  try {
    const { tools } = await client.listTools();
    return tools.map((tool) => ({
      name: tool.name,
      ...(tool.description !== undefined && { description: tool.description }),
      inputSchema: tool.inputSchema as Record<string, unknown>,
    }));
  } finally {
    await client.close();
  }
}

/** gate's fuzzer tells a refused argument from a crash by the v1 SDK's McpError. */
const asMcpError = (error: unknown) =>
  error instanceof ProtocolError ? new McpError(error.code, error.message, error.data) : error;

async function modernHarness(url: string, tools: McpToolInfo[]): Promise<McpHarness> {
  const { client, tasks } = await sdkClient(url, "2026");

  async function call(name: string, args: Record<string, unknown>): Promise<any> {
    const options = { timeout: TIMEOUT_MS };
    const outcome = await tasks.callTool({ name, arguments: args }, options);
    if (outcome.kind !== "task") return outcome.result;
    const { taskId } = outcome.task;
    const done: any = await tasks.waitFor(taskId, {
      pollIntervalMs: 25,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      onUpdate: async (snapshot: any) => {
        if (snapshot.status !== "input_required") return;
        const declined = Object.keys(snapshot.inputRequests ?? {}).map((key) => [key, { action: "decline" }]);
        await tasks.update(taskId, Object.fromEntries(declined));
      },
    });
    if (done.status === "failed") throw new ProtocolError(done.error.code, done.error.message, done.error.data);
    return done.result;
  }

  return {
    pid: undefined,
    listTools: async () => tools,
    async callTool(name, args = {}): Promise<McpToolCallResult> {
      const started = performance.now();
      try {
        const response = await call(name, args);
        return {
          toolName: name,
          content: response.content ?? [],
          ...(response.structuredContent !== undefined && { structuredContent: response.structuredContent }),
          isError: response.isError === true,
          raw: response,
          latencyMs: performance.now() - started,
          payloadBytes: Buffer.byteLength(JSON.stringify(response)),
          stderr: "",
          traceEvents: [],
        };
      } catch (error) {
        throw asMcpError(error);
      }
    },
    getFrames: () => [],
    getStderr: () => "",
    getTraceEvents: () => [],
    close: () => client.close(),
  };
}

export async function openHarness(url: string, era: Era): Promise<McpHarness> {
  const tools = await allTools(url, era);
  if (era === "2026") return modernHarness(url, tools);
  const harness = await createMcpHarness({ transport: "http", url, timeoutMs: TIMEOUT_MS });
  return {
    pid: undefined,
    listTools: async () => tools,
    callTool: (name, args) => harness.callTool(name, args),
    getFrames: () => harness.getFrames(),
    getStderr: () => harness.getStderr(),
    getTraceEvents: () => harness.getTraceEvents(),
    close: () => harness.close(),
  };
}
