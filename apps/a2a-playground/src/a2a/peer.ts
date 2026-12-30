/**
 * Calling another agent: discovery, then the official SDK's client. Every exchange is one
 * traced hop, with the traceparent sent on and the bytes counted by a wrapped fetch.
 */
import type { AgentCard, Message, StreamResponse, Task } from "@a2a-js/sdk";
import { ClientFactory, JsonRpcTransportFactory, type Client } from "@a2a-js/sdk/client";
import type { Hop, Outcome, Tracer } from "../trace.js";
import { validateCard } from "./card.js";
import { isSettled, readEvent, stateName, type State } from "./wire.js";

export interface PeerOptions {
  caller: string;
  tracer: Tracer;
  parent?: string;
  traceId?: string;
  /** How long to wait for an answer, or for the next event of a stream. */
  timeoutMs?: number;
}

export interface CallOptions {
  parent?: string;
  traceId?: string;
  signal?: AbortSignal;
}

export class PeerError extends Error {
  constructor(
    readonly outcome: Outcome,
    message: string,
  ) {
    super(message);
    this.name = "PeerError";
  }
}

const outcomeOf = (state: State): Outcome =>
  state === "input_required" || state === "failed" || state === "rejected" ? state : state === "canceled" ? "cancelled" : "ok";

/** fetch reports the useful part (ECONNREFUSED, ...) as a cause. */
const reason = (error: unknown): string => {
  const { message, cause } = error as { message?: string; cause?: { code?: string; message?: string } };
  return cause?.code ?? cause?.message ?? message ?? String(error);
};

function countedFetch(hop: Hop): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("traceparent", hop.traceparent);
    if (typeof init?.body === "string") hop.requestBytes += Buffer.byteLength(init.body);
    const response = await fetch(input, { ...init, headers });
    if (!response.body) return response;
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          hop.responseBytes += chunk.byteLength;
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(counted, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

export class Peer {
  private constructor(
    readonly url: string,
    readonly card: AgentCard,
    private readonly options: PeerOptions,
  ) {}

  get name(): string {
    return this.card.name;
  }

  hasSkill(id: string): boolean {
    return this.card.skills.some((skill) => skill.id === id);
  }

  static async discover(url: string, options: PeerOptions): Promise<Peer> {
    const hop = options.tracer.start({ ...options, callee: new URL(url).host, method: "GetAgentCard", url });
    const fail = (outcome: Outcome, message: string): never => {
      hop.finish(outcome);
      throw new PeerError(outcome, message);
    };
    const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000);
    let status: number;
    let body: string;
    try {
      const response = await countedFetch(hop)(new URL("/.well-known/agent-card.json", url), {
        headers: { "a2a-version": "1.0" },
        signal,
      });
      status = response.status;
      body = await response.text();
    } catch (error) {
      return signal.aborted
        ? fail("timeout", `${url} timeout: no agent card within ${options.timeoutMs ?? 30_000}ms`)
        : fail("unavailable", `${url} is unavailable: ${reason(error)}`);
    }
    if (status !== 200) return fail("bad_card", `bad card from ${url}: HTTP ${status}`);
    let raw: any;
    try {
      raw = JSON.parse(body);
    } catch {
      return fail("bad_card", `bad card from ${url}: not JSON`);
    }
    const problems = validateCard(raw);
    if (problems.length > 0) return fail("bad_card", `bad card from ${url}: ${problems.join("; ")}`);
    const card = raw as AgentCard;
    if (!card.supportedInterfaces.some((i) => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0")) {
      return fail("bad_card", `bad card from ${url}: no JSONRPC 1.0 interface`);
    }
    hop.callee = card.name;
    hop.finish("ok");
    return new Peer(url, card, options);
  }

  private begin(method: string, call: CallOptions, attributes: Record<string, string> = {}): Hop {
    return this.options.tracer.start({
      caller: this.options.caller,
      callee: this.name,
      method,
      url: this.url,
      parent: call.parent ?? this.options.parent,
      traceId: call.traceId ?? this.options.traceId,
      attributes,
    });
  }

  private client(hop: Hop): Promise<Client> {
    const transports = [new JsonRpcTransportFactory({ fetchImpl: countedFetch(hop) })];
    return new ClientFactory({ transports }).createFromAgentCard(this.card);
  }

  private explain(error: unknown, signal: AbortSignal | undefined): PeerError {
    if (error instanceof PeerError) return error;
    if (signal?.aborted) {
      return (signal.reason as Error)?.name === "TimeoutError"
        ? new PeerError("timeout", `${this.name} timeout: ${(signal.reason as Error).message}`)
        : new PeerError("cancelled", `the call to ${this.name} was cancelled`);
    }
    // fetch throws TypeError, for a refused connection and for one cut part way.
    return error instanceof TypeError
      ? new PeerError("unavailable", `${this.name} is unavailable: ${reason(error)}`)
      : new PeerError("rpc_error", `${this.name} answered with an error: ${reason(error)}`);
  }

  private async *watch(
    method: string,
    call: CallOptions,
    open: (client: Client, signal: AbortSignal) => AsyncIterable<StreamResponse>,
    attributes: Record<string, string> = {},
  ): AsyncGenerator<StreamResponse> {
    const hop = this.begin(method, call, attributes);
    const timeoutMs = this.options.timeoutMs ?? 30_000;
    const idle = new AbortController();
    const timedOut = () => idle.abort(new DOMException(`no event for ${timeoutMs}ms`, "TimeoutError"));
    let timer = setTimeout(timedOut, timeoutMs);
    const signal = call.signal ? AbortSignal.any([call.signal, idle.signal]) : idle.signal;
    let state: State = "unknown";
    let failure: PeerError | undefined;
    try {
      for await (const event of open(await this.client(hop), signal)) {
        clearTimeout(timer);
        timer = setTimeout(timedOut, timeoutMs);
        const seen = readEvent(event);
        if (seen.taskId) hop.set({ "a2a.task.id": seen.taskId, "a2a.context.id": seen.contextId ?? "" });
        if (seen.state) hop.set({ "a2a.task.state": (state = seen.state) });
        yield event;
      }
      if (!isSettled(state)) throw new PeerError("incomplete", `${this.name} ended the stream while the task was ${state}`);
    } catch (error) {
      throw (failure = this.explain(error, signal));
    } finally {
      clearTimeout(timer);
      hop.finish(failure?.outcome ?? (isSettled(state) ? outcomeOf(state) : "cancelled"));
    }
  }

  /** SendStreamingMessage. */
  stream(message: Message, call: CallOptions = {}): AsyncGenerator<StreamResponse> {
    return this.watch("SendStreamingMessage", call, (client, signal) =>
      client.sendMessageStream({ tenant: "", message, configuration: undefined, metadata: undefined }, { signal }),
    );
  }

  /** SubscribeToTask: the task as it stands, then what happens to it. */
  subscribe(taskId: string, call: CallOptions = {}): AsyncGenerator<StreamResponse> {
    return this.watch("SubscribeToTask", call, (client, signal) => client.resubscribeTask({ tenant: "", id: taskId }, { signal }), {
      "a2a.task.id": taskId,
    });
  }

  async cancel(taskId: string, call: CallOptions = {}): Promise<Task> {
    const hop = this.begin("CancelTask", call, { "a2a.task.id": taskId });
    const signal = AbortSignal.timeout(this.options.timeoutMs ?? 30_000);
    try {
      const client = await this.client(hop);
      const task = await client.cancelTask({ tenant: "", id: taskId, metadata: undefined }, { signal });
      hop.set({ "a2a.task.state": stateName(task.status?.state), "a2a.context.id": task.contextId });
      hop.finish("ok");
      return task;
    } catch (error) {
      const failure = this.explain(error, signal);
      hop.finish(failure.outcome);
      throw failure;
    }
  }
}
