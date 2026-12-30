import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { after, before, test } from "node:test";
import { startGateway, type Gateway } from "../src/server.js";
import { connect, fakeUpstream } from "./helpers.js";

let upstream: Awaited<ReturnType<typeof fakeUpstream>>;
let gateway: Gateway;
let stream: ServerResponse | undefined;

before(async () => {
  upstream = await fakeUpstream(3582, (_req, res, body) => {
    const { id, method, params } = JSON.parse(body);
    if (method === "subscriptions/listen") {
      stream = res.writeHead(200, { "content-type": "text/event-stream" });
      const ack = { jsonrpc: "2.0", method: "notifications/subscriptions/acknowledged", params: { notifications: params.notifications } };
      stream.write(`event: message\ndata: ${JSON.stringify(ack)}\n\n`);
      return;
    }
    const result = { resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: { listChanged: true } }, ttlMs: 0, cacheScope: "private" };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  gateway = await startGateway({ upstreams: [{ name: "flaky", url: upstream.url }] }, { port: 3560 });
});
after(async () => {
  await gateway.close();
  await upstream.stop();
});

test("cuts the client's stream when an upstream stream breaks, so it listens again", { timeout: 5_000 }, async () => {
  const client = await connect(`${gateway.url}/mcp`);
  const subscription = await client.listen({ toolsListChanged: true });
  stream!.destroy();
  // "remote" is how the SDK reports a stream that ended without a result.
  assert.equal(await subscription.closed, "remote");
  await client.close();
});
