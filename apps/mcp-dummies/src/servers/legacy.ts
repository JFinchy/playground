/**
 * The features 2026-07-28 deprecates: roots, sampling and logging, as 2025-era
 * clients use them. Server-to-client requests need a session, which the SDK's
 * stateless fallback cannot provide, so this server keeps its own.
 */
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Endpoint } from "../http.js";
import { reply } from "./reply.js";

const MAX_SESSIONS = 100;

function createSessionServer(): McpServer {
  const server = new McpServer({ name: "dummy-legacy", version: "0.1.0" }, { capabilities: { logging: {} } });
  let rootsChanges = 0;
  server.server.setNotificationHandler("notifications/roots/list_changed", () => void rootsChanges++);

  server.registerTool("list_client_roots", { description: "Asks the client for its roots." }, async (ctx) => {
    const { roots } = await ctx.mcpReq.send({ method: "roots/list" });
    return reply(roots.map((root) => root.uri).join("\n"));
  });
  server.registerTool("roots_change_count", { description: "Root change notifications seen this session." }, () =>
    reply(String(rootsChanges)),
  );
  server.registerTool(
    "ask_model",
    { description: "Samples from the client's model.", inputSchema: z.object({ prompt: z.string() }) },
    async ({ prompt }, ctx) => {
      const result = await ctx.mcpReq.requestSampling({
        messages: [{ role: "user", content: { type: "text", text: prompt } }],
        maxTokens: 100,
      });
      const content = [result.content].flat()[0];
      return reply(`${result.model}: ${content?.type === "text" ? content.text : content?.type}`);
    },
  );
  server.registerTool("make_noise", { description: "Logs at four levels." }, async (ctx) => {
    for (const level of ["debug", "info", "warning", "error"] as const) {
      await ctx.mcpReq.log(level, `a ${level} message`, "dummy-legacy");
    }
    return reply("logged");
  });
  return server;
}

function refuse(res: ServerResponse, status: number, message: string): void {
  res
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

export function legacyEndpoint(): Endpoint {
  const sessions = new Map<string, NodeStreamableHTTPServerTransport>();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const id = req.headers["mcp-session-id"];
    if (typeof id === "string") {
      const session = sessions.get(id);
      // 404 tells a 2025 client to start a new session.
      if (!session) return refuse(res, 404, "Session not found");
      return session.handleRequest(req, res);
    }
    // No session yet: the transport accepts an initialize and rejects anything else,
    // which is how a 2026-07-28 client learns to fall back.
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      onsessioninitialized: (sessionId) => {
        sessions.set(sessionId, transport);
        const [oldest] = sessions.keys();
        // Clients rarely send DELETE, so drop the oldest instead of growing forever.
        if (sessions.size > MAX_SESSIONS && oldest) void sessions.get(oldest)?.close();
      },
    });
    transport.onclose = () => void (transport.sessionId && sessions.delete(transport.sessionId));
    await createSessionServer().connect(transport);
    await transport.handleRequest(req, res);
  }

  return {
    handle: (req, res) =>
      handle(req, res).catch((error) => {
        console.error("[mcp-dummies]", error);
        if (!res.headersSent) refuse(res, 500, "Internal error");
      }),
    async close() {
      await Promise.all([...sessions.values()].map((session) => session.close()));
    },
  };
}
