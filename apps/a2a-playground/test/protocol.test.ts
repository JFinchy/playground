import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { validateCard } from "../src/a2a/card.js";
import { Conversation } from "../src/conversation.js";
import { startStack, type Stack } from "../src/stack.js";

let stack: Stack;
before(async () => (stack = await startStack({ basePort: 3860 })));
after(async () => stack?.stop());

const talk = () => new Conversation(stack.urls.shopper!);

const rpc = async (url: string, method: string, params: unknown, headers: Record<string, string> = { "a2a-version": "1.0" }) => {
  const response = await fetch(`${url}/a2a`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return (await response.json()) as any;
};
const message = (text: string, extra: Record<string, unknown> = {}) => ({
  messageId: crypto.randomUUID(),
  role: "ROLE_USER",
  parts: [{ text }],
  ...extra,
});

test("every agent publishes a valid card at the well-known URI", async () => {
  for (const [name, skill] of [["shopper", "shop"], ["catalogue", "find-product"], ["checkout", "buy-product"]] as const) {
    const response = await fetch(`${stack.urls[name]}/.well-known/agent-card.json`);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get("etag"), "cards are cacheable");
    const card = (await response.json()) as any;
    assert.deepEqual(validateCard(card), []);
    assert.equal(card.name, name);
    assert.equal(card.supportedInterfaces[0].protocolVersion, "1.0");
    assert.ok(card.skills.some((s: any) => s.id === skill));
  }
});

test("buys through two delegates, asking for input twice on one task", async () => {
  const chat = talk();

  const which = await chat.say("buy a mouse");
  assert.equal(which.state, "input_required");
  assert.match(which.text, /Wireless Mouse/);
  assert.match(which.text, /Gaming Mouse/);

  const confirm = await chat.say("2");
  assert.equal(confirm.taskId, which.taskId);
  assert.equal(confirm.state, "input_required");
  assert.match(confirm.text, /Gaming Mouse.*59\.99/s);

  const done = await chat.say("yes");
  assert.equal(done.taskId, which.taskId);
  assert.equal(done.state, "completed");
  const order = done.artifacts.order as any;
  assert.equal(order.confirmed, true);
  assert.match(order.basketId, /^bsk_/);
  assert.equal(order.total, 59.99);
  assert.equal(order.items[0].quantity, 1);
});

test("streams the task first, then delegates' progress and a chunked receipt", async () => {
  const chat = talk();
  const events: any[] = [];
  const reply = await chat.say("buy 2 keyboards", { onEvent: (event) => events.push(event) });

  assert.equal(reply.state, "input_required", "one match, so no question about which");
  assert.equal(events[0].kind, "task");
  const progress = events.filter((e) => e.kind === "status" && e.state === "working").map((e) => e.text);
  assert.ok(progress.some((t) => t.startsWith("catalogue:")), progress.join("|"));
  assert.ok(progress.some((t) => t.startsWith("checkout:")), progress.join("|"));
  assert.equal(events.at(-1).state, "input_required");

  const finish: any[] = [];
  const done = await chat.say("yes", { onEvent: (event) => finish.push(event) });
  assert.equal(finish[0].kind, "task", "a follow-up stream starts with the Task too");
  const chunks = [...events, ...finish].filter((e) => e.kind === "artifact" && e.name === "receipt");
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.at(-1).append, true);
  assert.equal(chunks.at(-1).lastChunk, true);
  assert.equal((done.artifacts.order as any).items[0].quantity, 2);
});

test("applies a promo code on an extra turn and asks again after a bad one", async () => {
  const chat = talk();
  await chat.say("buy a keyboard");
  const bad = await chat.say("BOGUS99");
  assert.equal(bad.state, "input_required");
  assert.match(bad.text, /not valid/);
  const discounted = await chat.say("SAVE10");
  assert.equal(discounted.state, "input_required");
  assert.match(discounted.text, /80\.55/);
  const done = await chat.say("yes");
  assert.equal((done.artifacts.order as any).total, 80.55);
});

test("asks again for a reply it cannot read, and lets the user decline", async () => {
  const chat = talk();
  await chat.say("buy a mouse");
  assert.equal((await chat.say("the purple one")).state, "input_required");
  await chat.say("gaming");
  assert.equal((await chat.say("hmm")).state, "input_required");
  const declined = await chat.say("no");
  assert.equal(declined.state, "completed");
  assert.equal((declined.artifacts.order as any).confirmed, false);
});

test("asks for another word when nothing matches, and rejects what is not shopping", async () => {
  const chat = talk();
  const none = await chat.say("buy a unicorn");
  assert.equal(none.state, "input_required");
  assert.match(none.text, /Nothing matches/);
  assert.match((await chat.say("monitor")).text, /4K Monitor/);

  const rejected = await talk().say("write me a poem");
  assert.equal(rejected.state, "rejected");
});

test("answers GetTask, ListTasks and a blocking SendMessage", async () => {
  const sent = await rpc(stack.urls.shopper!, "SendMessage", { message: message("buy a mouse") });
  const task = sent.result.task;
  assert.equal(task.status.state, "TASK_STATE_INPUT_REQUIRED", "blocking send returns at an interrupted state");

  const got = await rpc(stack.urls.shopper!, "GetTask", { id: task.id });
  assert.equal(got.result.status.state, "TASK_STATE_INPUT_REQUIRED");
  assert.ok(got.result.history.length >= 1);

  const listed = await rpc(stack.urls.shopper!, "ListTasks", { contextId: task.contextId });
  assert.deepEqual(listed.result.tasks.map((t: any) => t.id), [task.id]);
  await rpc(stack.urls.shopper!, "CancelTask", { id: task.id });
});

test("refuses with the specification's error codes", async () => {
  const url = stack.urls.shopper!;
  const chat = talk();
  const done = await chat.say("write me a poem");

  const toFinished = await rpc(url, "SendMessage", { message: message("yes", { taskId: done.taskId }) });
  assert.equal(toFinished.error.code, -32004);
  assert.equal((await rpc(url, "CancelTask", { id: done.taskId })).error.code, -32002);
  assert.equal((await rpc(url, "SubscribeToTask", { id: done.taskId })).error.code, -32004);
  assert.equal((await rpc(url, "GetTask", { id: "nope" })).error.code, -32001);
  assert.equal((await rpc(url, "CancelTask", { id: "nope" })).error.code, -32001);
  assert.equal((await rpc(url, "SendMessage", { message: message("hi", { taskId: "nope" }) })).error.code, -32001);
  assert.equal((await rpc(url, "GetTask", { id: done.taskId }, {})).error.code, -32009, "no A2A-Version means 0.3");
  const push = await rpc(url, "CreateTaskPushNotificationConfig", { taskId: done.taskId, url: "http://127.0.0.1:1/x" });
  assert.equal(push.error.code, -32003);

  const open = await chat.say("buy a mouse");
  const mismatch = await rpc(url, "SendMessage", { message: message("1", { taskId: open.taskId, contextId: "other" }) });
  assert.equal(mismatch.error.code, -32602);
  await chat.cancel();
});
