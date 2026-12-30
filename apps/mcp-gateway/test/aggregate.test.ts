/**
 * /mcp over two separate copies of the dummies (so every core name collides), a dead
 * port and an upstream that accepts connections and never answers.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Client } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { startGateway, type Gateway } from "../src/server.js";
import { connect, dummyUrl, fakeUpstream, modern, post, startDummies, type Running } from "./helpers.js";

const SECOND = 3340;
let first: Running;
let second: Running;
let hung: Awaited<ReturnType<typeof fakeUpstream>>;
let gateway: Gateway;
let url: string;

before(async () => {
  [first, second, hung] = await Promise.all([startDummies(), startDummies(SECOND), fakeUpstream(3581)]);
  gateway = await startGateway(
    {
      listTimeoutMs: 400,
      upstreams: [
        { name: "a", url: dummyUrl("core") },
        { name: "dead", url: "http://127.0.0.1:3599/mcp" },
        { name: "b", url: dummyUrl("core", SECOND) },
        { name: "hung", url: hung.url },
        { name: "interactive", url: dummyUrl("interactive") },
        { name: "tasks", url: dummyUrl("tasks") },
        { name: "apps", url: dummyUrl("apps") },
        { name: "legacy", url: dummyUrl("legacy") },
      ],
    },
    { port: 3540 },
  );
  url = `${gateway.url}/mcp`;
});
after(async () => {
  await gateway.close();
  await Promise.all([first.stop(), second.stop(), hung.stop()]);
});

const text = (result: { content: any[] }) => result.content.map((block) => block.text ?? "").join("");
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) =>
  text(await client.callTool({ name, arguments: args }));

async function until(condition: () => boolean, what: string) {
  const deadline = Date.now() + 3_000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, `never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("discovery and lists", () => {
  test("merges capabilities and instructions, and names what is unavailable", async () => {
    const client = await connect(url);
    const capabilities = client.getServerCapabilities()!;
    assert.ok(capabilities.tools?.listChanged);
    assert.ok(capabilities.resources?.subscribe);
    assert.ok(capabilities.prompts?.listChanged);
    assert.ok(capabilities.completions);
    assert.ok(capabilities.extensions?.["io.modelcontextprotocol/tasks"]);
    assert.match(client.getInstructions()!, /## a\nFake tools/);
    await client.close();

    const { body, headers } = modern("server/discover");
    const { message } = await post(url, body, headers);
    assert.deepEqual(message.result._meta["dev.techstore.gateway/unavailable"], ["dead", "hung"]);
    assert.equal(message.result.ttlMs, 0);
  });

  test("lists both copies of every colliding name, despite a dead and a hung upstream", async () => {
    const client = await connect(url);
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    for (const name of ["a__echo", "b__echo", "interactive__book_table", "tasks__slow_report", "apps__show_counter", "legacy__make_noise"]) {
      assert.ok(tools.includes(name), `${name} is missing`);
    }
    assert.equal(new Set(tools).size, tools.length);
    const prompts = (await client.listPrompts()).prompts.map((prompt) => prompt.name);
    assert.ok(prompts.includes("a__code_review") && prompts.includes("b__code_review"));
    const resources = (await client.listResources()).resources.map((resource) => resource.uri);
    assert.ok(resources.includes("a+dummy://greeting") && resources.includes("b+dummy://greeting"));
    const templates = (await client.listResourceTemplates()).resourceTemplates.map((t) => t.uriTemplate);
    assert.ok(templates.includes("a+note://{id}"));
    await client.close();
  });

  test("pages through every upstream with a composite cursor, without repeats", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const { body, headers } = modern("tools/list", cursor ? { cursor } : {});
      const { message } = await post(url, body, headers);
      seen.push(...message.result.tools.map((tool: any) => tool.name));
      cursor = message.result.nextCursor;
      assert.ok(++pages < 20);
    } while (cursor);
    assert.ok(pages > 1, "everything came back in one page: upstream pages were drained");
    assert.equal(new Set(seen).size, seen.length);
  });

  test("rejects a cursor it did not make with -32602", async () => {
    const forged = Buffer.from(JSON.stringify({ m: "tools/list", c: { nobody: "x" } })).toString("base64url");
    const wrongList = Buffer.from(JSON.stringify({ m: "prompts/list", c: { a: "x" } })).toString("base64url");
    for (const cursor of ["not-a-cursor", forged, wrongList]) {
      const { body, headers } = modern("tools/list", { cursor });
      assert.equal((await post(url, body, headers)).message.error.code, -32602, cursor);
    }
  });
});

describe("routing", () => {
  test("sends each request to the upstream its name says", async () => {
    const client = await connect(url);
    await call(client, "b__update_note", { id: "alpha", text: "only in b" });
    const read = async (uri: string) => ((await client.readResource({ uri })).contents[0] as { uri: string; text: string });
    assert.equal((await read("b+note://alpha")).text, "alpha: only in b");
    assert.equal((await read("a+note://alpha")).text, "alpha: first note");
    assert.equal((await read("a+note://alpha")).uri, "a+note://alpha");

    const prompt = await client.getPrompt({ name: "b__code_review", arguments: { language: "rust" } });
    assert.match((prompt.messages[0]!.content as { text: string }).text, /rust/);
    const completion = await client.complete({ ref: { type: "ref/prompt", name: "a__code_review" }, argument: { name: "language", value: "ty" } });
    assert.deepEqual(completion.completion.values, ["typescript"]);
    const repo = await client.complete({
      ref: { type: "ref/resource", uri: "a+repo://{org}/{repo}" },
      argument: { name: "repo", value: "" },
      context: { arguments: { org: "globex" } },
    });
    assert.deepEqual(repo.completion.values, ["reactor"]);
    await client.close();
  });

  test("rewrites resource URIs inside tool results, so they can be read back", async () => {
    const client = await connect(url);
    const result = await client.callTool({ name: "a__mixed_content", arguments: {} });
    const link = result.content.find((block) => block.type === "resource_link") as { uri: string };
    assert.equal(link.uri, "a+dummy://greeting");
    assert.equal((await client.readResource({ uri: link.uri })).contents[0]!.uri, link.uri);
    await client.close();
  });

  test("keeps MCP Apps metadata, pointing at the renamed view", async () => {
    const client = await connect(url);
    const { tools } = await client.listTools();
    const ui = (name: string) => tools.find((tool) => tool.name === name)?._meta?.ui as { resourceUri: string; visibility?: string[] };
    assert.equal(ui("apps__show_counter").resourceUri, "ui://apps/dummies/counter.html");
    assert.deepEqual(ui("apps__increment_counter").visibility, ["app"]);
    const [view] = (await client.readResource({ uri: ui("apps__show_counter").resourceUri })).contents;
    assert.ok((view!._meta?.ui as { csp?: unknown }).csp);
    await client.close();
  });

  test("rewrites Mcp-Name but keeps Mcp-Param-* headers", async () => {
    const client = await connect(url);
    await client.listTools();
    assert.match(await call(client, "a__region_echo", { region: "eu-west" }), /"header":"eu-west"/);
    await client.close();
  });

  test("forwards the client's trace context unchanged", async () => {
    const client = await connect(url);
    const traceparent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
    const result = await client.callTool({ name: "a__echo_trace", arguments: {}, _meta: { traceparent } });
    assert.match(text(result), new RegExp(traceparent));
    await client.close();
  });

  test("answers unknown names, unreachable upstreams and unknown methods with errors", async () => {
    const client = await connect(url);
    await assert.rejects(client.callTool({ name: "echo", arguments: {} }), { code: -32602 });
    await assert.rejects(client.callTool({ name: "nobody__echo", arguments: {} }), { code: -32602 });
    await assert.rejects(client.readResource({ uri: "dummy://greeting" }), { code: -32602 });
    await assert.rejects(client.readResource({ uri: "a+dummy://missing" }), { code: -32602 });
    await assert.rejects(client.callTool({ name: "dead__echo", arguments: {} }), { code: -32603 });
    assert.equal(await call(client, "a__echo", { text: "still here" }), "still here");
    await client.close();
    const { body, headers } = modern("no/such-method");
    const response = await post(url, body, headers);
    assert.deepEqual([response.status, response.message.error.code], [404, -32601]);
  });

  test("gives up on an upstream that accepts and never answers", { timeout: 3_000 }, async () => {
    const { body, headers } = modern("tools/call", { name: "hung__echo", arguments: {} });
    assert.equal((await post(url, body, headers)).message.error.code, -32603);
  });

  test("treats method names inherited from Object as unknown", async () => {
    for (const method of ["toString", "constructor", "__proto__"]) {
      const { body, headers } = modern(method);
      assert.equal((await post(url, body, headers)).message.error.code, -32601, method);
    }
  });

  test("tells a 2025 client where to go instead", async () => {
    const response = await post(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "old", version: "1" } } });
    assert.equal(response.message.error.code, -32022);
    assert.match(response.message.error.message, /\/servers\/<name>\/mcp/);
  });
});

describe("elicitation, progress, cancellation", () => {
  const ELICITS = { capabilities: { elicitation: { form: {}, url: {} } } };

  test("carries input_required and requestState through", async () => {
    const answers: Record<string, any> = { colour: { colour: "teal" }, size: { size: "large" } };
    const client = await connect(url, ELICITS, "modern", (c) =>
      c.setRequestHandler("elicitation/create", (request) => ({
        action: "accept",
        content: answers[/colour/.test(request.params.message) ? "colour" : "size"],
      })),
    );
    assert.equal(await call(client, "interactive__wizard"), "large teal");
    await client.close();
  });

  test("leaves the missing-capability refusal to the upstream", async () => {
    const client = await connect(url);
    await assert.rejects(client.callTool({ name: "interactive__book_table", arguments: {} }), { code: -32021 });
    await client.close();
  });

  test("streams progress and closes the upstream when the client cancels", async () => {
    const client = await connect(url);
    const seen: number[] = [];
    await client.callTool({ name: "interactive__count", arguments: { to: 3 } }, { onprogress: (p) => seen.push(p.progress) });
    assert.deepEqual(seen, [1, 2, 3]);

    const abort = new AbortController();
    let progressed = false;
    const job = client.callTool(
      { name: "interactive__long_job", arguments: { job: "aggregated" } },
      { signal: abort.signal, onprogress: () => void (progressed = true) },
    );
    job.catch(() => {});
    await until(() => progressed, "progress");
    abort.abort();
    await assert.rejects(job);
    let status = "";
    for (let i = 0; i < 100 && status !== "cancelled"; i++) status = await call(client, "interactive__job_status", { job: "aggregated" });
    assert.equal(status, "cancelled");
    await client.close();
  });
});

describe("tasks", () => {
  async function tasksClient() {
    const tasks = new TasksClientExtension();
    const client = await connect(url, { extensions: [tasks], capabilities: { elicitation: { form: {} } } });
    const start = async (name: string, args: Record<string, unknown> = {}) => {
      const outcome = await tasks.callTool({ name, arguments: args });
      assert.equal(outcome.kind, "task");
      return (outcome as Extract<typeof outcome, { kind: "task" }>).task;
    };
    return { client, tasks, start };
  }

  test("routes tasks/get and tasks/update by the server named in the task id", async () => {
    const { client, tasks, start } = await tasksClient();
    const task = await start("tasks__approval_task");
    assert.match(task.taskId, /^tasks__/);
    const done = await tasks.waitFor(task.taskId, {
      pollIntervalMs: 25,
      onUpdate: async (snapshot) => {
        if (snapshot.status === "input_required") {
          await tasks.update(task.taskId, { approve: { action: "accept", content: { approved: true } } });
        }
      },
    });
    assert.equal(done.status, "completed");
    await client.close();
  });

  test("cancels, and rejects ids that name no upstream or no task", async () => {
    const { client, tasks, start } = await tasksClient();
    const task = await start("tasks__slow_report", { delayMs: 8_000 });
    await tasks.cancel(task.taskId);
    assert.equal((await tasks.waitFor(task.taskId, { pollIntervalMs: 25 })).status, "cancelled");
    await assert.rejects(tasks.get("no-such-task"), { code: -32602 });
    await assert.rejects(tasks.get("tasks__no-such-task"), { code: -32602 });
    await client.close();
  });
});

describe("subscriptions", () => {
  test("merges upstream streams, keeping each resource with its owner", async () => {
    const client = await connect(url);
    const updated: string[] = [];
    let toolsChanged = 0;
    client.setNotificationHandler("notifications/resources/updated", (n) => void updated.push(n.params.uri));
    client.setNotificationHandler("notifications/tools/list_changed", () => void toolsChanged++);
    const subscription = await client.listen({ toolsListChanged: true, resourceSubscriptions: ["a+note://alpha", "b+note://beta"] });
    assert.equal(subscription.honoredFilter.toolsListChanged, true);
    assert.deepEqual(subscription.honoredFilter.resourceSubscriptions, ["a+note://alpha", "b+note://beta"]);

    await call(client, "a__update_note", { id: "alpha", text: "x" });
    await call(client, "b__update_note", { id: "beta", text: "x" });
    await call(client, "b__update_note", { id: "alpha", text: "not subscribed on b" });
    await until(() => updated.length >= 2, "two resource updates");
    await call(client, "b__toggle_extras");
    await until(() => toolsChanged > 0, "tools list_changed");
    await call(client, "b__toggle_extras");
    assert.deepEqual(updated.sort(), ["a+note://alpha", "b+note://beta"]);
    await subscription.close();
    await client.close();
  });
});

describe("a 2025 upstream on the stateless endpoint", () => {
  test("turns roots/list into input_required and back", async () => {
    const client = await connect(url, { capabilities: { roots: { listChanged: true } } }, "modern", (c) =>
      c.setRequestHandler("roots/list", () => ({ roots: [{ uri: "file:///work/alpha", name: "alpha" }] })),
    );
    assert.equal(await call(client, "legacy__list_client_roots"), "file:///work/alpha");
    await client.close();
  });

  test("turns sampling into input_required and back", async () => {
    const client = await connect(url, { capabilities: { sampling: {} } }, "modern", (c) =>
      c.setRequestHandler("sampling/createMessage", () => ({
        model: "m",
        role: "assistant",
        content: { type: "text", text: "sampled" },
      })),
    );
    assert.equal(await call(client, "legacy__ask_model", { prompt: "ping" }), "m: sampled");
    await client.close();
  });

  test("sends log messages only for a request that asks for a level", async () => {
    const levels: string[] = [];
    const client = await connect(url, {}, "modern", (c) =>
      c.setNotificationHandler("notifications/message", (n) => void levels.push(n.params.level)),
    );
    assert.equal(await call(client, "legacy__make_noise"), "logged");
    assert.equal(levels.length, 0);
    await client.callTool({ name: "legacy__make_noise", arguments: {}, _meta: { "io.modelcontextprotocol/logLevel": "warning" } });
    await until(() => levels.includes("error"), "an error log");
    assert.deepEqual(levels, ["warning", "error"]);
    await client.close();
  });

  test("accepts a requestState once, and only one it issued", async () => {
    const round = async (extra: Record<string, unknown>) => {
      const { body, headers } = modern("tools/call", { name: "legacy__list_client_roots", arguments: {}, ...extra });
      body.params._meta = { ...body.params._meta, "io.modelcontextprotocol/clientCapabilities": { roots: {} } };
      return (await post(url, body, headers)).message;
    };
    const { result } = await round({});
    assert.equal(result.resultType, "input_required");
    const [key] = Object.keys(result.inputRequests);
    const retry = { requestState: result.requestState, inputResponses: { [key!]: { roots: [{ uri: "file:///r" }] } } };

    assert.equal((await round({ ...retry, requestState: "legacy:forged" })).error.code, -32602);
    assert.equal((await round(retry)).result.content[0].text, "file:///r");
    assert.equal((await round(retry)).error.code, -32602);
  });
});
