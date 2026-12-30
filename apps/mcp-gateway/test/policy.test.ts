/** A blocked tool cannot be listed or called, on either route, however the request is dressed. */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startGateway, type Gateway } from "../src/server.js";
import { connect, dummyUrl, modern, post, startDummies, type Running } from "./helpers.js";

let dummies: Running;
let gateway: Gateway;

before(async () => {
  dummies = await startDummies();
  gateway = await startGateway(
    {
      upstreams: [
        { name: "core", url: dummyUrl("core"), allowTools: ["echo"] },
        { name: "tasks", url: dummyUrl("tasks"), allowTools: [] },
        { name: "legacy", url: dummyUrl("legacy"), allowTools: ["roots_change_count"] },
      ],
    },
    { port: 3510 },
  );
});
after(async () => {
  await gateway.close();
  await dummies.stop();
});

/** Whether `toggle_extras` ever ran, asked of the upstream directly. */
async function extrasOn(): Promise<boolean> {
  const client = await connect(dummyUrl("core"));
  const { tools } = await client.listTools(undefined, { cacheMode: "refresh" });
  await client.close();
  return tools.some((tool) => tool.name === "extra_tool");
}

const routes = () => [
  { route: "passthrough", url: `${gateway.url}/servers/core/mcp`, prefix: "" },
  { route: "aggregated", url: `${gateway.url}/mcp`, prefix: "core__" },
];

for (const index of [0, 1]) {
  const { route } = [{ route: "passthrough" }, { route: "aggregated" }][index]!;

  describe(`allow list, ${route} route`, () => {
    test("lists only allowed tools, across every page", async () => {
      const { url, prefix } = routes()[index]!;
      const client = await connect(url);
      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map((tool) => tool.name).filter((name) => name.startsWith(prefix)),
        [`${prefix}echo`],
      );
      await client.close();
    });

    test("calls an allowed tool", async () => {
      const { url, prefix } = routes()[index]!;
      const client = await connect(url);
      const result = await client.callTool({ name: `${prefix}echo`, arguments: { text: "hi" } });
      assert.deepEqual(result.content, [{ type: "text", text: "hi" }]);
      await client.close();
    });

    test("refuses a blocked tool without running it", async () => {
      const { url, prefix } = routes()[index]!;
      const client = await connect(url);
      await assert.rejects(client.callTool({ name: `${prefix}toggle_extras`, arguments: {} }), { code: -32602 });
      await client.close();
      assert.equal(await extrasOn(), false);
    });

    test("is not fooled by a duplicated name key", async () => {
      const { url, prefix } = routes()[index]!;
      const { body, headers } = modern("tools/call", { name: `${prefix}echo`, arguments: { text: "x" } });
      // JSON.parse keeps the last key, so the gateway and upstream must read the same one.
      const smuggled = JSON.stringify(body).replace(`"name":"${prefix}echo"`, `"name":"${prefix}toggle_extras","name":"${prefix}echo"`);
      await post(url, smuggled, headers);
      assert.equal(await extrasOn(), false);
    });

    test("refuses a batch, which could hide a blocked call", async () => {
      const { url, prefix } = routes()[index]!;
      const { body, headers } = modern("tools/call", { name: `${prefix}toggle_extras`, arguments: {} });
      const response = await post(url, [body], headers);
      assert.equal(response.status, 400);
      assert.equal(response.message?.error?.code, -32600);
      assert.equal(await extrasOn(), false);
    });

    test("refuses a call whose headers name an allowed tool but whose body does not", async () => {
      const { url, prefix } = routes()[index]!;
      const { body, headers } = modern("tools/call", { name: `${prefix}toggle_extras`, arguments: {} });
      const response = await post(url, body, { ...headers, "mcp-name": `${prefix}echo` });
      assert.ok(response.message?.error, response.text);
      assert.equal(await extrasOn(), false);
    });

    test("does not run a blocked tool sent as a notification", async () => {
      const { url, prefix } = routes()[index]!;
      const { body, headers } = modern("tools/call", { name: `${prefix}toggle_extras`, arguments: {} });
      const { id: _, ...notification } = body;
      await post(url, notification, headers);
      assert.equal(await extrasOn(), false);
    });
  });
}

test("an empty allow list blocks every tool, task-backed ones included", async () => {
  const client = await connect(`${gateway.url}/servers/tasks/mcp`);
  assert.deepEqual((await client.listTools()).tools, []);
  await assert.rejects(client.callTool({ name: "slow_report", arguments: {} }), { code: -32602 });
  await client.close();
});

test("applies to 2025 sessions too", async () => {
  const client = await connect(`${gateway.url}/servers/legacy/mcp`, {}, "legacy");
  assert.deepEqual(
    (await client.listTools()).tools.map((tool) => tool.name),
    ["roots_change_count"],
  );
  await assert.rejects(client.callTool({ name: "make_noise", arguments: {} }), { code: -32602 });
  await client.close();
});
