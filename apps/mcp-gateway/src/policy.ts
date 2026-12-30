/**
 * The per-tool allow list. It is applied to the message the gateway parsed, and the
 * upstream is sent that same message re-serialized, so the two cannot read a request
 * differently (a duplicated "name" key, say).
 */
import type { UpstreamConfig } from "./config.js";

export const allows = (upstream: UpstreamConfig, tool: unknown): boolean =>
  upstream.allowTools === undefined || (typeof tool === "string" && upstream.allowTools.includes(tool));

export const isBlockedCall = (upstream: UpstreamConfig, message: any): boolean =>
  message?.method === "tools/call" && !allows(upstream, message.params?.name);

export const blockedMessage = (tool: unknown): string => `Tool not allowed by gateway policy: ${String(tool)}`;

/**
 * Drops blocked tools from any tool list passing by, whichever request it answers
 * (a resumed 2025 stream can replay one). Returns whether the message changed.
 */
export function filterTools(upstream: UpstreamConfig, message: any): boolean {
  const tools = message?.result?.tools;
  if (upstream.allowTools === undefined || !Array.isArray(tools)) return false;
  const allowed = tools.filter((tool) => allows(upstream, tool?.name));
  message.result.tools = allowed;
  return allowed.length !== tools.length;
}
