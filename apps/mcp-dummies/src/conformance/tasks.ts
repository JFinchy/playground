import assert from "node:assert/strict";
import { TASKS_EXTENSION_ID, TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { okText, rejectsWithCode, textOf, type Check, type CheckContext } from "./harness.js";

const check = (id: string, capability: string, run: Check["run"], proxy?: string): Check => ({
  id: `tasks.${id}`,
  server: "tasks",
  capability,
  run,
  proxy,
});

const ROUTING =
  "A taskId does not name its server, so an aggregating gateway has to remember which upstream minted it and route tasks/* there.";

async function tasksClient(t: CheckContext) {
  const tasks = new TasksClientExtension();
  const client = await t.connect({ extensions: [tasks], capabilities: { elicitation: { form: {} } } });
  const start = async (name: string, args: Record<string, unknown> = {}) => {
    const outcome = await tasks.callTool({ name: name, arguments: args });
    assert.equal(outcome.kind, "task", `${name} answered without a task`);
    return (outcome as Extract<typeof outcome, { kind: "task" }>).task;
  };
  return { client, tasks, start };
}

export const tasksChecks: Check[] = [
  check(
    "discover",
    `${TASKS_EXTENSION_ID} advertised`,
    async (t) => {
      const client = await t.connect();
      assert.ok(client.getServerCapabilities()?.extensions?.[TASKS_EXTENSION_ID], "extension not advertised");
    },
    "The gateway must advertise the extension itself, and only if it can route tasks/*.",
  ),
  check(
    "poll",
    "CreateTaskResult and tasks/get to completion",
    async (t) => {
      const { tasks, start } = await tasksClient(t);
      const task = await start("slow_report", { delayMs: 200 });
      assert.equal(task.status, "working");
      const done = await tasks.waitFor(task.taskId, { pollIntervalMs: 25 });
      assert.equal(done.status, "completed");
      assert.equal(done.status === "completed" && textOf(done.result as never), "report ready");
    },
    ROUTING,
  ),
  check(
    "input",
    "input_required task and tasks/update",
    async (t) => {
      const { tasks, start } = await tasksClient(t);
      const task = await start("approval_task");
      const done = await tasks.waitFor(task.taskId, {
        pollIntervalMs: 25,
        onUpdate: async (snapshot) => {
          if (snapshot.status !== "input_required") return;
          assert.ok(snapshot.inputRequests.approve, "no approve request");
          await tasks.update(task.taskId, { approve: { action: "accept", content: { approved: true } } });
        },
      });
      assert.equal(done.status, "completed");
      assert.equal(done.status === "completed" && textOf(done.result as never), "approved");
    },
    ROUTING,
  ),
  check(
    "failed",
    "failed task carrying a JSON-RPC error",
    async (t) => {
      const { tasks, start } = await tasksClient(t);
      const done = await tasks.waitFor((await start("doomed_task")).taskId, { pollIntervalMs: 25 });
      assert.equal(done.status, "failed");
      assert.equal(done.status === "failed" && done.error.code, -32603);
    },
    ROUTING,
  ),
  check(
    "cancel",
    "tasks/cancel",
    async (t) => {
      const { tasks, start } = await tasksClient(t);
      const task = await start("slow_report", { delayMs: 8_000 });
      await tasks.cancel(task.taskId);
      assert.equal((await tasks.waitFor(task.taskId, { pollIntervalMs: 25 })).status, "cancelled");
    },
    ROUTING,
  ),
  check("unknown-id", "unknown taskId error (-32602)", async (t) => {
    const { tasks, start } = await tasksClient(t);
    await tasks.get((await start("slow_report", { delayMs: 50 })).taskId);
    await rejectsWithCode(tasks.get("no-such-task"), -32602);
  }),
  check(
    "not-declared",
    "no task for a client that did not declare the extension",
    async (t) => {
      const client = await t.connect();
      assert.ok(client.getServerCapabilities()?.extensions?.[TASKS_EXTENSION_ID], "extension not advertised");
      // slow_report falls back to an ordinary result; required_report has no fallback.
      assert.equal(okText(await client.callTool({ name: "slow_report", arguments: { delayMs: 10 } })), "report ready");
      await rejectsWithCode(client.callTool({ name: "required_report", arguments: {} }), -32021);
    },
    "A gateway that declares the extension upstream on behalf of a client that did not would hand that client a task handle it cannot use.",
  ),
];
