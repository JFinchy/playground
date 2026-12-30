import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import type { GatewayConfig } from "../src/config.js";
import { startGateway, type Gateway } from "../src/server.js";
import { fakeUpstream, META, modern, post } from "./helpers.js";

let upstream: Awaited<ReturnType<typeof fakeUpstream>>;
let gateway: Gateway;

before(async () => {
  upstream = await fakeUpstream(3580, (_req, res, body) => {
    const { id } = JSON.parse(body);
    const result = { resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, tools: [] };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  gateway = await startGateway({ upstreams: [{ name: "spy", url: upstream.url }] }, { port: 3520 });
});
after(async () => {
  await gateway.close();
  await upstream.stop();
});

const paths = ["/mcp", "/servers/spy/mcp"];

test("refuses a foreign Origin and accepts a loopback one", async () => {
  const { body, headers } = modern("tools/list");
  for (const path of paths) {
    const url = gateway.url + path;
    assert.equal((await post(url, body, { ...headers, origin: "https://attacker.example" })).status, 403, path);
    assert.equal((await post(url, body, { ...headers, origin: "null" })).status, 403, path);
    assert.equal((await post(url, body, { ...headers, origin: "http://localhost:5173" })).status, 200, path);
  }
});

test("refuses a foreign Host, which is how DNS rebinding reaches GET /traces", async () => {
  const status = await new Promise<number>((resolve) => {
    request({ host: "127.0.0.1", port: gateway.port, path: "/traces", headers: { host: "attacker.example" } }, (res) =>
      resolve(res.statusCode!),
    ).end();
  });
  assert.equal(status, 403);
});

test("does not forward client credentials to an upstream, on either route", async () => {
  const secrets = {
    authorization: "Bearer client-secret",
    cookie: "session=client-secret",
    "proxy-authorization": "Basic client-secret",
    "x-api-key": "client-secret",
    origin: "http://localhost:5173",
  };
  for (const path of paths) {
    upstream.seen.length = 0;
    const { body, headers } = modern("tools/list");
    await post(gateway.url + path, body, { ...headers, ...secrets });
    assert.ok(upstream.seen.length > 0, `${path} never reached the upstream`);
    for (const { headers: received } of upstream.seen) {
      for (const name of Object.keys(secrets)) assert.equal(received[name], undefined, `${path} forwarded ${name}`);
    }
  }
});

test("forwards the client's envelope, so the upstream sees who is really asking", async () => {
  upstream.seen.length = 0;
  const { body, headers } = modern("tools/list");
  await post(`${gateway.url}/mcp`, body, headers);
  const listed = upstream.seen.map((s) => JSON.parse(s.body)).find((m) => m.method === "tools/list");
  assert.deepEqual(listed.params._meta, META);
});

test("accepts only JSON, and tells the upstream exactly that", async () => {
  for (const path of paths) {
    const { body, headers } = modern("tools/list");
    for (const type of ["text/plain", "application/x-www-form-urlencoded"]) {
      upstream.seen.length = 0;
      assert.equal((await post(gateway.url + path, body, { ...headers, "content-type": type })).status, 415, path);
      assert.equal(upstream.seen.length, 0);
    }
    // The body is re-serialized as UTF-8, so no other charset may be claimed for it.
    upstream.seen.length = 0;
    await post(gateway.url + path, body, { ...headers, "content-type": "application/json; charset=utf-16le" });
    for (const seen of upstream.seen) assert.equal(seen.headers["content-type"], "application/json", path);
  }
});

test("refuses bad configuration instead of failing open", async () => {
  const url = upstream.url;
  const good = [{ name: "a", url }];
  const bad: object[] = [
    { upstreams: [{ name: "a__b", url }] },
    { upstreams: [...good, ...good] },
    { upstreams: [{ name: "a", url, allowTools: "echo" }] },
    { upstreams: [{ name: "a", url, allowedTools: [] }] },
    { upstreams: [{ name: "a", url: "http://user:pass@127.0.0.1:1/mcp" }] },
    { upstreams: good, allowedOrigins: "https://trusted.example" },
    { upstreams: good, listTimeoutMs: "5" },
    { upstreams: good, maxTraces: -1 },
  ];
  for (const config of bad) {
    // Closed if it starts after all, so that a failure reports instead of hanging the run.
    const start = startGateway(config as GatewayConfig, { port: 3521 }).then((started) => started.close());
    await assert.rejects(start, /Invalid gateway configuration/, JSON.stringify(config));
  }
});
