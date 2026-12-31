/** MCP Apps: a tool with a ui:// view, an app-only tool and the CSP metadata. */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { statelessEndpoint } from "../http.js";
import { clientOf, reply } from "./reply.js";

const UI_URI = "ui://dummies/counter.html";

async function readView(): Promise<string> {
  // Beside the bundle in dist/, or two levels up from src/servers/ under tsx.
  const file = ["ui", "../../dist/ui"]
    .map((dir) => path.join(import.meta.dirname, dir, "index.html"))
    .find(existsSync);
  if (!file) throw new Error("The view is not built: run `pnpm --filter mcp-dummies build:ui`.");
  return readFile(file, "utf8");
}

export function appsEndpoint() {
  let count = 0;

  function create(): McpServer {
    const server = new McpServer({ name: "dummy-apps", version: "0.1.0" });
    const current = () => ({ ...reply(`The counter is at ${count}.`), structuredContent: { count } });

    registerAppTool(
      server,
      "show_counter",
      { description: "Shows the counter in an interactive view.", _meta: { ui: { resourceUri: UI_URI } } },
      current,
    );
    registerAppTool(
      server,
      "increment_counter",
      { description: "Called by the view's button.", _meta: { ui: { resourceUri: UI_URI, visibility: ["app"] } } },
      () => {
        count += 1;
        return current();
      },
    );
    server.registerTool("ui_support", { description: "Reports the client's MCP Apps capability." }, (ctx) => {
      const ui = clientOf(ctx).capabilities?.extensions?.["io.modelcontextprotocol/ui"] as { mimeTypes?: string[] } | undefined;
      return reply({ mimeTypes: ui?.mimeTypes ?? [] });
    });

    registerAppResource(server, "Counter view", UI_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
      contents: [
        {
          uri: UI_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await readView(),
          _meta: { ui: { csp: { resourceDomains: ["https://example.com"] }, prefersBorder: true } },
        },
      ],
    }));

    return server;
  }

  return statelessEndpoint(create);
}
