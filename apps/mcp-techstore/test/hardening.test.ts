/** Who may talk to the server, and what hostile requests get back. Found by apps/gate-checks. */
import assert from "node:assert/strict";
import { connect as tcpConnect, createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { after, before, test } from "node:test";
import { connect, PORT_BASE, send, spawnServer, startServer, type Server } from "./helpers.js";

const PORT = PORT_BASE;
const BASE = `http://127.0.0.1:${PORT}`;
const URL_ = `${BASE}/mcp`;
const LIST = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
const STACK_TRACE = /node_modules|\bat .+:\d+:\d+|<pre>/;

let server: Server;

before(async () => {
  server = await startServer({ PORT: String(PORT), ALLOWED_ORIGINS: "https://trusted.example, app://host" });
});
after(async () => {
  await server?.stop();
});

const call = (name: string, args: string) =>
  `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"${name}","arguments":${args}}}`;

const external = Object.values(networkInterfaces())
  .flatMap((addresses) => addresses ?? [])
  .find((address) => address.family === "IPv4" && !address.internal)?.address;

test("listens on loopback only", { skip: !external && "no network interface" }, async () => {
  const reached = await new Promise<boolean>((resolve) => {
    const socket = tcpConnect({ host: external!, port: PORT, timeout: 2_000 });
    const done = (ok: boolean) => (socket.destroy(), resolve(ok));
    socket.once("connect", () => done(true)).once("error", () => done(false)).once("timeout", () => done(false));
  });
  assert.equal(reached, false, `reachable on ${external}:${PORT}`);
});

test("HOST chooses the address to listen on", async () => {
  const other = await startServer({ PORT: String(PORT_BASE + 2), HOST: "::1" });
  try {
    assert.equal((await send(`http://[::1]:${PORT_BASE + 2}/mcp`, { body: LIST })).status, 200);
  } finally {
    await other.stop();
  }
});

test("an MCP host that uses localhost still connects", async () => {
  const client = await connect(`http://localhost:${PORT}/mcp`);
  assert.equal((await client.listTools()).tools.length, 12);
  await client.close();
});

test("refuses a page on another site, on every route", async () => {
  for (const origin of ["https://attacker.example", "null", "http://localhost.attacker.example"]) {
    for (const [method, path] of [["POST", "/mcp"], ["OPTIONS", "/mcp"], ["GET", "/trace"], ["DELETE", "/trace"]]) {
      const reply = await send(BASE + path, { method, headers: { origin }, ...(method === "POST" && { body: LIST }) });
      assert.equal(reply.status, 403, `${method} ${path} from ${origin}`);
      assert.equal(reply.headers["access-control-allow-origin"], undefined);
    }
  }
});

test("lets a browser-based host on this machine, or a listed origin, call it", async () => {
  for (const origin of ["http://localhost:8080", "http://127.0.0.1:5173", "https://trusted.example", "app://host"]) {
    const preflight = await send(URL_, {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "mcp-method" },
    });
    assert.equal(preflight.status, 204, origin);
    assert.equal(preflight.headers["access-control-allow-origin"], origin);
    assert.match(String(preflight.headers["access-control-allow-headers"]), /mcp-method/);
    const reply = await send(URL_, { headers: { origin }, body: LIST });
    assert.equal(reply.status, 200, origin);
    assert.equal(reply.headers["access-control-allow-origin"], origin);
  }
});

test("refuses a foreign Host, which is how DNS rebinding arrives", async () => {
  for (const path of ["/mcp", "/trace", "/healthz"]) {
    const reply = await send(BASE + path, { method: "GET", headers: { host: "attacker.example" } });
    assert.equal(reply.status, 403, path);
  }
  assert.equal((await send(URL_, { headers: { host: `localhost:${PORT}` }, body: LIST })).status, 200);
});

test("a body it cannot read gets a JSON-RPC error, not a stack trace", async () => {
  for (const body of ['{"jsonrpc":"2.0","id":1,"method":', '"tools/list"']) {
    const { status, text } = await send(URL_, { body });
    assert.equal(status, 400, body);
    assert.doesNotMatch(text, STACK_TRACE);
    assert.equal(JSON.parse(text).jsonrpc, "2.0");
  }
  const encoded = await send(URL_, { headers: { "content-encoding": "snappy" }, body: LIST });
  assert.equal(encoded.status, 415);
  assert.doesNotMatch(encoded.text, STACK_TRACE);
});

test("answers 413 to an oversized body every time, not a connection reset", async () => {
  const body = call("search_products", `{"query":"${"a".repeat(5 << 20)}"}`);
  for (let i = 0; i < 5; i++) {
    const { status, text } = await send(URL_, { body });
    assert.equal(status, 413);
    assert.equal(JSON.parse(text).jsonrpc, "2.0");
  }
  assert.equal((await send(URL_, { body: LIST })).status, 200);
});

test("lets a 100 KB argument reach the tool", async () => {
  const { status } = await send(URL_, { body: call("view_cart", `{"basket_id":"${"a".repeat(102_400)}"}`) });
  assert.equal(status, 200);
});

test("refuses deep nesting as the client's mistake", async () => {
  const deep = `${"[".repeat(20_000)}${"]".repeat(20_000)}`;
  const { status, text } = await send(URL_, { body: call("search_products", `{"query":${deep}}`) });
  assert.equal(status, 400);
  assert.match(JSON.parse(text).error.message, /nested/i);
});

test("reads JSON only, so no body slips past the size and depth checks", async () => {
  for (const type of ["text/plain", "application/json;;"]) {
    const deep = `${"[".repeat(20_000)}${"]".repeat(20_000)}`;
    const { status, text } = await send(URL_, { headers: { "content-type": type }, body: call("search_products", deep) });
    assert.ok(status === 400 || status === 415, `${type}: HTTP ${status}`);
    assert.doesNotMatch(text, STACK_TRACE);
  }
});

test("does not send a long argument back", async () => {
  const long = "a".repeat(50_000);
  const client = await connect(URL_);
  const basket = (await client.callTool({ name: "create_basket", arguments: {} })).structuredContent as { id: string };
  // Every other argument is valid, so that refusing one cannot hide the echo of another.
  const product_id = "3f9c2a7e-5b1d-4c8a-a6f0-9d2e7b4c1a10";
  const calls: [string, string, Record<string, string>][] = [
    ["view_cart", "basket_id", { basket_id: long }],
    ["show_cart", "basket_id", { basket_id: long }],
    ["clear_cart", "basket_id", { basket_id: long }],
    ["reset_promo", "basket_id", { basket_id: long }],
    ["apply_promo", "basket_id", { basket_id: long, code: "SAVE10" }],
    ["add_to_cart", "basket_id", { basket_id: long, product_id }],
    ["remove_from_cart", "basket_id", { basket_id: long, product_id }],
    ["get_product", "product_id", { product_id: long }],
    ["add_to_cart", "product_id", { basket_id: basket.id, product_id: long }],
    ["remove_from_cart", "product_id", { basket_id: basket.id, product_id: long }],
    ["apply_promo", "code", { basket_id: basket.id, code: long }],
  ];
  for (const [name, property, args] of calls) {
    const result = await client.callTool({ name, arguments: args });
    const size = JSON.stringify(result).length;
    assert.equal(result.isError, true, name);
    assert.ok(size < 2_000, `${name} with a long ${property}: ${size} characters`);
  }
  // 8,000, not 50,000: the URI is mirrored into a header, which Node refuses past 16 KB.
  for (const id of [long.slice(0, 8_000), "nope"]) {
    const reply = await client.readResource({ uri: `techstore://product/${id}` }).then(JSON.stringify, String);
    assert.match(reply, /uuid/, `product resource ${id.slice(0, 8)}: ${reply.slice(0, 200)}`);
    assert.ok(reply.length < 2_000, `product resource: ${reply.length} characters`);
  }
  await client.close();
});

// On macOS a 127.0.0.1 bind succeeds beside a wildcard or ::1 holder, and `localhost`
// then reaches whichever server the client's resolver picks.
for (const [who, address] of [["on 127.0.0.1", "127.0.0.1"], ["on ::1", "::1"], ["on every address", undefined]]) {
  test(`exits non-zero when its port is taken ${who}`, async () => {
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(PORT_BASE + 3, address, resolve));
    const second = spawnServer({ PORT: String(PORT_BASE + 3) });
    try {
      const code = await second.exit(15_000);
      assert.equal(code, 1, second.output());
      assert.match(second.output(), new RegExp(`EADDRINUSE.*${PORT_BASE + 3}`));
      assert.doesNotMatch(second.output(), /MCP TechStore/);
    } finally {
      await second.stop();
      holder.close();
    }
  });
}
