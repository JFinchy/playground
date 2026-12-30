import assert from "node:assert/strict";
import type { ClientOptions } from "@modelcontextprotocol/client";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { okJson, textOf, type Check } from "./harness.js";

const check = (id: string, capability: string, run: Check["run"], proxy?: string): Check => ({
  id: `apps.${id}`,
  server: "apps",
  capability,
  run,
  proxy,
});

const UI_URI = "ui://dummies/counter.html";
const UI = "io.modelcontextprotocol/ui";
const RENDERS_UI: ClientOptions = { capabilities: { extensions: { [UI]: { mimeTypes: [RESOURCE_MIME_TYPE] } } } };

const REWRITES = "A gateway that namespaces URIs or tool names must rewrite _meta.ui.resourceUri and the names the view calls to match.";

export const appsChecks: Check[] = [
  check(
    "tool-meta",
    "MCP Apps tool linked to a ui:// resource",
    async (t) => {
      const client = await t.connect(RENDERS_UI);
      const { tools } = await client.listTools();
      const tool = tools.find((x) => x.name === "show_counter");
      assert.equal((tool?._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri, UI_URI);
      const result = await client.callTool({ name: "show_counter", arguments: {} });
      assert.ok(result.structuredContent, "no structuredContent for the view");
      assert.ok(textOf(result), "no text fallback for hosts without MCP Apps");
    },
    REWRITES,
  ),
  check(
    "resource",
    "MCP Apps HTML resource with CSP metadata",
    async (t) => {
      const client = await t.connect(RENDERS_UI);
      const [view] = (await client.readResource({ uri: UI_URI })).contents;
      assert.ok(view && "text" in view);
      assert.equal(view.mimeType, RESOURCE_MIME_TYPE);
      assert.match(view.text, /^<!doctype html/i);
      assert.match(view.text, /ui\/initialize/, "the view does not speak the MCP Apps protocol");
      assert.doesNotMatch(view.text, /<script[^>]+src=/, "scripts must be inlined for the sandbox");
      const ui = view._meta?.ui as { csp?: { resourceDomains?: string[] }; prefersBorder?: boolean } | undefined;
      assert.deepEqual(ui?.csp?.resourceDomains, ["https://example.com"]);
    },
    "_meta.ui on the content item is a security policy; a gateway that drops or widens it changes what the sandbox allows.",
  ),
  check(
    "app-only-tool",
    "tool visibility restricted to the view",
    async (t) => {
      const client = await t.connect(RENDERS_UI);
      const { tools } = await client.listTools();
      const tool = tools.find((x) => x.name === "increment_counter");
      assert.deepEqual((tool?._meta?.ui as { visibility?: string[] } | undefined)?.visibility, ["app"]);
    },
    "A gateway that re-serializes tool definitions and drops _meta would expose app-only tools to the model.",
  ),
  check(
    "client-capability",
    `client's ${UI} capability reaches the server`,
    async (t) => {
      const client = await t.connect(RENDERS_UI);
      const seen = okJson<{ mimeTypes: string[] }>(await client.callTool({ name: "ui_support", arguments: {} }));
      assert.deepEqual(seen.mimeTypes, [RESOURCE_MIME_TYPE]);
    },
    "Fails unless the gateway forwards the downstream client's extensions upstream.",
  ),
];
