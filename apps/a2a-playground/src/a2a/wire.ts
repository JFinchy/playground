/** Small builders and readers for A2A 1.0 objects as the SDK types them. */
import { Role, TaskState, type Message, type Part, type StreamResponse } from "@a2a-js/sdk";

export type State =
  | "submitted"
  | "working"
  | "input_required"
  | "auth_required"
  | "completed"
  | "failed"
  | "canceled"
  | "rejected"
  | "unknown";

const STATES: Partial<Record<TaskState, State>> = {
  [TaskState.TASK_STATE_SUBMITTED]: "submitted",
  [TaskState.TASK_STATE_WORKING]: "working",
  [TaskState.TASK_STATE_INPUT_REQUIRED]: "input_required",
  [TaskState.TASK_STATE_AUTH_REQUIRED]: "auth_required",
  [TaskState.TASK_STATE_COMPLETED]: "completed",
  [TaskState.TASK_STATE_FAILED]: "failed",
  [TaskState.TASK_STATE_CANCELED]: "canceled",
  [TaskState.TASK_STATE_REJECTED]: "rejected",
};
export const stateName = (state: TaskState | undefined): State => (state === undefined ? "unknown" : (STATES[state] ?? "unknown"));

/** The states at which a stream for a task ends. */
export const isSettled = (state: State): boolean => ["input_required", "completed", "failed", "canceled", "rejected"].includes(state);

export const textPart = (value: string): Part => ({ content: { $case: "text", value }, mediaType: "text/plain", filename: "", metadata: undefined });
export const dataPart = (value: unknown): Part => ({ content: { $case: "data", value }, mediaType: "application/json", filename: "", metadata: undefined });

export const textOf = (from: { parts: Part[] } | undefined): string =>
  (from?.parts ?? []).flatMap((part) => (part.content?.$case === "text" ? [part.content.value] : [])).join("\n");

export const dataOf = (from: { parts: Part[] } | undefined): any => {
  const part = from?.parts.find((p) => p.content?.$case === "data");
  return part?.content?.$case === "data" ? part.content.value : undefined;
};

export const newMessage = (role: "user" | "agent", parts: Part[], ids: { taskId?: string; contextId?: string } = {}): Message => ({
  messageId: crypto.randomUUID(),
  role: role === "user" ? Role.ROLE_USER : Role.ROLE_AGENT,
  parts,
  taskId: ids.taskId ?? "",
  contextId: ids.contextId ?? "",
  metadata: undefined,
  extensions: [],
  referenceTaskIds: [],
});

/** The task a stream event belongs to, and the state it reports, if it reports one. */
export function readEvent({ payload }: StreamResponse): { taskId?: string; contextId?: string; state?: State } {
  switch (payload?.$case) {
    case "task":
      return { taskId: payload.value.id, contextId: payload.value.contextId, state: stateName(payload.value.status?.state) };
    case "statusUpdate":
      return { taskId: payload.value.taskId, contextId: payload.value.contextId, state: stateName(payload.value.status?.state) };
    case "artifactUpdate":
      return { taskId: payload.value.taskId, contextId: payload.value.contextId };
    default:
      return {};
  }
}
