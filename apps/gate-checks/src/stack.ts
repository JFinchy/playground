/** Every server under check, each as its own process. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startBackend } from "./backend.js";
import { appDir, PORTS, selfDir, url } from "./config.js";
import { assertPortFree, startProcess, type Started } from "./processes.js";

export const DUMMIES = ["core", "interactive", "tasks", "apps", "legacy"] as const;

export const UPSTREAMS = [
  ...DUMMIES.map((name, i) => ({ name, url: url(PORTS.dummies + i) })),
  { name: "rag", url: url(PORTS.rag) },
  { name: "techstore", url: url(PORTS.techstore) },
];

export interface Stack {
  processes: { name: string; pid: number }[];
  logDir: string;
  stop(): Promise<void>;
}

export async function startStack(): Promise<Stack> {
  const logDir = mkdtempSync(join(tmpdir(), "gate-checks-"));
  const stoppers: (() => Promise<void>)[] = [];
  const processes: Started[] = [];
  const stop = async () => {
    for (const stopper of stoppers.reverse()) await stopper();
  };
  const start = async (options: Omit<Parameters<typeof startProcess>[0], "logFile">) => {
    const started = await startProcess({ ...options, logFile: join(logDir, `${options.name}.log`) });
    processes.push(started);
    stoppers.push(started.stop);
  };

  try {
    await assertPortFree(PORTS.backend);
    const backend = await startBackend(PORTS.backend);
    stoppers.push(backend.stop);

    await start({
      name: "dummies",
      cwd: appDir("mcp-dummies"),
      entry: "src/start.ts",
      ports: DUMMIES.map((_, i) => PORTS.dummies + i),
      env: { DUMMY_BASE_PORT: String(PORTS.dummies) },
      ready: new RegExp(`${PORTS.dummies + DUMMIES.length - 1}/mcp`),
    });
    await start({
      name: "rag",
      cwd: appDir("mcp-rag"),
      entry: join(selfDir, "src/rag-server.ts"),
      ports: [PORTS.rag],
      env: { PORT: String(PORTS.rag) },
      ready: /rag ready/,
    });
    const backendUrl = (path: string) => url(PORTS.backend, path);
    await start({
      name: "techstore",
      cwd: appDir("mcp-techstore"),
      entry: "src/index.ts",
      ports: [PORTS.techstore],
      env: {
        PORT: String(PORTS.techstore),
        REST_URL: backendUrl("/rest"),
        TRPC_URL: backendUrl("/trpc"),
        GRAPHQL_URL: backendUrl("/graphql"),
        // Nothing answers gRPC on the stub; unset, this would reach a real api-grpc on 3004.
        GRPC_URL: backendUrl("/grpc"),
      },
      ready: /MCP TechStore/,
    });

    const config = join(logDir, "gateway.config.json");
    writeFileSync(config, JSON.stringify({ upstreams: UPSTREAMS }));
    await start({
      name: "gateway",
      cwd: appDir("mcp-gateway"),
      entry: "src/index.ts",
      ports: [PORTS.gateway],
      env: { PORT: String(PORTS.gateway), HOST: "127.0.0.1", GATEWAY_CONFIG: config },
      ready: /metrics/,
    });
  } catch (error) {
    await stop();
    throw error;
  }

  return { processes: processes.map(({ name, pid }) => ({ name, pid })), logDir, stop };
}
