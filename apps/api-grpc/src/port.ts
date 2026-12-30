import { connect } from "node:net";

export const LOOPBACK_BINDS = new Set(["127.0.0.1", "::1", "localhost"]);

const answers = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port, timeout: 1_000 });
    const done = (taken: boolean) => (socket.destroy(), resolve(taken));
    socket.once("connect", () => done(true)).once("error", () => done(false)).once("timeout", () => done(false));
  });

/**
 * Throws when `localhost:port` is already someone's. Binding one loopback address does
 * not say: macOS allows it beside a server on every address, or on the other loopback,
 * and clients of `localhost` then reach either one. As in mcp-techstore.
 */
export async function assertPortFree(bind: string, port: number): Promise<void> {
  if (!LOOPBACK_BINDS.has(bind)) return;
  if ((await Promise.all(["127.0.0.1", "::1"].map((host) => answers(host, port)))).includes(true)) {
    const error = new Error(`EADDRINUSE, something already answers localhost:${port}`);
    throw Object.assign(error, { code: "EADDRINUSE" });
  }
}
