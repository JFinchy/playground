/**
 * The server runs as it does for real, in its own process. Test ports: ten from
 * TECHSTORE_TEST_PORT (default 3420-3429).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export interface Server {
  child: ChildProcess;
  output(): string;
  /** Resolves with the exit code, or null if it is still running after `ms`. */
  exit(ms: number): Promise<number | null>;
  stop(): Promise<void>;
}

export const PORT_BASE = Number(process.env.TECHSTORE_TEST_PORT ?? 3420);

/** Nothing listens here: a test that names no backend must not reach the default ports. */
const NO_BACKEND = `http://127.0.0.1:${PORT_BASE + 9}`;

export function spawnServer(env: Record<string, string>): Server {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: {
      ...process.env,
      HOST: undefined,
      ALLOWED_ORIGINS: undefined,
      REST_URL: NO_BACKEND,
      TRPC_URL: NO_BACKEND,
      GRAPHQL_URL: `${NO_BACKEND}/graphql`,
      GRPC_URL: NO_BACKEND,
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const keep = (chunk: Buffer) => (output = (output + chunk).slice(-20_000));
  child.stdout!.on("data", keep);
  child.stderr!.on("data", keep);
  const exited = new Promise<number>((resolve) => child.once("exit", (code) => resolve(code ?? -1)));
  const exit = (ms: number) =>
    Promise.race([exited, new Promise<null>((resolve) => setTimeout(resolve, ms, null).unref())]);
  return {
    child,
    output: () => output,
    exit,
    async stop() {
      child.kill("SIGTERM");
      await exited;
    },
  };
}

export async function startServer(env: Record<string, string>): Promise<Server> {
  const server = spawnServer(env);
  const deadline = Date.now() + 20_000;
  while (!/MCP TechStore/.test(server.output())) {
    if (server.child.exitCode !== null || Date.now() > deadline) {
      await server.stop();
      throw new Error(`mcp-techstore did not start:\n${server.output()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return server;
}

export interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
}

/** node:http rather than fetch, which will not let a test choose the Host header. */
export function send(
  url: string,
  { method = "POST", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method,
        agent: false,
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

export async function connect(url: string, era: "legacy" | "modern" = "modern"): Promise<Client> {
  const client = new Client(
    { name: "techstore-test", version: "0.1.0" },
    { versionNegotiation: { mode: era === "legacy" ? "legacy" : { pin: "2026-07-28" } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}
