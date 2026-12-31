/** The user's side: one trace for a whole conversation, one task until it stops asking. */
import { Peer } from "./a2a/peer.js";
import { dataOf, newMessage, readEvent, textOf, textPart, type State } from "./a2a/wire.js";
import { newTraceId, Tracer } from "./trace.js";

export type ConversationEvent =
  | { kind: "task"; state: State }
  | { kind: "status"; state: State; text: string }
  | { kind: "artifact"; name: string; value: unknown; append: boolean; lastChunk: boolean };

export interface Reply {
  taskId: string;
  state: State;
  /** What the agent said last. */
  text: string;
  /** By name: a data part's value, or the text, chunks joined. */
  artifacts: Record<string, unknown>;
}

export class Conversation {
  readonly traceId = newTraceId();
  taskId?: string;
  private contextId?: string;
  private state: State = "unknown";
  private artifacts: Record<string, unknown> = {};
  private peer?: Promise<Peer>;
  /** Settles when the turn in flight has been given its task id, or has ended. */
  private named: Promise<void> = Promise.resolve();

  constructor(
    private readonly url: string,
    private readonly tracer = new Tracer(),
    private readonly timeoutMs = 60_000,
  ) {}

  private agent(): Promise<Peer> {
    this.peer ??= Peer.discover(this.url, {
      caller: "user",
      tracer: this.tracer,
      traceId: this.traceId,
      timeoutMs: this.timeoutMs,
    }).catch((error) => {
      this.peer = undefined;
      throw error;
    });
    return this.peer;
  }

  async say(text: string, { onEvent }: { onEvent?: (event: ConversationEvent) => void } = {}): Promise<Reply> {
    const followUp = this.state === "input_required";
    if (!followUp) {
      this.taskId = undefined;
      this.artifacts = {};
    }
    let name!: () => void;
    this.named = new Promise((resolve) => (name = resolve));
    let said = "";
    try {
      const peer = await this.agent();
      const message = newMessage("user", [textPart(text)], { taskId: this.taskId, contextId: this.contextId });
      for await (const event of peer.stream(message)) {
        const seen = readEvent(event);
        if (seen.taskId) {
          this.taskId = seen.taskId;
          this.contextId = seen.contextId;
          name();
        }
        this.state = seen.state ?? this.state;
        const { payload } = event;
        if (payload?.$case === "task") onEvent?.({ kind: "task", state: this.state });
        if (payload?.$case === "statusUpdate") {
          said = textOf(payload.value.status?.message);
          onEvent?.({ kind: "status", state: this.state, text: said });
        }
        if (payload?.$case === "artifactUpdate" && payload.value.artifact) {
          const { artifact, append, lastChunk } = payload.value;
          const value = dataOf(artifact) ?? textOf(artifact);
          this.artifacts[artifact.name] = append && typeof value === "string" ? `${this.artifacts[artifact.name] ?? ""}${value}` : value;
          onEvent?.({ kind: "artifact", name: artifact.name, value, append, lastChunk });
        }
      }
    } finally {
      name();
    }
    return { taskId: this.taskId!, state: this.state, text: said, artifacts: { ...this.artifacts } };
  }

  async cancel(): Promise<State> {
    await this.named;
    if (!this.taskId) throw new Error("There is no task to cancel");
    const peer = await this.agent();
    await peer.cancel(this.taskId);
    return (this.state = "canceled");
  }
}
