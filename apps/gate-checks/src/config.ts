/** Ports, budgets and paths shared by the stack and the checks. */
import { fileURLToPath } from "node:url";

/** The checks own base..base+9. Everything is loopback and started by them. */
const BASE = Number(process.env.GATE_CHECKS_PORT ?? 3560);

export const PORTS = {
  /** core, interactive, tasks, apps, legacy: base..base+4. */
  dummies: BASE,
  rag: BASE + 5,
  techstore: BASE + 6,
  backend: BASE + 7,
  gateway: BASE + 8,
  redactingGateway: BASE + 9,
} as const;

/**
 * The largest response a check accepts, in gate's estimate of tokens (bytes / 4).
 * 10,000 is where Claude Code starts warning about an MCP tool's output.
 */
export const BUDGET_TOKENS = 10_000;

export const appDir = (app: string): string => fileURLToPath(new URL(`../../${app}/`, import.meta.url));
export const selfDir = fileURLToPath(new URL("../", import.meta.url));

export const url = (port: number, path = "/mcp"): string => `http://127.0.0.1:${port}${path}`;
