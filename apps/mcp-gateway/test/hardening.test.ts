/** Hostile requests and unhelpful upstreams, found by apps/gate-checks. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startGateway, type Gateway } from "../src/server.js";
import { fakeUpstream, modern, post } from "./helpers.js";

const ERROR_PAGE = "<pre>PayloadTooLargeError<br> at readStream (/srv/app/node_modules/raw-body/index.js:163:17)</pre>";
const SESSION_GONE = '{"jsonrpc":"2.0","error":{"code":-32000,"message":"Session not found"},"id":null}';

let upstream: Awaited<ReturnType<typeof fakeUpstream>>;
let gateway: Gateway;

before(async () => {
  upstream = await fakeUpstream(3595, (req, res, body) => {
    const { id, method } = JSON.parse(body);
    if (req.headers["mcp-session-id"] === "gone") {
      return void res.writeHead(404, { "content-type": "application/json" }).end(SESSION_GONE);
    }
    if (method === "tools/call") {
      return void res.writeHead(413, { "content-type": "text/html" }).end(ERROR_PAGE);
    }
    const result = { resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, tools: [] };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  gateway = await startGateway({ upstreams: [{ name: "up", url: upstream.url }] }, { port: 3575 });
});
after(async () => {
  await gateway.close();
  await upstream.stop();
});

const ROUTES = [
  { path: "/mcp", tool: "up__big" },
  { path: "/servers/up/mcp", tool: "big" },
];

test("the request after a refused body still gets an answer", async () => {
  const url = `${gateway.url}/mcp`;
  const { body, headers } = modern("tools/list");
  for (let i = 0; i < 3; i++) {
    assert.equal((await post(url, `"${"a".repeat(5 << 20)}"`)).status, 413);
    assert.equal((await post(url, body, headers)).status, 200);
    assert.equal((await post(url, '"tools/list"')).status, 400);
  }
});

test("refuses deep nesting itself instead of blaming the upstream", async () => {
  const deep = `${"[".repeat(20_000)}${"]".repeat(20_000)}`;
  for (const { path, tool } of ROUTES) {
    upstream.seen.length = 0;
    const { headers } = modern("tools/call", { name: tool });
    const body = JSON.stringify(modern("tools/call", { name: tool, arguments: { x: 0 } }).body).replace('"x":0', `"x":${deep}`);
    const response = await post(gateway.url + path, body, headers);
    assert.equal(response.status, 400, path);
    assert.match(response.message.error.message, /nested/i, path);
    assert.equal(upstream.seen.length, 0, path);
  }
});

test("does not relay an upstream's error page", async () => {
  for (const { path, tool } of ROUTES) {
    const { body, headers } = modern("tools/call", { name: tool, arguments: {} });
    const response = await post(gateway.url + path, body, headers);
    assert.doesNotMatch(response.text, /node_modules|readStream|<pre>/, path);
    assert.match(response.message.error.message, /"up" answered HTTP 413/, path);
  }
});

test("still relays an upstream's JSON-RPC error as it is", async () => {
  const { body, headers } = modern("tools/list");
  const response = await post(`${gateway.url}/servers/up/mcp`, body, { ...headers, "mcp-session-id": "gone" });
  assert.equal(response.status, 404);
  assert.equal(response.text, SESSION_GONE);
});

test("does not reflect a huge method back", async () => {
  const method = "a".repeat(100_000);
  const { body, headers } = modern(method);
  const response = await post(`${gateway.url}/mcp`, body, { ...headers, "mcp-method": "a" });
  assert.ok(response.text.length < 2_000, `${response.text.length} characters`);
  const unknown = await post(`${gateway.url}/mcp`, modern("x").body, { ...headers, "mcp-method": "x" });
  assert.ok(unknown.text.length < 2_000);
});
