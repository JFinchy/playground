/**
 * The io.modelcontextprotocol/tasks extension, using the SDK's own
 * (experimental) implementation: tasks/get, tasks/update and tasks/cancel.
 * The optional notifications/tasks push is not in SDK 2.6.0 and is not faked.
 */
import { inputRequired, McpServer, ProtocolErrorCode } from "@modelcontextprotocol/server";
import { declaresTasksExtension, InMemoryTaskStore, TasksExtension, type TaskHandle } from "@modelcontextprotocol/server/ext/tasks";
import { z } from "zod";
import { statelessEndpoint } from "../http.js";
import { reply } from "./reply.js";

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

export function tasksEndpoint() {
  const store = new InMemoryTaskStore();

  function create(): McpServer {
    const tasks = new TasksExtension(store, { defaultTtlMs: 60_000, defaultPollIntervalMs: 100 });
    const server = new McpServer({ name: "dummy-tasks", version: "0.1.0" }, { extensions: [tasks] });

    /** Starts `work` in the background and answers with the task handle. */
    async function inBackground(ctx: Parameters<typeof tasks.create>[0], work: (task: TaskHandle) => Promise<void>) {
      const task = await tasks.create(ctx);
      // The writer handle rejects once a task is cancelled or expired.
      work(store.handle(task.taskId)).catch(() => {});
      return task;
    }

    const delay = z.object({ delayMs: z.number().int().min(0).max(30_000).default(500) });
    const report = async ({ delayMs }: z.infer<typeof delay>, ctx: Parameters<typeof tasks.create>[0]) =>
      inBackground(ctx, async (task) => {
        await task.status("writing the report");
        await sleep(delayMs, task.signal);
        if (!task.signal.aborted) await task.complete(reply("report ready"));
      });

    server.registerTool(
      "slow_report",
      { description: "A task if the client can take one, otherwise a slow call.", inputSchema: delay },
      async (args, ctx) => {
        if (declaresTasksExtension(ctx)) return report(args, ctx);
        await sleep(args.delayMs);
        return reply("report ready");
      },
    );
    server.registerTool(
      "required_report",
      { description: "Only runs as a task.", inputSchema: delay },
      report,
    );
    server.registerTool("approval_task", { description: "A task that stops to ask for approval." }, (ctx) =>
      inBackground(ctx, async (task) => {
        const Approval = z.object({ approved: z.boolean() });
        const answers = await task.requireInput({
          approve: inputRequired.elicit({ message: "Approve the deploy?", requestedSchema: Approval }),
        });
        const answer = answers.approve as { action: string; content?: { approved?: boolean } };
        await task.complete(reply(answer.action === "accept" && answer.content?.approved ? "approved" : "rejected"));
      }),
    );
    server.registerTool("doomed_task", { description: "A task that fails with a JSON-RPC error." }, (ctx) =>
      inBackground(ctx, (task) => task.fail({ code: ProtocolErrorCode.InternalError, message: "deliberate task failure" })),
    );

    return server;
  }

  const endpoint = statelessEndpoint(create);
  return {
    handle: endpoint.handle,
    async close() {
      store.close();
      await endpoint.close();
    },
  };
}
