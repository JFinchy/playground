import assert from "node:assert/strict";
import type { Client } from "@modelcontextprotocol/client";
import { eventually, okJson, okText, rejectsWithCode, sleep, textOf, type Check, type CheckContext } from "./harness.js";

const check = (id: string, capability: string, run: Check["run"], proxy?: string): Check => ({
  id: `core.${id}`,
  server: "core",
  capability,
  run,
  proxy,
});

/** Walks a list method page by page, the way `client.listTools()` hides from its caller. */
async function pages(client: Client, method: string, key: string): Promise<unknown[][]> {
  const seen: unknown[][] = [];
  let cursor: string | undefined;
  do {
    const result = (await client.request({
      method: method as "tools/list",
      params: cursor === undefined ? {} : { cursor },
    })) as unknown as Record<string, unknown>;
    seen.push(result[key] as unknown[]);
    cursor = result.nextCursor as string | undefined;
    assert.ok(seen.length < 50, "nextCursor never ended");
  } while (cursor !== undefined);
  return seen;
}

function pagination(id: string, method: string, key: string): Check {
  return check(
    `pagination.${id}`,
    `pagination (${method})`,
    async (t) => {
      const client = await t.connect();
      const result = await pages(client, method, key);
      assert.ok(result.length > 1, `expected several pages of ${key}, got ${result.length}`);
      const items = result.flat().map((item) => JSON.stringify(item));
      assert.equal(new Set(items).size, items.length, "an item appeared on two pages");
      await rejectsWithCode(client.request({ method: method as "tools/list", params: { cursor: "not-a-cursor" } }), -32602);
    },
    "An aggregating gateway has to compose its own cursors. One that drains every upstream page into a single response fails this.",
  );
}

/** Opens a listen stream and collects the change notifications that arrive on it. */
async function listen(t: CheckContext, filter: Parameters<Client["listen"]>[0]) {
  const client = await t.connect();
  const seen: { method: string; uri?: string }[] = [];
  for (const method of [
    "notifications/tools/list_changed",
    "notifications/prompts/list_changed",
    "notifications/resources/list_changed",
    "notifications/resources/updated",
  ] as const) {
    client.setNotificationHandler(method, (notification) => {
      seen.push({ method, uri: (notification.params as { uri?: string } | undefined)?.uri });
    });
  }
  const subscription = await client.listen(filter);
  t.defer(() => subscription.close());
  return { client, seen, subscription };
}

const SUBSCRIPTIONS =
  "The gateway must hold its own subscriptions/listen stream upstream, fan notifications out downstream and re-stamp the subscription id.";

function listChanged(kind: "tools" | "prompts" | "resources"): Check {
  return check(
    `list-changed.${kind}`,
    `notifications/${kind}/list_changed`,
    async (t) => {
      const { client, seen, subscription } = await listen(t, { [`${kind}ListChanged`]: true });
      assert.equal(subscription.honoredFilter[`${kind}ListChanged`], true, "server did not honour the filter");
      const has = async () => {
        if (kind === "tools") return (await client.listTools(undefined, { cacheMode: "refresh" })).tools.some((x) => x.name === "extra_tool");
        if (kind === "prompts") return (await client.listPrompts(undefined, { cacheMode: "refresh" })).prompts.some((x) => x.name === "extra_prompt");
        return (await client.listResources(undefined, { cacheMode: "refresh" })).resources.some((x) => x.uri === "dummy://extra");
      };
      const toggle = async () => okText(await client.callTool({ name: "toggle_extras", arguments: {} }));
      const before = await has();
      await toggle();
      // Leaves the server as it was found.
      t.defer(toggle);
      await eventually(() => seen.find((n) => n.method === `notifications/${kind}/list_changed`), `${kind} list_changed`);
      assert.equal(await has(), !before, `the ${kind} list did not change`);
    },
    SUBSCRIPTIONS,
  );
}

export const coreChecks: Check[] = [
  check(
    "discover",
    "server/discover",
    async (t) => {
      const client = await t.connect();
      const capabilities = client.getServerCapabilities();
      assert.ok(capabilities?.tools?.listChanged, "tools.listChanged");
      assert.ok(capabilities.resources?.subscribe, "resources.subscribe");
      assert.ok(capabilities.resources.listChanged, "resources.listChanged");
      assert.ok(capabilities.prompts?.listChanged, "prompts.listChanged");
      assert.ok(capabilities.completions, "completions");
      assert.ok(client.getInstructions(), "instructions");
    },
    "The gateway answers server/discover itself, so it has to merge upstream capabilities and instructions.",
  ),
  check("tools.call", "tools/list and tools/call", async (t) => {
    const client = await t.connect();
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "echo"), "echo is not listed");
    assert.equal(okText(await client.callTool({ name: "echo", arguments: { text: "hello" } })), "hello");
  }),
  check("tools.structured", "outputSchema and structuredContent", async (t) => {
    const client = await t.connect();
    const { tools } = await client.listTools();
    assert.ok(tools.find((tool) => tool.name === "add")?.outputSchema, "add declares no outputSchema");
    const result = await client.callTool({ name: "add", arguments: { a: 2, b: 3 } });
    assert.deepEqual(result.structuredContent, { sum: 5 });
  }),
  check("tools.errors", "tool errors vs protocol errors", async (t) => {
    const client = await t.connect();
    const failed = await client.callTool({ name: "fail", arguments: {} });
    assert.equal(failed.isError, true);
    assert.match(textOf(failed), /deliberate/);
    await rejectsWithCode(client.callTool({ name: "no_such_tool", arguments: {} }), -32602);
  }),
  check("tools.content", "image, audio, resource_link and embedded resource content", async (t) => {
    const client = await t.connect();
    const result = await client.callTool({ name: "mixed_content", arguments: {} });
    assert.deepEqual(
      result.content.map((block) => block.type),
      ["text", "image", "audio", "resource_link", "resource"],
    );
  }),
  check(
    "tools.param-headers",
    "x-mcp-header (Mcp-Param-* request headers)",
    async (t) => {
      const client = await t.connect();
      await client.listTools();
      const seen = okJson<{ header: string | null }>(
        await client.callTool({ name: "region_echo", arguments: { region: "eu-west" } }),
      );
      assert.equal(seen.header, "eu-west", "the upstream request carried no Mcp-Param-Region header");
    },
    "Mcp-Method, Mcp-Name and Mcp-Param-* must be rebuilt on the upstream request. A gateway that rewrites the body or the tool name has to rewrite the headers to match.",
  ),
  check(
    "meta.client",
    "per-request client capabilities and clientInfo",
    async (t) => {
      const client = await t.connect({ capabilities: { extensions: { "com.example/conformance": {} } } });
      const seen = okJson<{ clientName?: string; extensions: string[] }>(
        await client.callTool({ name: "echo_client", arguments: {} }),
      );
      assert.ok(seen.extensions.includes("com.example/conformance"), `upstream saw extensions ${seen.extensions}`);
      assert.equal(seen.clientName, "mcp-conformance");
    },
    "A gateway that is its own MCP client substitutes its own capabilities and clientInfo unless it forwards the downstream envelope.",
  ),
  check(
    "meta.trace-context",
    "OpenTelemetry traceparent in _meta",
    async (t) => {
      const client = await t.connect();
      const traceparent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
      const seen = okJson<{ traceparent: string | null }>(
        await client.callTool({ name: "echo_trace", arguments: {}, _meta: { traceparent } }),
      );
      assert.equal(seen.traceparent, traceparent);
    },
    "A tracing gateway may start its own span and replace the parent id; it then has to keep the trace id, and this exact-match check fails.",
  ),
  check(
    "cache-hints",
    "ttlMs and cacheScope",
    async (t) => {
      const client = await t.connect();
      const result = (await client.request({ method: "tools/list", params: {} })) as { ttlMs?: number; cacheScope?: string };
      assert.ok((result.ttlMs ?? 0) > 0, `ttlMs was ${result.ttlMs}`);
      assert.equal(result.cacheScope, "public");
    },
    "A gateway merging lists has to combine hints (lowest ttlMs, private if any is private), and should report private when results vary by caller.",
  ),
  check("resources.read", "resources/list and resources/read (text and blob)", async (t) => {
    const client = await t.connect();
    const { resources } = await client.listResources();
    for (const uri of ["dummy://greeting", "dummy://pixel"]) {
      assert.ok(resources.some((r) => r.uri === uri), `${uri} is not listed`);
    }
    const [text] = (await client.readResource({ uri: "dummy://greeting" })).contents;
    assert.ok(text && "text" in text && text.text.includes("hello"));
    const [blob] = (await client.readResource({ uri: "dummy://pixel" })).contents;
    assert.ok(blob && "blob" in blob && blob.mimeType === "image/png");
  }),
  check("resources.not-found", "resource-not-found error (-32602)", async (t) => {
    const client = await t.connect();
    await client.readResource({ uri: "dummy://greeting" });
    await rejectsWithCode(client.readResource({ uri: "dummy://missing" }), -32602);
  }),
  check("resources.templates", "resource templates", async (t) => {
    const client = await t.connect();
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.ok(resourceTemplates.some((r) => r.uriTemplate === "note://{id}"), "note://{id} is not listed");
    const [note] = (await client.readResource({ uri: "note://alpha" })).contents;
    assert.ok(note && "text" in note && note.text.startsWith("alpha:"));
  }),
  check(
    "resources.subscribe",
    "resourceSubscriptions and notifications/resources/updated",
    async (t) => {
      const { client, seen, subscription } = await listen(t, { resourceSubscriptions: ["note://alpha"] });
      assert.deepEqual(subscription.honoredFilter.resourceSubscriptions, ["note://alpha"]);
      okText(await client.callTool({ name: "update_note", arguments: { id: "beta", text: "not subscribed" } }));
      okText(await client.callTool({ name: "update_note", arguments: { id: "alpha", text: "changed" } }));
      await eventually(() => seen.find((n) => n.uri === "note://alpha"), "resources/updated for note://alpha");
      await sleep(50);
      assert.ok(!seen.some((n) => n.uri === "note://beta"), "got an update for a resource it did not subscribe to");
    },
    SUBSCRIPTIONS,
  ),
  listChanged("tools"),
  listChanged("prompts"),
  listChanged("resources"),
  check("prompts.get", "prompts/list and prompts/get with arguments", async (t) => {
    const client = await t.connect();
    const { prompts } = await client.listPrompts();
    const review = prompts.find((p) => p.name === "code_review");
    assert.ok(review?.arguments?.some((a) => a.name === "language" && a.required), "code_review has no required language");
    const result = await client.getPrompt({ name: "code_review", arguments: { language: "rust" } });
    const [message] = result.messages;
    assert.ok(message?.content.type === "text" && message.content.text.includes("rust"));
  }),
  check("completion.prompt", "completion/complete for a prompt argument", async (t) => {
    const client = await t.connect();
    const result = await client.complete({
      ref: { type: "ref/prompt", name: "code_review" },
      argument: { name: "language", value: "ty" },
    });
    assert.deepEqual(result.completion.values, ["typescript"]);
  }),
  check("completion.resource", "completion/complete for a resource template variable, with context", async (t) => {
    const client = await t.connect();
    const complete = async (org: string) =>
      (
        await client.complete({
          ref: { type: "ref/resource", uri: "repo://{org}/{repo}" },
          argument: { name: "repo", value: "" },
          context: { arguments: { org } },
        })
      ).completion.values;
    assert.deepEqual(await complete("acme"), ["anvil", "rocket"]);
    assert.deepEqual(await complete("globex"), ["reactor"]);
  }),
  pagination("tools", "tools/list", "tools"),
  pagination("resources", "resources/list", "resources"),
  pagination("resource-templates", "resources/templates/list", "resourceTemplates"),
  pagination("prompts", "prompts/list", "prompts"),
];
