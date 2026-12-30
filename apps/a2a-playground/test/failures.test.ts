import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { validateCard } from "../src/a2a/card.js";
import { startShopper } from "../src/agents/shopper.js";
import { Conversation } from "../src/conversation.js";
import { startStack, type Stack } from "../src/stack.js";
import { card, fakeServer, json } from "./helpers.js";

let stack: Stack;
before(async () => (stack = await startStack({ basePort: 3860 })));
after(async () => stack?.stop());

/** A shopper wired to whatever peers a test invents, and what it did when asked for a mouse. */
async function shopWith(peers: string[], timeoutMs?: number) {
  const shopper = await startShopper({ port: 3890, peers, timeoutMs });
  try {
    const reply = await new Conversation(shopper.url).say("buy a mouse");
    return { ...reply, outcomes: shopper.tracer.traces().map((s) => s.attributes["hop.outcome"]) };
  } finally {
    await shopper.close();
    // The next case reuses this port: let fetch drop its kept-alive socket first.
    await new Promise((done) => setTimeout(done, 100));
  }
}

test("names the agent that is down", async () => {
  const reply = await shopWith(["http://127.0.0.1:3898"]);
  assert.equal(reply.state, "failed");
  assert.match(reply.text, /127\.0\.0\.1:3898/);
  assert.match(reply.text, /unavailable/);
  assert.ok(reply.outcomes.includes("unavailable"));
});

test("fails cleanly when the checkout agent is down after the catalogue answered", async () => {
  const reply = await shopWith([stack.urls.catalogue!, "http://127.0.0.1:3898"]);
  assert.equal(reply.state, "input_required", "the catalogue is still usable");
  const shopper = await startShopper({ port: 3891, peers: [stack.urls.catalogue!, "http://127.0.0.1:3898"] });
  try {
    const chat = new Conversation(shopper.url);
    await chat.say("buy a keyboard").then((r) => {
      assert.equal(r.state, "failed");
      assert.match(r.text, /buy-product/);
      assert.match(r.text, /3898.*unavailable/);
    });
  } finally {
    await shopper.close();
  }
});

for (const [title, respond, reason] of [
  ["is not JSON", (res: any) => res.writeHead(200).end("<html>"), /not JSON/],
  ["is a 404", (res: any) => json(res, 404, {}), /404/],
  ["lacks required fields", (res: any) => json(res, 200, { name: "catalogue" }), /description/],
  [
    "offers no interface we speak",
    (res: any) =>
      json(res, 200, card("http://127.0.0.1:3892", { supportedInterfaces: [{ url: "http://127.0.0.1:3892", protocolBinding: "GRPC", protocolVersion: "1.0" }] })),
    /JSONRPC 1\.0/,
  ],
] as const) {
  test(`reports a bad card that ${title}`, async () => {
    const peer = await fakeServer(3892, (_req, res) => void respond(res));
    try {
      const reply = await shopWith([peer.url]);
      assert.equal(reply.state, "failed");
      assert.match(reply.text, /bad card/);
      assert.match(reply.text, reason);
      assert.ok(reply.outcomes.includes("bad_card"));
    } finally {
      await peer.stop();
    }
  });
}

test("validateCard lists every problem", () => {
  assert.deepEqual(validateCard(card("http://x")), []);
  assert.ok(validateCard(null).length > 0);
  const problems = validateCard(card("http://x", { version: "", skills: [{ id: "a" }], supportedInterfaces: [{ url: "file:///etc", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] }));
  assert.match(problems.join("\n"), /version/);
  assert.match(problems.join("\n"), /skills\[0\]\.description/);
  assert.match(problems.join("\n"), /supportedInterfaces\[0\]\.url/);
});

/** A catalogue with a good card whose stream starts and then does `then`. */
const brokenStream = (then: "drops" | "hangs") =>
  fakeServer(3893, (req, res, body) => {
    if (req.method === "GET") return void json(res, 200, card("http://127.0.0.1:3893"));
    const { id } = JSON.parse(body);
    res.writeHead(200, { "content-type": "text/event-stream" });
    const task = { id: "t1", contextId: "c1", status: { state: "TASK_STATE_WORKING" } };
    res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id, result: { task } })}\n\n`);
    if (then === "drops") setTimeout(() => res.destroy(), 20);
  });

test("fails when a delegate drops the stream part way", async () => {
  const peer = await brokenStream("drops");
  try {
    const reply = await shopWith([peer.url]);
    assert.equal(reply.state, "failed");
    assert.match(reply.text, /catalogue/);
    assert.ok(reply.outcomes.some((o) => o === "unavailable" || o === "incomplete"), String(reply.outcomes));
  } finally {
    await peer.stop();
  }
});

test("gives up on a delegate that goes quiet", async () => {
  const peer = await brokenStream("hangs");
  try {
    const reply = await shopWith([peer.url], 300);
    assert.equal(reply.state, "failed");
    assert.match(reply.text, /timeout/);
    assert.ok(reply.outcomes.includes("timeout"));
  } finally {
    await peer.stop();
  }
});

test("fails the task, not the agent, when MCP is down", async () => {
  const broken = await startStack({ basePort: 3880, mcpUrl: "http://127.0.0.1:3898/mcp" });
  try {
    const chat = new Conversation(broken.urls.shopper!);
    const reply = await chat.say("buy a mouse");
    assert.equal(reply.state, "failed");
    assert.match(reply.text, /catalogue.*MCP/s);
    assert.equal((await new Conversation(broken.urls.shopper!).say("write a poem")).state, "rejected");
  } finally {
    await broken.stop();
  }
});

test("refuses a foreign Host or Origin", async () => {
  const { request } = await import("node:http");
  const status = (url: string, headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) =>
      request(url, { headers }, (res) => (res.resume(), resolve(res.statusCode!))).on("error", reject).end(),
    );
  for (const url of [`${stack.urls.shopper}/traces`, `${stack.urls.ui}/traces`]) {
    assert.equal(await status(url, { host: "evil.example" }), 403);
    assert.equal(await status(url, { origin: "https://evil.example" }), 403);
    assert.equal(await status(url, {}), 200);
  }
});
