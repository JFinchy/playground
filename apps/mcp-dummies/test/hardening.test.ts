/** Found by apps/gate-checks. Kept out of the conformance suite, which also runs against gateways. */
import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { listen, type Listening } from "../src/http.js";
import { coreEndpoint } from "../src/servers/core.js";
import { interactiveEndpoint } from "../src/servers/interactive.js";

// Two ports, in the 3310-3349 block this app's tests own.
const PORT = Number(process.env.DUMMY_HARDENING_PORT ?? 3322);
let core: Listening;
let interactive: Listening;

before(async () => {
  core = await listen(coreEndpoint(), PORT);
  interactive = await listen(interactiveEndpoint(), PORT + 1);
});
after(async () => {
  await core.close();
  await interactive.close();
});

async function connect(server: Listening, action?: "decline" | "cancel") {
  const client = new Client(
    { name: "hardening", version: "0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } }, capabilities: { elicitation: { form: {} } } },
  );
  if (action) client.setRequestHandler("elicitation/create", () => ({ action }));
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url)));
  return client;
}

const text = (result: { content: any[] }) => result.content.map((block) => block.text ?? "").join("");

for (const action of ["decline", "cancel"] as const) {
  test(`a ${action}d question is not asked again`, async () => {
    const client = await connect(interactive, action);
    assert.equal(text(await client.callTool({ name: "wizard", arguments: {} })), `nothing ordered: ${action}`);
    await assert.rejects(client.getPrompt({ name: "ask_topic" }), { code: -32602 });
    await assert.rejects(client.readResource({ uri: "secret://vault" }), { code: -32602 });
    await client.close();
  });
}

test("answers 413 to an oversized body every time, not a connection reset", async () => {
  const body = `"${"a".repeat(5 << 20)}"`;
  for (let i = 0; i < 8; i++) {
    const response = await fetch(core.url, { method: "POST", headers: { "content-type": "application/json" }, body });
    assert.equal(response.status, 413);
    await response.text();
  }
});

test("does not reflect a huge argument back", async () => {
  const client = await connect(core);
  const huge = "a".repeat(100_000);
  for (const [name, args] of [
    ["echo", { text: huge }],
    ["update_note", { id: huge, text: "x" }],
    ["update_note", { id: "alpha", text: huge }],
  ] as const) {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, name);
    assert.ok(text(result).length < 1_000, `${name} answered with ${text(result).length} characters`);
  }
  await client.close();
});

test("a path that is not a URL gets a 404 and does not end the process", async () => {
  // `new URL("//", base)` throws; thrown inside the request listener it took every dummy down.
  const status = await new Promise<number>((resolve, reject) => {
    const sent = request({ host: "127.0.0.1", port: PORT, path: "//", timeout: 2_000 }, (res) => resolve(res.resume().statusCode!));
    sent.on("timeout", () => sent.destroy(new Error("no answer"))).on("error", reject).end();
  });
  assert.equal(status, 404);
});

test("a cursor that is not a string is refused without being decoded", async () => {
  // Bytes spelling a well-formed cursor: decoding them would accept it, and would take
  // `{"length": n}` the same way, allocating whatever was asked for.
  const cursor = [...Buffer.from(Buffer.from("offset:1").toString("base64url"), "base64url")];
  const meta = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { name: "raw", version: "0" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  const response = await fetch(core.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/list",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { cursor, _meta: meta } }),
  });
  // The SDK refuses it too, but only after the middleware has had it: the message tells which spoke.
  assert.match(await response.text(), /"code":-32602,"message":"Invalid cursor"/);
});
