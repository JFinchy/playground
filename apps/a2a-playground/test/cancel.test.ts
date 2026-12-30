import assert from "node:assert/strict";
import { test } from "node:test";
import { Peer } from "../src/a2a/peer.js";
import { Conversation, type ConversationEvent } from "../src/conversation.js";
import { startStack } from "../src/stack.js";
import { collectSpans } from "../src/timeline.js";
import { Tracer } from "../src/trace.js";
import { fakeServer, gatedBrain } from "./helpers.js";
import { hopOf } from "../src/trace.js";

const tasksOf = async (url: string) => {
  const response = await fetch(`${url}/a2a`, {
    method: "POST",
    headers: { "content-type": "application/json", "a2a-version": "1.0" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ListTasks", params: {} }),
  });
  return ((await response.json()) as any).result.tasks as any[];
};

test("cancelling a task that waits for input cancels the delegate's task too", async () => {
  const stack = await startStack({ basePort: 3860 });
  try {
    const chat = new Conversation(stack.urls.shopper!);
    assert.equal((await chat.say("buy a mouse")).state, "input_required");

    assert.equal(await chat.cancel(), "canceled");
    assert.deepEqual((await tasksOf(stack.urls.catalogue!)).map((t) => t.status.state), ["TASK_STATE_CANCELED"]);
    assert.equal((await tasksOf(stack.urls.checkout!)).length, 0);
  } finally {
    await stack.stop();
  }
});

test("cancelling a working task ends its stream and a late result changes nothing", async () => {
  const { brain, release, reached } = gatedBrain("pick");
  const stack = await startStack({ basePort: 3870, brain });
  try {
    const chat = new Conversation(stack.urls.shopper!);
    await chat.say("buy a mouse");

    const events: ConversationEvent[] = [];
    const pending = chat.say("2", { onEvent: (event) => events.push(event) });
    await Promise.race([reached, pending.then((r) => assert.fail(`ended before the step was reached: ${r.text}`))]);

    // A second client can watch the same task: the Task comes first, then what happens next.
    const watcher = await Peer.discover(stack.urls.shopper!, { caller: "watcher", tracer: new Tracer() });
    const watched: string[] = [];
    let subscribed!: () => void;
    const started = new Promise<void>((resolve) => (subscribed = resolve));
    const watching = (async () => {
      for await (const { payload } of watcher.subscribe(chat.taskId!)) {
        watched.push(payload!.$case);
        subscribed();
      }
    })();
    await started;

    assert.equal(await chat.cancel(), "canceled");
    assert.equal((await pending).state, "canceled");
    await watching;
    assert.equal(watched[0], "task");
    assert.ok(watched.includes("statusUpdate"));

    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    for (const url of [stack.urls.shopper!, stack.urls.catalogue!]) {
      assert.deepEqual((await tasksOf(url)).map((t) => t.status.state), ["TASK_STATE_CANCELED"]);
    }
    assert.equal((await tasksOf(stack.urls.checkout!)).length, 0, "nothing was delegated after the cancel");
  } finally {
    release();
    await stack.stop();
  }
});

test("an A2A cancel reaches the MCP call in flight", async () => {
  let hit!: () => void;
  const requested = new Promise<void>((resolve) => (hit = resolve));
  const rest = await fakeServer(3899, () => hit()); // never answers
  const stack = await startStack({ basePort: 3880, restUrl: rest.url });
  try {
    const chat = new Conversation(stack.urls.shopper!);
    const pending = chat.say("buy a mouse");
    await Promise.race([requested, pending.then((r) => assert.fail(`ended before the store was asked: ${r.text}`))]);
    assert.equal(await chat.cancel(), "canceled");
    assert.equal((await pending).state, "canceled");

    await new Promise((resolve) => setTimeout(resolve, 200));
    const { spans } = await collectSpans(stack.traceSources, chat.traceId);
    const search = spans.filter((s) => s.name.endsWith("tools/call search_products"));
    assert.deepEqual(
      search.map((s) => s.attributes["hop.outcome"] ?? s.attributes["gateway.outcome"]),
      ["cancelled", "cancelled"],
      "both the agent's hop and the gateway's",
    );
    for (const span of search) assert.ok(hopOf(span).requestBytes > 0, `${span.name} records what it sent`);
  } finally {
    await stack.stop();
    await rest.stop();
  }
});
