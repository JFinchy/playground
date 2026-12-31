/** Requests and upstream failures that used to take the whole gateway down. */
import assert from "node:assert/strict";
import { request } from "node:http";
import { before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Gateway } from "../src/server.js";
import { fakeUpstream, META, modern, post, startTestGateway } from "./helpers.js";

/** More than the socket buffers hold, so a reply is still being written when the upstream drops. */
const BIG = 8 * 1024 * 1024;

let gateway: Gateway;

// The test runner can pin a late exception on the hook that started the server, leaving the test green.
const crashes: string[] = [];
process.on("uncaughtExceptionMonitor", (error) => crashes.push(error.message));

before(async () => {
  const upstream = await fakeUpstream(3591, (_req, res, body) => {
    const { id, method, params } = JSON.parse(body);
    const reply = (result: unknown) => JSON.stringify({ jsonrpc: "2.0", id, result });
    if (method === "tools/call" && params.name === "big") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${reply({ resultType: "complete", content: [{ type: "text", text: "y".repeat(BIG) }] })}\n\n`);
      return void setTimeout(() => res.destroy(), 300);
    }
    const result = { resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, content: [], tools: [] };
    res.writeHead(200, { "content-type": "application/json" }).end(reply(result));
  });
  gateway = await startTestGateway({ upstreams: [{ name: "up", url: upstream.url }] }, { port: 3585 });
});

test("a traceparent that is not a string is ignored, and the call is still traced", async () => {
  const url = `${gateway.url}/mcp`;
  const { body, headers } = modern("tools/call", { name: "up__x", arguments: {} });
  assert.equal((await post(url, body, headers)).status, 200);
  const hostile = { ...body, params: { ...body.params, _meta: { ...META, traceparent: { toString: 1 } } } };
  assert.equal((await post(url, hostile, headers)).status, 200);
  await sleep(100);
  const { spans } = (await (await fetch(`${gateway.url}/traces`)).json()) as { spans: { name: string }[] };
  assert.equal(spans.filter((span) => span.name === "tools/call x").length, 2);
});

test("an upstream that drops while a large reply is still being read does not crash the gateway", async () => {
  const { body, headers } = modern("tools/call", { name: "up__big", arguments: {} });
  const text = await new Promise<string>((resolve, reject) => {
    const call = request(`${gateway.url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    });
    call.on("error", reject);
    call.on("response", async (res) => {
      // Not reading until the upstream has gone.
      await sleep(800);
      let received = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (received += chunk));
      res.on("end", () => resolve(received));
      res.on("error", reject);
    });
    call.end(JSON.stringify(body));
  });
  assert.ok(text.length > BIG, `only ${text.length} characters arrived`);
  assert.doesNotMatch(text, /"error"/);
  await sleep(100);
  assert.deepEqual(crashes, []);
});

test("a cursor that is not a string is refused without being decoded", async () => {
  // Bytes spelling a well-formed cursor: decoding them would accept it.
  const cursor = [...Buffer.from(JSON.stringify({ m: "tools/list", c: { up: "next" } }))];
  const { body, headers } = modern("tools/list", { cursor });
  const response = await post(`${gateway.url}/mcp`, body, headers);
  assert.equal(response.message.error?.code, -32602);
});
