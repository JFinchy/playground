/**
 * Serving an agent. The SDK does the protocol (task store, streams, error codes); this turns
 * its event bus into the few things a scripted agent does in one turn of a task, and makes
 * cancellation reach whatever the turn is waiting on.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { TaskState, type Part, type Task } from "@a2a-js/sdk";
import {
  AgentEvent,
  DefaultRequestHandler,
  InMemoryTaskStore,
  type AgentExecutor,
  type ExecutionEventBus,
  type RequestContext,
  type ServerCallContext,
} from "@a2a-js/sdk/server";
import { agentCardHandler, jsonRpcHandler, UserBuilder } from "@a2a-js/sdk/server/express";
import express from "express";
import { listen, loopbackOnly } from "../http.js";
import { summarise, Tracer } from "../trace.js";
import { agentCard, type Skill } from "./card.js";
import { dataOf, newMessage, textOf, textPart } from "./wire.js";

/** One message to a task, and what the agent can do about it. */
export interface Turn<Memory> {
  text: string;
  data: any;
  followUp: boolean;
  /** Kept between the turns of one task. */
  memory: Partial<Memory>;
  signal: AbortSignal;
  /** traceparent of the hop that delivered this message. */
  parent: string | undefined;
  say(text: string): void;
  artifact(name: string, part: Part, chunk?: { append?: boolean; lastChunk?: boolean }): void;
  ask(question: string): void;
  complete(text?: string): void;
  reject(text: string): void;
  fail(text: string): void;
}

export interface AgentDefinition<Memory> {
  name: string;
  description: string;
  skills: Skill[];
  run(turn: Turn<Memory>): Promise<void>;
  /** Undo or pass on: called once the task is marked canceled. */
  onCancel?(memory: Partial<Memory>, parent: string | undefined): Promise<void>;
}

export interface Agent {
  url: string;
  tracer: Tracer;
  close(): Promise<void>;
}

interface Live<Memory> {
  contextId: string;
  controller: AbortController;
  memory: Partial<Memory>;
}

const headerOf = (context: ServerCallContext): string | undefined =>
  (context.state.get("headers") as Record<string, string> | undefined)?.traceparent;

/** AgentExecutor.cancelTask is not told who asked, so the handler below says. */
const cancelParent = new AsyncLocalStorage<string | undefined>();

class TracedRequestHandler extends DefaultRequestHandler {
  override cancelTask(...args: Parameters<DefaultRequestHandler["cancelTask"]>) {
    return cancelParent.run(headerOf(args[1]), () => super.cancelTask(...args));
  }
}

const status = (state: TaskState, text: string | undefined, ids: { taskId: string; contextId: string }) => ({
  state,
  message: text === undefined ? undefined : newMessage("agent", [textPart(text)], ids),
  timestamp: new Date().toISOString(),
});

function executor<Memory>(definition: AgentDefinition<Memory>): AgentExecutor {
  const tasks = new Map<string, Live<Memory>>();

  return {
    async execute(request: RequestContext, bus: ExecutionEventBus) {
      const { taskId, contextId } = request;
      const ids = { taskId, contextId };
      const live = tasks.get(taskId) ?? { contextId, controller: new AbortController(), memory: {} };
      tasks.set(taskId, live);
      const { signal } = live.controller;
      let settled = false;

      const update = (state: TaskState, text?: string) => {
        if (signal.aborted || settled) return;
        bus.publish(AgentEvent.statusUpdate({ ...ids, status: status(state, text, ids), metadata: undefined }));
      };
      // The first one wins: `run` asking for input must not be followed by the automatic complete.
      const settle = (state: TaskState, text?: string) => {
        if (settled) return;
        update(state, text);
        settled = true;
        if (state !== TaskState.TASK_STATE_INPUT_REQUIRED) tasks.delete(taskId);
      };

      // A stream has to open with the Task, on a follow-up as much as on the first message.
      const task: Task = request.task
        ? { ...request.task, status: status(TaskState.TASK_STATE_WORKING, undefined, ids) }
        : {
            id: taskId,
            contextId,
            status: status(TaskState.TASK_STATE_SUBMITTED, undefined, ids),
            history: [request.userMessage],
            artifacts: [],
            metadata: undefined,
          };
      bus.publish(AgentEvent.task(task));
      if (!request.task) update(TaskState.TASK_STATE_WORKING);

      const turn: Turn<Memory> = {
        text: textOf(request.userMessage),
        data: dataOf(request.userMessage),
        followUp: request.task !== undefined,
        memory: live.memory,
        signal,
        parent: headerOf(request.context),
        say: (text) => update(TaskState.TASK_STATE_WORKING, text),
        artifact(name, part, { append = false, lastChunk = true } = {}) {
          if (signal.aborted || settled) return;
          const artifact = { artifactId: name, name, description: "", parts: [part], metadata: undefined, extensions: [] };
          bus.publish(AgentEvent.artifactUpdate({ ...ids, artifact, append, lastChunk, metadata: undefined }));
        },
        ask: (question) => settle(TaskState.TASK_STATE_INPUT_REQUIRED, question),
        complete: (text) => settle(TaskState.TASK_STATE_COMPLETED, text),
        reject: (text) => settle(TaskState.TASK_STATE_REJECTED, text),
        fail: (text) => settle(TaskState.TASK_STATE_FAILED, text),
      };

      try {
        await definition.run(turn);
        turn.complete();
      } catch (error) {
        turn.fail((error as Error).message);
      }
    },

    async cancelTask(taskId: string, bus: ExecutionEventBus) {
      const live = tasks.get(taskId);
      if (live) {
        tasks.delete(taskId);
        live.controller.abort();
        const ids = { taskId, contextId: live.contextId };
        // Published before anything is awaited, so the turn settling meanwhile cannot close the bus first.
        bus.publish(
          AgentEvent.statusUpdate({ ...ids, status: status(TaskState.TASK_STATE_CANCELED, "Canceled", ids), metadata: undefined }),
        );
        await definition.onCancel?.(live.memory, cancelParent.getStore()).catch((error: Error) => {
          console.error(`[${definition.name}] cancel was not passed on: ${error.message}`);
        });
      }
      bus.finished();
    },
  };
}

export async function hostAgent<Memory>(definition: AgentDefinition<Memory>, port: number, tracer = new Tracer()): Promise<Agent> {
  const url = `http://127.0.0.1:${port}`;
  const card = agentCard({ ...definition, url });
  const handler = new TracedRequestHandler(card, new InMemoryTaskStore(), executor(definition));

  const app = express();
  app.use(loopbackOnly);
  app.use("/.well-known/agent-card.json", agentCardHandler({ agentCardProvider: handler }));
  app.use("/a2a", jsonRpcHandler({ requestHandler: handler, userBuilder: UserBuilder.noAuthentication }));
  app.get("/traces", (req, res) => {
    const spans = tracer.traces({ limit: Number(req.query.limit), traceId: String(req.query.traceId ?? "") });
    res.json({ spans });
  });
  app.get("/metrics", (_req, res) => res.json(summarise(tracer.traces())));

  const listening = await listen(app, port);
  return { url, tracer, close: listening.close };
}
