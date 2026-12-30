/** Hostile requests, found by apps/gate-checks. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../src/app.js";
import { buildRag } from "../src/rag.js";
import { listenInRange } from "./listen.js";
import { fakeEmbedder, fakeRepo, tempDir } from "./helpers.js";

let http: Server;
let url: string;

before(async () => {
  const rag = await buildRag({
    root: fakeRepo(),
    products: [],
    embedder: fakeEmbedder(),
    indexPath: join(tempDir(), "index.db"),
  });
  const listening = await listenInRange(createApp(rag));
  http = listening.server;
  url = `http://127.0.0.1:${listening.port}/mcp`;
});
after(() => {
  http.close();
});

const post = async (body: string, headers: Record<string, string> = {}) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body,
  });
  return { status: response.status, text: await response.text() };
};

const call = (args: string) =>
  `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search","arguments":${args}}}`;

test("refuses a page on another site, which the spec requires", async () => {
  const list = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
  for (const origin of ["https://attacker.example", "null"]) {
    assert.equal((await post(list, { origin })).status, 403, origin);
  }
  assert.equal((await post(list, { origin: "http://localhost:5173" })).status, 200);
  assert.equal((await post(list)).status, 200);
});

test("a body it cannot read gets a plain error, not a stack trace", async () => {
  const bodies = {
    malformed: '{"jsonrpc":"2.0",',
    "not an object": '"tools/list"',
  };
  for (const [what, body] of Object.entries(bodies)) {
    const { status, text } = await post(body);
    assert.ok(status >= 400 && status < 500, `${what}: HTTP ${status}`);
    assert.doesNotMatch(text, /node_modules|\bat .+:\d+:\d+/, what);
    assert.equal(JSON.parse(text).jsonrpc, "2.0", what);
  }
});

test("answers 413 to an oversized body every time, not a connection reset", async () => {
  const body = call(`{"query":"${"a".repeat(5 << 20)}"}`);
  for (let i = 0; i < 8; i++) {
    const { status, text } = await post(body);
    assert.equal(status, 413);
    assert.equal(JSON.parse(text).jsonrpc, "2.0");
  }
});

test("deep nesting is the client's mistake, not a server error", async () => {
  const { status } = await post(call(`{"query":${"[".repeat(20_000)}${"]".repeat(20_000)}}`));
  assert.ok(status < 500, `HTTP ${status}`);
});

test("accepts a long query", async () => {
  const { status } = await post(call(`{"query":"${"port ".repeat(40_000)}","mode":"keyword"}`));
  assert.equal(status, 200);
});
