import type { StackOptions } from "./stack.js";

export const optionsFromEnv = (env = process.env): StackOptions => ({
  basePort: Number(env.PORT ?? 3850),
  restUrl: env.A2A_REST_URL,
  mcpUrl: env.A2A_MCP_URL,
  skip: env.A2A_SKIP?.split(",").filter(Boolean),
});
