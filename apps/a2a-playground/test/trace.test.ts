import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Conversation } from "../src/conversation.js";
import { startStack, type Stack } from "../src/stack.js";
import { collectSpans, renderTimeline } from "../src/timeline.js";

let stack: Stack;
let chat: Conversation;
before(async () => {
  stack = await startStack({ basePort: 3860 });
  chat = new Conversation(stack.urls.shopper!, stack.userTracer);
  await chat.say("buy a sekrit-word");
  await chat.say("mouse");
  await chat.say("gaming");
  await chat.say("yes");
});
after(async () => stack?.stop());

const merged = () => collectSpans(stack.traceSources, chat.traceId);

test("spans from every agent and the gateway share one trace and link up", async () => {
  const { spans, unavailable } = await merged();
  assert.deepEqual(unavailable, []);
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  for (const span of spans) {
    assert.equal(span.traceId, chat.traceId);
    assert.match(span.spanId, /^[0-9a-f]{16}$/);
    assert.match(span.startTimeUnixNano, /^\d{19}$/);
    assert.ok(span.durationMs >= 0);
    if (span.parentSpanId) assert.ok(byId.has(span.parentSpanId), `${span.name} has a parent in the merge`);
  }
  const who = (s: (typeof spans)[number]) =>
    s.attributes["gateway.upstream"]
      ? `mcp-gateway>${s.attributes["gateway.upstream"]}`
      : `${s.attributes["hop.caller"]}>${s.attributes["hop.callee"]}`;
  const hops = new Set(spans.map(who));
  for (const hop of ["user>shopper", "shopper>catalogue", "shopper>checkout", "catalogue>mcp-gateway", "checkout>mcp-gateway", "mcp-gateway>techstore"]) {
    assert.ok(hops.has(hop), `${hop} in ${[...hops]}`);
  }
  const gatewayCall = spans.find((s) => s.attributes["gateway.upstream"] && s.attributes["gen_ai.tool.name"] === "add_to_cart")!;
  const agentCall = byId.get(gatewayCall.parentSpanId!)!;
  assert.equal(who(agentCall), "checkout>mcp-gateway");
  const delegation = byId.get(agentCall.parentSpanId!)!;
  assert.equal(who(delegation), "shopper>checkout");
  assert.equal(who(byId.get(delegation.parentSpanId!)!), "user>shopper");
});

test("records duration, outcome and sizes per hop, in the gateway's shape", async () => {
  const { spans } = await merged();
  const ours = spans.filter((s) => s.attributes["hop.caller"]);
  const theirs = spans.find((s) => s.attributes["gateway.upstream"])!;
  assert.deepEqual(Object.keys(ours[0]!).filter((k) => k !== "parentSpanId").sort(), Object.keys(theirs).filter((k) => k !== "parentSpanId").sort());
  for (const span of ours) {
    assert.ok(typeof span.attributes["hop.outcome"] === "string", span.name);
    assert.ok((span.attributes["hop.request.size"] as number) >= 0);
    assert.ok((span.attributes["hop.response.size"] as number) > 0, span.name);
  }
  const first = ours.find((s) => s.attributes["hop.caller"] === "user" && s.attributes["hop.method"] === "SendStreamingMessage")!;
  assert.equal(first.attributes["hop.outcome"], "input_required");
  assert.equal(first.attributes["a2a.task.id"], chat.taskId);
  assert.ok((first.attributes["hop.request.size"] as number) > 0);
});

test("never records what was said", async () => {
  const all = [JSON.stringify(await merged())];
  for (const url of stack.traceSources) all.push(await (await fetch(`${url}/metrics`)).text());
  assert.doesNotMatch(all.join(), /sekrit|Gaming Mouse|bsk_/);
});

test("summarises hops at /metrics", async () => {
  const { series } = (await (await fetch(`${stack.urls.ui}/metrics`)).json()) as any;
  const find = series.find((s: any) => s.caller === "shopper" && s.upstream === "catalogue" && s.method === "SendStreamingMessage");
  assert.equal(find.count, 3);
  assert.deepEqual(find.outcomes, { input_required: 2, ok: 1 });
  assert.ok(find.durationMs.p95 >= find.durationMs.p50);
  assert.ok(find.requestBytes > 0 && find.responseBytes > 0);
  assert.ok(series.some((s: any) => s.upstream === "techstore" && s.caller === "mcp-gateway"));
});

test("shows one conversation as a timeline, as text and as a page", async () => {
  const { spans } = await merged();
  const text = renderTimeline(spans);
  const lines = text.split("\n");
  assert.ok(lines.some((l) => /user → shopper\s+SendStreamingMessage/.test(l)), text);
  assert.ok(lines.some((l) => /^\S.*\s{4,}checkout → mcp-gateway\s+tools\/call add_to_cart/.test(l)), text);
  assert.ok(lines.some((l) => /mcp-gateway → techstore/.test(l)), text);

  const index = await (await fetch(`${stack.urls.ui}/`)).text();
  assert.ok(index.includes(`/conversations/${chat.traceId}`));
  const page = await fetch(`${stack.urls.ui}/conversations/${chat.traceId}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /shopper → catalogue/);
  // In a narrow window the table scrolls by itself; the page does not.
  assert.match(html, /<meta name="viewport" content="width=device-width/);
  assert.match(html, /<div class="scroll"><table>/);
  assert.equal((await fetch(`${stack.urls.ui}/conversations/nope`)).status, 404);
});

test("says which trace source it could not reach", async () => {
  const { spans, unavailable } = await collectSpans([...stack.traceSources, "http://127.0.0.1:3898"], chat.traceId);
  assert.deepEqual(unavailable, ["http://127.0.0.1:3898"]);
  assert.ok(spans.length > 0);
});
