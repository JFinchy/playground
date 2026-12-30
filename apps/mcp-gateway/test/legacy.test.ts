/**
 * What the legacy dummy does not do: a 2025 server that elicits on the call's own
 * stream, pings first, and has no GET stream (405).
 */
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { after, before, test } from "node:test";
import { startGateway, type Gateway } from "../src/server.js";
import { connect, fakeUpstream } from "./helpers.js";

let upstream: Awaited<ReturnType<typeof fakeUpstream>>;
let gateway: Gateway;
const answers: any[] = [];

before(async () => {
  let call: { res: ServerResponse; id: unknown } | undefined;
  const event = (res: ServerResponse, message: object) =>
    res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", ...message })}\n\n`);

  upstream = await fakeUpstream(3583, (req, res, body) => {
    if (req.method !== "POST") return void res.writeHead(req.method === "GET" ? 405 : 200).end();
    const message = JSON.parse(body);
    const json = (result: object) =>
      res
        .writeHead(200, { "content-type": "application/json", "mcp-session-id": "s1" })
        .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));

    if (message.method === "initialize") {
      return void json({ protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "old", version: "1" } });
    }
    if (message.method === "tools/call") {
      call = { res: res.writeHead(200, { "content-type": "text/event-stream" }), id: message.id };
      event(call.res, { id: "ping-1", method: "ping" });
      const requestedSchema = { type: "object", properties: { name: { type: "string" } } };
      event(call.res, { id: "ask-1", method: "elicitation/create", params: { message: "Who?", requestedSchema } });
      return;
    }
    // Anything else is a notification, a response to one of our questions, or a modern probe.
    if (message.method) return void res.writeHead(message.id === undefined ? 202 : 400).end();
    res.writeHead(202).end();
    answers.push(message);
    if (message.id === "ask-1") {
      event(call!.res, { id: call!.id, result: { content: [{ type: "text", text: `hello ${message.result.content.name}` }] } });
      call!.res.end();
    }
  });
  gateway = await startGateway({ upstreams: [{ name: "old", url: upstream.url }] }, { port: 3570 });
});
after(async () => {
  await gateway.close();
  await upstream.stop();
});

test("turns a 2025 elicitation into input_required, and answers its ping", { timeout: 5_000 }, async () => {
  const client = await connect(`${gateway.url}/mcp`, { capabilities: { elicitation: { form: {} } } }, "modern", (c) =>
    c.setRequestHandler("elicitation/create", () => ({ action: "accept", content: { name: "Ada" } })),
  );
  const result = await client.callTool({ name: "old__greet", arguments: {} });
  assert.deepEqual(result.content, [{ type: "text", text: "hello Ada" }]);
  assert.deepEqual(
    answers.map((answer) => answer.id),
    ["ping-1", "ask-1"],
  );
  await client.close();
});
