/**
 * `demo` runs a scripted conversation and prints its timeline. `chat` lets you type one.
 * Both start the whole stack, so the page on the first port shows the same conversations.
 */
import { createInterface } from "node:readline/promises";
import { Conversation, type ConversationEvent } from "./conversation.js";
import { optionsFromEnv } from "./env.js";
import { startStack, type Stack } from "./stack.js";
import { collectSpans, renderTimeline } from "./timeline.js";

const show = (event: ConversationEvent) => {
  if (event.kind === "status" && event.text) console.log(`    [${event.state}] ${event.text}`);
  if (event.kind === "artifact") console.log(`    <${event.name}> ${JSON.stringify(event.value)}`);
};

async function printTimeline(stack: Stack, chat: Conversation) {
  const { spans, unavailable } = await collectSpans(stack.traceSources, chat.traceId);
  console.log(`\n${renderTimeline(spans)}`);
  if (unavailable.length) console.log(`not included, did not answer: ${unavailable.join(", ")}`);
  console.log(`\n${stack.urls.ui}/conversations/${chat.traceId}`);
}

async function demo(stack: Stack) {
  const chat = new Conversation(stack.urls.shopper!, stack.userTracer);
  for (const line of ["buy a mouse", "2", "SAVE10", "yes"]) {
    console.log(`> ${line}`);
    const reply = await chat.say(line, { onEvent: show });
    if (reply.state === "failed") process.exitCode = 1;
  }
  await printTimeline(stack, chat);
}

async function interactive(stack: Stack) {
  console.log(`Page: ${stack.urls.ui}\nTry "buy a mouse". /cancel cancels the task, /trace prints the timeline, /quit leaves.`);
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
  const chat = new Conversation(stack.urls.shopper!, stack.userTracer);
  const report = (error: Error) => console.log(`    ${error.message}`);
  let turns: Promise<unknown> = Promise.resolve();
  // Ctrl+C ends the loop, so the stack is stopped on the way out.
  lines.on("SIGINT", () => lines.close());
  lines.prompt();
  for await (const line of lines) {
    if (line === "/quit") break;
    if (line === "/cancel") {
      // Not queued behind the turns: it is for the one in flight.
      await chat.cancel().then((state) => console.log(`    [${state}]`), report);
    } else {
      turns = turns
        .then((): unknown => (line === "/trace" ? printTimeline(stack, chat) : line.trim() ? chat.say(line, { onEvent: show }) : undefined))
        .catch(report)
        .then(() => lines.prompt());
    }
  }
  await turns;
}

const command = { demo, chat: interactive }[process.argv[2] ?? "demo"];
if (!command) {
  console.error("usage: cli.ts demo|chat");
  process.exit(2);
}
const stack = await startStack(optionsFromEnv());
try {
  await command(stack);
} finally {
  await stack.stop();
}
