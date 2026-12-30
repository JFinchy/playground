import type { Brain } from "../brain.js";

export interface ToolAgentOptions {
  port: number;
  /** The MCP endpoint that has the store's tools. */
  mcpUrl: string;
  /** What the timeline calls it. */
  mcpName?: string;
  brain?: Brain;
}
