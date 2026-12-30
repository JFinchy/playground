/** Ports: 3860-3899 are the tests'. Files run one at a time (--test-concurrency=1). */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { scriptedBrain, type Brain } from "../src/brain.js";

export async function fakeServer(port: number, handle: (req: IncomingMessage, res: ServerResponse, body: string) => void) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => handle(req, res, body));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${port}`,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export const json = (res: ServerResponse, status: number, value: unknown) =>
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));

export const card = (url: string, overrides: Record<string, unknown> = {}) => ({
  name: "catalogue",
  description: "A stand-in catalogue agent",
  version: "0.0.1",
  supportedInterfaces: [{ url: `${url}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
  capabilities: { streaming: true },
  defaultInputModes: ["text/plain"],
  defaultOutputModes: ["text/plain"],
  skills: [{ id: "find-product", name: "Find", description: "Finds things", tags: ["store"] }],
  ...overrides,
});

/** A brain whose `method` waits until released, so a task can be caught mid-work. */
export function gatedBrain(method: keyof Brain) {
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const reached = new Promise<void>((resolve) => (entered = resolve));
  const brain = {
    ...scriptedBrain,
    async [method](...args: unknown[]) {
      entered();
      await gate;
      return (scriptedBrain[method] as (...a: unknown[]) => Promise<unknown>)(...args);
    },
  } as Brain;
  return { brain, release, reached };
}
