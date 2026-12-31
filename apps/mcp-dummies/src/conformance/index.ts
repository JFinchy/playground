/**
 * One check per MCP capability, runnable against any URL.
 *
 *   await runConformance({ url: "http://localhost:9000/mcp" })   // one endpoint for everything
 *   await runConformance({ urls: { core: "...", legacy: "..." } })
 */
import { appsChecks } from "./apps.js";
import { coreChecks } from "./core.js";
import { runCheck, SERVER_NAMES, type Check, type CheckResult, type ServerName } from "./harness.js";
import { interactiveChecks } from "./interactive.js";
import { legacyChecks } from "./legacy.js";
import { tasksChecks } from "./tasks.js";

export { SERVER_NAMES, type Check, type CheckResult, type ServerName } from "./harness.js";

export const CHECKS: Check[] = [...coreChecks, ...interactiveChecks, ...tasksChecks, ...appsChecks, ...legacyChecks];

export const DEFAULT_PORTS: Record<ServerName, number> = {
  core: 3300,
  interactive: 3301,
  tasks: 3302,
  apps: 3303,
  legacy: 3304,
};

export interface ConformanceOptions {
  /** One URL serving every server's tools, resources and prompts. */
  url?: string;
  /** Per-server URLs; these win over `url`. */
  urls?: Partial<Record<ServerName, string>>;
  /** Run only these servers' checks. Default: all. */
  servers?: readonly ServerName[];
}

export function urlFor(server: ServerName, options: ConformanceOptions = {}): string {
  return options.urls?.[server] ?? options.url ?? `http://127.0.0.1:${DEFAULT_PORTS[server]}/mcp`;
}

/** Reads `MCP_CONFORMANCE_URL`, `MCP_CONFORMANCE_<SERVER>_URL` and `MCP_CONFORMANCE_SERVERS`. */
export function optionsFromEnv(env: NodeJS.ProcessEnv = process.env): ConformanceOptions {
  const urls = Object.fromEntries(
    SERVER_NAMES.flatMap((name) => {
      const value = env[`MCP_CONFORMANCE_${name.toUpperCase()}_URL`];
      return value ? [[name, value]] : [];
    }),
  );
  const servers = env.MCP_CONFORMANCE_SERVERS?.split(",").map((value) => {
    const name = SERVER_NAMES.find((known) => known === value.trim());
    if (!name) throw new Error(`MCP_CONFORMANCE_SERVERS: unknown server "${value}" (${SERVER_NAMES.join(", ")})`);
    return name;
  });
  return { url: env.MCP_CONFORMANCE_URL, urls, servers };
}

export async function runConformance(options: ConformanceOptions = {}): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  // Sequential on purpose: several checks change server state and watch for the change.
  for (const check of CHECKS) {
    if (options.servers && !options.servers.includes(check.server)) continue;
    results.push(await runCheck(check, urlFor(check.server, options)));
  }
  return results;
}
