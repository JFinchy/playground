/** Tools, resources, prompts, completion, pagination and change subscriptions. */
import {
  completable,
  McpServer,
  ResourceTemplate,
  type ServerNotifier,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { statelessEndpoint } from "../http.js";
import { paginate } from "../paginate.js";
import { clientOf, reply } from "./reply.js";

const PAGE_SIZE = 3;
/** Bounds on arguments that come back in a reply. */
const MAX_TEXT = 8_000;
const MAX_ID = 200;
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpXnAAAAABJRU5ErkJggg==";
const WAV = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
const LANGUAGES = ["typescript", "rust", "python", "go"];
const REPOS: Record<string, string[]> = { acme: ["anvil", "rocket"], globex: ["reactor"] };

const startsWith = (values: string[], prefix: string) => values.filter((v) => v.startsWith(prefix));

export function coreEndpoint() {
  // Process state: each request gets a fresh McpServer, so anything that
  // survives a call has to live here.
  const notes = new Map([
    ["alpha", "first note"],
    ["beta", "second note"],
    ["gamma", "third note"],
  ]);
  let extras = false;

  function create(notify: ServerNotifier): McpServer {
    const cache = { ttlMs: 1_000, cacheScope: "public" as const };
    const server = new McpServer(
      { name: "dummy-core", version: "0.1.0" },
      {
        instructions: "Fake tools, resources and prompts for gateway testing.",
        capabilities: { resources: { subscribe: true, listChanged: true } },
        cacheHints: {
          "server/discover": cache,
          "tools/list": cache,
          "prompts/list": cache,
          "resources/list": cache,
          "resources/templates/list": cache,
        },
      },
    );

    server.registerTool(
      "echo",
      { description: "Echoes text.", inputSchema: z.object({ text: z.string().max(MAX_TEXT) }), annotations: { readOnlyHint: true } },
      ({ text }) => reply(text),
    );
    server.registerTool(
      "add",
      {
        description: "Adds two numbers.",
        inputSchema: z.object({ a: z.number(), b: z.number() }),
        outputSchema: z.object({ sum: z.number() }),
      },
      ({ a, b }) => ({ ...reply({ sum: a + b }), structuredContent: { sum: a + b } }),
    );
    server.registerTool("fail", { description: "Always returns a tool error." }, () => ({
      ...reply("deliberate tool failure"),
      isError: true,
    }));
    server.registerTool("mixed_content", { description: "Returns one block of every content type." }, () => ({
      content: [
        { type: "text", text: "text block" },
        { type: "image", data: PNG, mimeType: "image/png" },
        { type: "audio", data: WAV, mimeType: "audio/wav" },
        { type: "resource_link", uri: "dummy://greeting", name: "greeting" },
        { type: "resource", resource: { uri: "dummy://inline", mimeType: "text/plain", text: "embedded" } },
      ],
    }));
    server.registerTool(
      "region_echo",
      {
        description: "Reports the Mcp-Param-Region header mirrored from its argument.",
        inputSchema: z.object({ region: z.string().meta({ "x-mcp-header": "Region" }) }),
      },
      (_args, ctx) => reply({ header: ctx.http?.req?.headers.get("mcp-param-region") ?? null }),
    );
    server.registerTool("echo_client", { description: "Reports what the request says about the client." }, (ctx) => {
      const { info, capabilities } = clientOf(ctx);
      return reply({ clientName: info?.name, extensions: Object.keys(capabilities?.extensions ?? {}) });
    });
    server.registerTool("echo_trace", { description: "Reports the traceparent the request carried." }, (ctx) =>
      reply({ traceparent: ctx.mcpReq._meta?.traceparent ?? null }),
    );
    server.registerTool(
      "update_note",
      {
        description: "Rewrites a note and notifies its subscribers.",
        inputSchema: z.object({ id: z.string().max(MAX_ID), text: z.string().max(MAX_TEXT) }),
      },
      ({ id, text }) => {
        if (!notes.has(id)) return { ...reply(`no note ${id}`), isError: true };
        notes.set(id, text);
        notify.resourceUpdated(`note://${id}`);
        return reply("updated");
      },
    );
    server.registerTool(
      "toggle_extras",
      { description: "Adds or removes an extra tool, prompt and resource, then announces it." },
      () => {
        extras = !extras;
        notify.toolsChanged();
        notify.promptsChanged();
        notify.resourcesChanged();
        return reply(extras ? "extras added" : "extras removed");
      },
    );

    server.registerResource("greeting", "dummy://greeting", { mimeType: "text/plain" }, (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/plain", text: "hello from mcp-dummies" }],
    }));
    server.registerResource("pixel", "dummy://pixel", { mimeType: "image/png" }, (uri) => ({
      contents: [{ uri: uri.href, mimeType: "image/png", blob: PNG }],
    }));
    server.registerResource(
      "note",
      new ResourceTemplate("note://{id}", {
        list: () => ({ resources: [...notes.keys()].map((id) => ({ uri: `note://${id}`, name: id })) }),
        complete: { id: (value) => startsWith([...notes.keys()], value) },
      }),
      { mimeType: "text/plain" },
      (uri, { id }) => ({ contents: [{ uri: uri.href, text: `${String(id)}: ${notes.get(String(id)) ?? "(missing)"}` }] }),
    );
    server.registerResource(
      "repo",
      new ResourceTemplate("repo://{org}/{repo}", {
        list: undefined,
        complete: {
          org: (value) => startsWith(Object.keys(REPOS), value),
          repo: (value, context) => startsWith(REPOS[context?.arguments?.org ?? ""] ?? [], value),
        },
      }),
      {},
      (uri, { org, repo }) => ({ contents: [{ uri: uri.href, text: `${String(org)}/${String(repo)}` }] }),
    );
    for (const scheme of ["greeting", "item"]) {
      server.registerResource(scheme, new ResourceTemplate(`${scheme}://{key}`, { list: undefined }), {}, (uri, { key }) => ({
        contents: [{ uri: uri.href, text: `${scheme} ${String(key)}` }],
      }));
    }

    const userMessage = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });
    server.registerPrompt(
      "code_review",
      {
        description: "Review code in a language.",
        argsSchema: z.object({ language: completable(z.string(), (value) => startsWith(LANGUAGES, value)) }),
      },
      ({ language }) => userMessage(`Review this ${language} code.`),
    );
    for (const name of ["summarize", "translate", "explain"]) {
      server.registerPrompt(name, { description: `Fake ${name} prompt.` }, () => userMessage(`Please ${name} this.`));
    }

    if (extras) {
      server.registerTool("extra_tool", { description: "Present while extras are on." }, () => reply("extra"));
      server.registerPrompt("extra_prompt", {}, () => userMessage("extra"));
      server.registerResource("extra", "dummy://extra", {}, (uri) => ({ contents: [{ uri: uri.href, text: "extra" }] }));
    }

    paginate(server, PAGE_SIZE);
    return server;
  }

  return statelessEndpoint(create);
}
