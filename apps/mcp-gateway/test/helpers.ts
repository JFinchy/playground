/**
 * Test fixtures. The dummies run as a child process on 3330-3334 (their own `pnpm test`
 * owns 3310-3321); gateways and fake upstreams stay inside 3500-3599.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport, type ClientOptions } from "@modelcontextprotocol/client";
import { SERVER_NAMES, type ServerName } from "mcp-dummies/conformance";

export const DUMMY_BASE_PORT = 3330;

export const dummyUrl = (name: ServerName, base = DUMMY_BASE_PORT): string =>
  `http://127.0.0.1:${base + SERVER_NAMES.indexOf(name)}/mcp`;

export const dummyUpstreams = () => SERVER_NAMES.map((name) => ({ name, url: dummyUrl(name) }));

export interface Running {
  stop(): Promise<void>;
}

/** Starts every dummy and resolves once all five have printed their URL. */
export async function startDummies(base = DUMMY_BASE_PORT): Promise<Running> {
  const cwd = fileURLToPath(new URL("../../mcp-dummies/", import.meta.url));
  const child: ChildProcess = spawn(process.execPath, ["--import", "tsx", "src/start.ts"], {
    cwd,
    env: { ...process.env, DUMMY_BASE_PORT: String(base) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  await new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if ((output.match(/\/mcp$/gm)?.length ?? 0) >= SERVER_NAMES.length) resolve();
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.once("exit", (code) => reject(new Error(`dummies exited (${code}):\n${output}`)));
  });
  return {
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
      }),
  };
}

export interface Seen {
  headers: IncomingMessage["headers"];
  body: string;
}

/** A hand-rolled upstream for what the dummies cannot show: hangs, header capture. */
export async function fakeUpstream(port: number, handle?: (req: IncomingMessage, res: ServerResponse, body: string) => void) {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push({ headers: req.headers, body });
      handle?.(req, res, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    seen,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function connect(
  url: string,
  options: ClientOptions = {},
  mode: "modern" | "legacy" = "modern",
  setup?: (client: Client) => void,
): Promise<Client> {
  const client = new Client(
    { name: "gateway-test", version: "0.1.0" },
    { versionNegotiation: { mode: mode === "legacy" ? "legacy" : { pin: "2026-07-28" } }, logger: {}, ...options },
  );
  setup?.(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}

/** A raw JSON-RPC POST, for requests an SDK client would never send. */
export async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await response.text();
  const data = text.startsWith("event:") || text.startsWith("data:") ? text.match(/^data: (.*)$/m)?.[1] : text;
  return { status: response.status, headers: response.headers, text, message: data ? safeParse(data) : undefined };
}

function safeParse(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "raw", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

/** A well-formed 2026-07-28 request with its standard headers. */
export function modern(method: string, params: Record<string, unknown> = {}, id: number | string = 1) {
  const name = params.name ?? params.uri ?? params.taskId;
  return {
    body: { jsonrpc: "2.0", id, method, params: { ...params, _meta: META } },
    headers: {
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
      ...(typeof name === "string" && { "mcp-name": name }),
    } as Record<string, string>,
  };
}
