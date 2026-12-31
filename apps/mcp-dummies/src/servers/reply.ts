import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  type CallToolResult,
  type ClientCapabilities,
  type Implementation,
  type ServerContext,
} from "@modelcontextprotocol/server";

export const reply = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
});

/** What this request says about its client. The SDK types the envelope as `{}`. */
export function clientOf(ctx: ServerContext): { info?: Implementation; capabilities?: ClientCapabilities } {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  return {
    info: envelope?.[CLIENT_INFO_META_KEY] as Implementation | undefined,
    capabilities: envelope?.[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined,
  };
}
