/**
 * `demo` runs a scripted conversation and prints its timeline. `chat` lets you type one.
 * Both start the whole stack, so the page on the first port shows the same conversations.
 */
import { constants } from "node:os";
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
  const chat = new Conversation(stack.shopperUrl, stack.userTracer);
  for (const line of ["buy a mouse", "2", "SAVE10", "yes"]) {
    console.log(`> ${line}`);
    const state = await chat.say(line, { onEvent: show }).then(
      (reply) => reply.state,
      (error: Error) => void console.log(`    ${error.message}`),
    );
    // The rest of the script answers questions that will not now be asked.
    if (state !== "input_required" && state !== "completed") {
      process.exitCode = 1;
      break;
    }
  }
  await printTimeline(stack, chat);
}

async function interactive(stack: Stack) {
  console.log(`Page: ${stack.urls.ui}\nTry "buy a mouse". /cancel cancels the task, /trace prints the timeline, /quit leaves.`);
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
  const chat = new Conversation(stack.shopperUrl, stack.userTracer);
  const report = (error: Error) => console.log(`    ${error.message}`);
  let turns: Promise<unknown> = Promise.resolve();
  let pending = 0;
  // The input can end with turns still queued: they run, but there is nobody left to prompt.
  let open = true;
  lines.once("close", () => (open = false));
  const prompt = () => void (open && lines.prompt());
  // Ctrl+C ends the loop, so the stack is stopped on the way out.
  lines.on("SIGINT", () => lines.close());
  prompt();
  for await (const line of lines) {
    if (line === "/quit") break;
    if (line === "/cancel") {
      // Not queued behind the turns: it is for the one in flight, whose own stream reports it.
      const reported = pending > 0;
      await chat.cancel().then((state) => void (reported || console.log(`    [${state}]`)), report);
      if (pending === 0) prompt();
    } else {
      pending++;
      turns = turns
        .then((): unknown => (line === "/trace" ? printTimeline(stack, chat) : line.trim() ? chat.say(line, { onEvent: show }) : undefined))
        .catch(report)
        .then(() => {
          pending--;
          prompt();
        });
    }
  }
  // Leaving the loop does not close the interface, which would go on reading and keep us alive.
  lines.close();
  await turns;
}

const command = { demo, chat: interactive }[process.argv[2] ?? "demo"];
if (!command) {
  console.error("usage: cli.ts demo|chat");
  process.exit(2);
}
const stack = await startStack(optionsFromEnv()).catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
// A signal skips the `finally` below, and would leave the servers we spawned running.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => void stack.stop().then(() => process.exit(128 + constants.signals[signal])));
}
try {
  await command(stack);
} finally {
  await stack.stop();
}
